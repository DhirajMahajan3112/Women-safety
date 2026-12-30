"""
Server-side wake-phrase recognition for Expo Go / devices without native STT.

The mobile app records short speech segments (PCM16 WAV, base64) and posts them
here. We transcribe with faster-whisper locally (CPU, no paid key required) and
do a tolerant Unicode phrase match. Optional Groq/OpenAI Whisper APIs are used
when their keys are configured for faster recognition.

Design goals:
- lazy model load (first request warms it) so the API still boots without it
- serialized CPU inference (one slot) to avoid thrashing on small laptops
- no prompt-instruction bias ("wake word ...") that makes tiny models hallucinate
- strict hallucination filters so silence/noise never triggers SOS
"""
from __future__ import annotations

import base64
import io
import os
import re
import threading
import unicodedata
import wave
from difflib import SequenceMatcher

import numpy as np

try:
    import httpx
except Exception:  # pragma: no cover
    httpx = None

STT_MODEL_NAME = (os.getenv("VOICE_STT_MODEL") or "tiny").strip() or "tiny"
STT_MODEL_FALLBACK = (os.getenv("VOICE_STT_MODEL_FALLBACK") or "").strip()
STT_DEVICE = (os.getenv("VOICE_STT_DEVICE") or "cpu").strip() or "cpu"
STT_COMPUTE_TYPE = (os.getenv("VOICE_STT_COMPUTE_TYPE") or "int8").strip() or "int8"
STT_CPU_THREADS = max(1, int(os.getenv("VOICE_STT_THREADS", "2") or "2"))
STT_NUM_WORKERS = max(1, int(os.getenv("VOICE_STT_NUM_WORKERS", "1") or "1"))
STT_MAX_AUDIO_BYTES = max(64_000, int(os.getenv("VOICE_STT_MAX_AUDIO_BYTES", "900000") or "900000"))
STT_MAX_SECONDS = max(1.0, float(os.getenv("VOICE_STT_MAX_SECONDS", "8.0") or "8.0"))
STT_LANGUAGE_HINT = (os.getenv("VOICE_STT_LANGUAGE") or "").strip() or None

# Optional cloud fallbacks (fast, but require keys).
GROQ_API_KEY = (os.getenv("GROQ_API_KEY") or "").strip()
GROQ_STT_MODEL = (os.getenv("GROQ_STT_MODEL") or "whisper-large-v3-turbo").strip()
OPENAI_API_KEY = (os.getenv("OPENAI_API_KEY") or "").strip()
OPENAI_STT_MODEL = (os.getenv("OPENAI_STT_MODEL") or "whisper-1").strip()

_MODEL = None
_MODEL_NAME = None
_MODELS = {}  # small cache (max 2) so English/Hindi switching never reloads models
_MODEL_ERROR = None
_MODEL_LOCK = threading.Lock()
_INFER_LOCK = threading.Lock()


def stt_status() -> dict:
    return {
        "engine": "faster-whisper",
        "model": _MODEL_NAME or STT_MODEL_NAME,
        "ready": _MODEL is not None,
        "loading_error": _MODEL_ERROR,
        "groq": bool(GROQ_API_KEY),
        "openai": bool(OPENAI_API_KEY),
        "threads": STT_CPU_THREADS,
        "device": STT_DEVICE,
    }


def _pick_model_name(phrase: str) -> str:
    """Use .en model for Latin scripts (faster/better); multilingual for others."""
    text = str(phrase or "")
    has_non_latin = bool(re.search(r"[^\x00-\x7F\u00C0-\u024F]", text))
    name = STT_MODEL_NAME
    if not has_non_latin and name in ("tiny", "base", "small"):
        # respect explicit full name like "tiny" only when user didn't force multilingual
        if os.getenv("VOICE_STT_MODEL_MULTILINGUAL", "").strip().lower() in ("1", "true", "yes"):
            return name
        return f"{name}.en"
    # Hindi / other scripts need multilingual model.
    if has_non_latin and name.endswith(".en"):
        return name[:-3] or "tiny"
    return name


def _load_model(model_name: str):
    global _MODEL, _MODEL_NAME, _MODEL_ERROR
    cached = _MODELS.get(model_name)
    if cached is not None:
        _MODEL = cached
        _MODEL_NAME = model_name
        return cached
    with _MODEL_LOCK:
        cached = _MODELS.get(model_name)
        if cached is not None:
            _MODEL = cached
            _MODEL_NAME = model_name
            return cached
        cache_dir = (
            os.getenv("VOICE_STT_CACHE_DIR")
            or os.getenv("WHISPER_CACHE_DIR")
            or None
        )
        cache_dir = cache_dir.strip() if cache_dir else None
        try:
            from faster_whisper import WhisperModel  # type: ignore

            kwargs = {
                "device": STT_DEVICE,
                "compute_type": STT_COMPUTE_TYPE,
                "cpu_threads": STT_CPU_THREADS,
                "num_workers": STT_NUM_WORKERS,
            }
            if cache_dir:
                kwargs["download_root"] = cache_dir
            # Load from local cache first so startup/requests never block on
            # HuggingFace Hub network checks when the model is already cached.
            try:
                model = WhisperModel(model_name, local_files_only=True, **kwargs)
            except Exception:
                model = WhisperModel(model_name, local_files_only=False, **kwargs)
            if len(_MODELS) >= 2:
                _MODELS.clear()
            _MODELS[model_name] = model
            _MODEL = model
            _MODEL_NAME = model_name
            _MODEL_ERROR = None
            return model
        except Exception as e:
            _MODEL_ERROR = str(e)
            if STT_MODEL_FALLBACK and model_name != STT_MODEL_FALLBACK:
                try:
                    from faster_whisper import WhisperModel  # type: ignore

                    _MODEL = WhisperModel(
                        STT_MODEL_FALLBACK,
                        device=STT_DEVICE,
                        compute_type=STT_COMPUTE_TYPE,
                        cpu_threads=STT_CPU_THREADS,
                        num_workers=STT_NUM_WORKERS,
                    )
                    _MODELS.clear()
                    _MODELS[STT_MODEL_FALLBACK] = _MODEL
                    _MODEL_NAME = STT_MODEL_FALLBACK
                    _MODEL_ERROR = None
                    return _MODEL
                except Exception as e2:
                    _MODEL_ERROR = f"{e}; fallback failed: {e2}"
            raise


def warm_voice_stt() -> None:
    """Best-effort background warmup; never raises."""
    try:
        _load_model(_pick_model_name("help suraksha"))
    except Exception:
        pass


# --------------------------- audio decoding ---------------------------------

def _decode_wav_bytes(data: bytes) -> tuple[np.ndarray, int]:
    with wave.open(io.BytesIO(data), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        sample_rate = wf.getframerate()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)
    if sampwidth == 2:
        audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sampwidth == 1:
        audio = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    elif sampwidth == 4:
        # could be int32 or float32; try int32 first
        arr_i32 = np.frombuffer(raw, dtype=np.int32)
        # Heuristic: float32 in WAV is rare here; treat as int32 PCM.
        audio = arr_i32.astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sampwidth * 8} bits")
    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)
    return np.ascontiguousarray(audio, dtype=np.float32), int(sample_rate)


def _decode_with_pyav(data: bytes) -> tuple[np.ndarray, int]:
    import av  # lazy; pyav is already installed

    container = av.open(io.BytesIO(data), mode="r")
    try:
        stream = next((s for s in container.streams if s.type == "audio"), None)
        if stream is None:
            raise ValueError("No audio stream found")
        resampler = av.audio.resampler.AudioResampler(format="flt", layout="mono", rate=16000)
        chunks = []
        for frame in container.decode(stream):
            for out in resampler.resample(frame):
                arr = out.to_ndarray()
                chunks.append(np.asarray(arr).reshape(-1).astype(np.float32))
        for out in resampler.resample(None):
            arr = out.to_ndarray()
            chunks.append(np.asarray(arr).reshape(-1).astype(np.float32))
        if not chunks:
            return np.zeros(0, dtype=np.float32), 16000
        return np.concatenate(chunks).astype(np.float32), 16000
    finally:
        container.close()


def decode_audio_bytes(data: bytes, filename: str = "") -> tuple[np.ndarray, int]:
    if not data:
        raise ValueError("Empty audio")
    if len(data) > STT_MAX_AUDIO_BYTES:
        raise ValueError("Audio clip is too large")
    name = (filename or "").lower()
    is_wav = name.endswith(".wav") or data[:4] == b"RIFF"
    if is_wav:
        try:
            audio, sr = _decode_wav_bytes(data)
        except Exception:
            # Some containers may be mislabeled; try PyAV.
            audio, sr = _decode_with_pyav(data)
    else:
        audio, sr = _decode_with_pyav(data)
    if audio.size == 0:
        return audio, 16000
    # normalize to [-1,1]
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak > 1.5:
        audio = audio / 32768.0
        peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak > 0:
        audio = np.clip(audio, -1.0, 1.0)
    # resample to 16k for whisper
    if sr != 16000 and sr > 0:
        target_len = int(len(audio) * 16000 / sr)
        if target_len < 16:
            target_len = 16
        x_old = np.linspace(0.0, 1.0, num=len(audio), endpoint=False)
        x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
        audio = np.interp(x_new, x_old, audio).astype(np.float32)
        sr = 16000
    max_samples = int(STT_MAX_SECONDS * sr)
    if len(audio) > max_samples:
        audio = audio[-max_samples:]
    return np.ascontiguousarray(audio, dtype=np.float32), sr


# --------------------------- phrase matching --------------------------------

def normalize_phrase(text: str) -> str:
    value = unicodedata.normalize("NFKC", str(text or "")).casefold()
    value = "".join(ch for ch in value if ch.isalnum() or ch.isspace())
    return " ".join(value.split())


def _tokenize(text: str) -> list[str]:
    return [t for t in normalize_phrase(text).split(" ") if t]


def _levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (0 if ca == cb else 1)))
        prev = cur
    return prev[-1]


def _word_similar(a: str, b: str) -> bool:
    if not a or not b:
        return False
    if a == b:
        return True
    # short tokens must be exact (avoid "help"/"hello" false triggers)
    if len(a) <= 3 or len(b) <= 3:
        return False
    # No bare prefix shortcut: it made "help" match "hello". Levenshtein with a
    # tight edit budget still tolerates real mishearings ("suraksha"~"surakshaa").
    dist = _levenshtein(a, b)
    limit = 1 if max(len(a), len(b)) <= 6 else 2
    if dist <= limit:
        return True
    return SequenceMatcher(None, a, b).ratio() >= 0.86


def phrase_matches(transcript: str, phrase: str) -> dict:
    t_norm = normalize_phrase(transcript)
    p_norm = normalize_phrase(phrase)
    if not p_norm:
        return {"matched": False, "score": 0.0, "reason": "empty_phrase", "normalized_transcript": t_norm}
    if not t_norm:
        return {"matched": False, "score": 0.0, "reason": "empty_transcript", "normalized_transcript": t_norm}

    p_tokens = _tokenize(p_norm)
    t_tokens = _tokenize(t_norm)
    if not p_tokens or not t_tokens:
        return {"matched": False, "score": 0.0, "reason": "empty_tokens", "normalized_transcript": t_norm}

    # direct containment for exact normalized phrase, aligned on word boundaries
    # so a short custom phrase like "hi" cannot match inside "this" / "him".
    if re.search(rf"(?<!\w){re.escape(p_norm)}(?!\w)", t_norm):
        return {"matched": True, "score": 1.0, "reason": "contains", "normalized_transcript": t_norm}

    # compact form catches "surak sha" / joined recognition artifacts
    p_compact = p_norm.replace(" ", "")
    t_compact = t_norm.replace(" ", "")
    if len(p_compact) >= 5 and p_compact in t_compact:
        return {"matched": True, "score": 0.96, "reason": "compact_contains", "normalized_transcript": t_norm}

    # word-window match: phrase tokens must appear in order inside a short window
    # (prevents "help me wash clothes for suraksha" matching "help suraksha")
    k = len(p_tokens)
    max_gap = 0 if k == 1 else (1 if k <= 3 else 2)
    window_limit = k + max_gap
    best = 0.0
    for i in range(len(t_tokens)):
        window = t_tokens[i : i + window_limit]
        if not window:
            break
        j = 0  # index in phrase
        w = 0  # index in window
        matched = 0
        gaps = 0
        last_match_w = -1
        while j < k and w < len(window):
            if _word_similar(p_tokens[j], window[w]):
                if last_match_w >= 0:
                    gaps += max(0, w - last_match_w - 1)
                last_match_w = w
                matched += 1
                j += 1
                w += 1
            else:
                w += 1
        score = matched / k
        if matched == k:
            score = 0.93 - min(gaps, 3) * 0.03
            if gaps <= max_gap:
                return {"matched": True, "score": score, "reason": "window", "normalized_transcript": t_norm}
        if score > best:
            best = score

    # single-token fallback: accept a clearly similar word, not a loose substring
    if k == 1 and len(p_tokens[0]) >= 4:
        for tok in t_tokens:
            if _word_similar(p_tokens[0], tok):
                return {"matched": True, "score": 0.9, "reason": "token", "normalized_transcript": t_norm}

    # very close overall transcript (user said basically only the phrase)
    ratio = SequenceMatcher(None, p_norm, t_norm).ratio()
    if ratio >= 0.9 and abs(len(t_norm) - len(p_norm)) <= max(3, len(p_norm) // 3):
        return {"matched": True, "score": ratio, "reason": "ratio", "normalized_transcript": t_norm}

    return {"matched": False, "score": round(best, 3), "reason": "no_match", "normalized_transcript": t_norm}


# --------------------------- transcription ----------------------------------

def _transcribe_cloud_groq(data: bytes, filename: str, language: str | None) -> str | None:
    if not GROQ_API_KEY or httpx is None:
        return None
    try:
        headers = {"Authorization": f"Bearer {GROQ_API_KEY}"}
        files = {"file": (filename or "audio.wav", data, "audio/wav")}
        form = {"model": GROQ_STT_MODEL, "response_format": "json", "temperature": "0"}
        if language:
            form["language"] = language
        r = httpx.post(
            "https://api.groq.com/openai/v1/audio/transcriptions",
            headers=headers,
            data=form,
            files=files,
            timeout=15.0,
        )
        if r.status_code >= 400:
            return None
        body = r.json()
        text = str(body.get("text") or "").strip()
        return text or None
    except Exception:
        return None


def _transcribe_cloud_openai(data: bytes, filename: str, language: str | None) -> str | None:
    if not OPENAI_API_KEY or httpx is None:
        return None
    try:
        headers = {"Authorization": f"Bearer {OPENAI_API_KEY}"}
        files = {"file": (filename or "audio.wav", data, "audio/wav")}
        form = {"model": OPENAI_STT_MODEL, "response_format": "json", "temperature": "0"}
        if language:
            form["language"] = language
        r = httpx.post(
            "https://api.openai.com/v1/audio/transcriptions",
            headers=headers,
            data=form,
            files=files,
            timeout=20.0,
        )
        if r.status_code >= 400:
            return None
        body = r.json()
        text = str(body.get("text") or "").strip()
        return text or None
    except Exception:
        return None


def transcribe_audio_bytes(data: bytes, *, phrase: str = "", filename: str = "audio.wav", language: str | None = None) -> dict:
    phrase = str(phrase or "").strip()
    lang = (language or STT_LANGUAGE_HINT or ("en" if not re.search(r"[^\x00-\x7F\u00C0-\u024F]", phrase) else None))
    # faster-whisper expects an ISO 639-1 code (e.g. "en", not "en-IN").
    if isinstance(lang, str) and "-" in lang:
        lang = lang.split("-", 1)[0].strip() or None
    # Cloud STT first when configured (fast on phones / weak servers).
    cloud_text = _transcribe_cloud_groq(data, filename, lang) or _transcribe_cloud_openai(data, filename, lang)
    if cloud_text is not None:
        match = phrase_matches(cloud_text, phrase)
        return {
            "transcript": cloud_text,
            "normalized_transcript": match["normalized_transcript"],
            "engine": "cloud-whisper",
            "model": GROQ_STT_MODEL if GROQ_API_KEY else OPENAI_STT_MODEL,
            "matched": match["matched"],
            "match_score": match["score"],
            "match_reason": match["reason"],
        }

    audio, sr = decode_audio_bytes(data, filename=filename)
    if audio.size < int(sr * 0.15):
        return {
            "transcript": "",
            "normalized_transcript": "",
            "engine": "faster-whisper",
            "model": _MODEL_NAME or _pick_model_name(phrase),
            "matched": False,
            "match_score": 0.0,
            "match_reason": "too_short",
        }

    model_name = _pick_model_name(phrase)
    model = _load_model(model_name)

    # Prompt with the phrase itself (keyword bias) — NOT an instruction sentence.
    # Repeating the phrase helps tiny models keep the custom word.
    prompt = None
    if phrase:
        p = " ".join(phrase.split())[:80]
        prompt = f"{p}, {p}, {p}."

    # Serialize inference: this endpoint is rate-limited but still can overlap.
    with _INFER_LOCK:
        segments, info = model.transcribe(
            audio,
            language=lang,
            task="transcribe",
            beam_size=1,
            temperature=0,
            vad_filter=False,
            condition_on_previous_text=False,
            initial_prompt=prompt,
            no_speech_threshold=0.6,
            log_prob_threshold=-1.0,
            compression_ratio_threshold=2.4,
        )
        texts = []
        for seg in segments:
            text = str(getattr(seg, "text", "") or "").strip()
            if not text:
                continue
            no_speech = float(getattr(seg, "no_speech_prob", 0.0) or 0.0)
            avg_logprob = float(getattr(seg, "avg_logprob", 0.0) or 0.0)
            compression = float(getattr(seg, "compression_ratio", 0.0) or 0.0)
            # drop obvious hallucinations / silence
            if no_speech > 0.65 and avg_logprob < -0.5:
                continue
            if avg_logprob < -1.2 or compression > 2.4:
                continue
            texts.append(text)

    transcript = " ".join(texts).strip()
    match = phrase_matches(transcript, phrase)
    return {
        "transcript": transcript,
        "normalized_transcript": match["normalized_transcript"],
        "engine": "faster-whisper",
        "model": _MODEL_NAME or model_name,
        "language": lang,
        "matched": match["matched"],
        "match_score": match["score"],
        "match_reason": match["reason"],
    }
