/**
 * Custom wake-phrase voice activation for SOS (#6).
 *
 * Three real speech-to-text engines, chosen automatically by platform:
 *  1. Web Speech Recognition (`SpeechRecognition` / `webkitSpeechRecognition`):
 *     continuous speech-to-text with fuzzy matching of YOUR custom phrase.
 *  2. Native ExpoSpeechRecognition module (installed via expo-speech-recognition
 *     and compiled into a dev/standalone build): phrase matching with your
 *     custom phrase passed as contextual biasing text. Loaded through
 *     `requireOptionalNativeModule`, so Expo Go cannot crash on missing native code.
 *  3. Server speech recognition (`serverstt`) for Expo Go (and browsers without
 *     Web Speech): live PCM capture with `expo-audio` AudioStream, energy-VAD
 *     utterance segmentation, WAV encoding, and authenticated Whisper
 *     transcription on the Suraksha backend (`POST /voice/transcribe`).
 *
 * All three engines recognize YOUR exact customized phrase (not mere loudness).
 * Engine 3 requires the updated Suraksha backend to be running and reachable
 * from the phone (Profile > Backend server).
 */
import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { requestRecordingPermissionsAsync, setAudioModeAsync } from "expo-audio";
import { http } from "../api/client";

const COOLDOWN_MS = 20000; // 20s between voice triggers (and AlertContext ignores while SOS active)
const DEFAULT_PHRASE = "help suraksha";
const SERVER_STT_SAMPLE_RATE = 16000;
const SERVER_STT_CHANNELS = 1;
const SERVER_STT_MIN_MS = 450;
const SERVER_STT_MAX_MS = 4500;
const SERVER_STT_SILENCE_MS = 750;
const SERVER_STT_PRE_ROLL_MS = 350;
const SERVER_STT_MAX_IN_FLIGHT = 1;

// ---------------------------------------------------------------------------
// Shared live status so Settings can show what the global listener is doing.
// ---------------------------------------------------------------------------
let runtimeStatus = {
  state: "off",
  engine: null,
  exact: false,
  label: "Voice SOS is turned off",
  message: "",
  lastHeard: "",
};
const statusListeners = new Set();

export function getVoiceRuntimeStatus() {
  return runtimeStatus;
}

export function setVoiceRuntimeStatus(next) {
  runtimeStatus = { ...runtimeStatus, ...next };
  statusListeners.forEach((fn) => {
    try {
      fn(runtimeStatus);
    } catch (e) {
      /* listener unmounted */
    }
  });
}

export function subscribeVoiceStatus(fn) {
  statusListeners.add(fn);
  try {
    fn(runtimeStatus);
  } catch (e) {
    /* ignore */
  }
  return () => statusListeners.delete(fn);
}

function getNativeSpeechModule() {
  if (Platform.OS === "web") return null;
  try {
    return requireOptionalNativeModule("ExpoSpeechRecognition");
  } catch (e) {
    return null;
  }
}

function isNativeSpeechAvailable(mod) {
  if (!mod) return false;
  try {
    if (typeof mod.isRecognitionAvailable === "function") return !!mod.isRecognitionAvailable();
  } catch (e) {
    /* if the check itself fails, let start() report the real error */
  }
  return true;
}

export function getVoiceCapability() {
  if (Platform.OS === "web") {
    const w = globalThis.window;
    const SR = w && (w.SpeechRecognition || w.webkitSpeechRecognition);
    const secure = !w || w.isSecureContext !== false;
    if (SR) {
      return {
        engine: "webspeech",
        exact: true,
        shortLabel: "Exact phrase recognition",
        title: "Exact wake-word listening (browser speech recognition)",
        description: secure
          ? "Say your custom phrase aloud. Speech-to-text keeps listening while this app is open in Chrome or Edge."
          : "Speech recognition needs a secure connection. Open this app over HTTPS or localhost, allow the microphone, then try again.",
      };
    }
    return {
      engine: "serverstt",
      exact: true,
      shortLabel: "Custom phrase recognition",
      title: "Exact wake-word listening (server speech recognition)",
      description:
        "This browser has no built-in speech recognition, so Suraksha records short speech clips and recognizes your custom phrase on the Suraksha backend. Keep the backend running and allow the microphone.",
    };
  }

  const nativeSR = getNativeSpeechModule();
  if (nativeSR && isNativeSpeechAvailable(nativeSR)) {
    return {
      engine: "nativesr",
      exact: true,
      shortLabel: "Exact phrase recognition",
      title: "Exact wake-word listening (device speech recognition)",
      description:
        "Speech recognition listens for your custom phrase and starts the SOS countdown when it hears you. Keep the app open while Voice SOS is on.",
    };
  }

  return {
    engine: "serverstt",
    exact: true,
    shortLabel: "Custom phrase recognition",
    title: "Exact wake-word listening (server speech recognition)",
    description:
      "Expo Go cannot load native speech-to-text modules, so Suraksha records short speech clips and recognizes your exact custom phrase on the Suraksha backend (Whisper). This works for any phrase you set. Keep this app open, keep the backend reachable, and speak your phrase clearly near the phone.",
  };
}

// ---------------------------------------------------------------------------
// Phrase matching
// ---------------------------------------------------------------------------
function normaliseWords(text) {
  return String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const aa = Array.from(a);
  const bb = Array.from(b);
  if (Math.abs(aa.length - bb.length) > 3) return 99;
  const dp = Array.from({ length: aa.length + 1 }, () => new Array(bb.length + 1).fill(0));
  for (let i = 0; i <= aa.length; i += 1) dp[i][0] = i;
  for (let j = 0; j <= bb.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= aa.length; i += 1) {
    for (let j = 1; j <= bb.length; j += 1) {
      const cost = aa[i - 1] === bb[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[aa.length][bb.length];
}

function maxWordDistance(word) {
  const len = Array.from(word).length;
  // Keep short wake words strict so common words ("hello" vs "help") do not
  // trigger SOS by accident; longer custom words can tolerate a mishearing.
  if (len <= 4) return 0;
  if (len <= 7) return 1;
  return 2;
}

/** Tolerates minor speech-to-text mishearings while keeping short words strict. */
function fuzzyWordMatch(phraseWord, heardWord) {
  if (phraseWord === heardWord) return true;
  const pLen = Array.from(phraseWord).length;
  const hLen = Array.from(heardWord).length;
  if (pLen <= 2 || hLen <= 2) return false;
  const limit = maxWordDistance(phraseWord);
  if (limit === 0 || Math.abs(pLen - hLen) > limit) return false;
  return levenshtein(phraseWord, heardWord) <= limit;
}

/**
 * Matches a phrase against a transcript, tolerating small mistakes and
 * recognisers splitting a custom word ("sura ksha") or gluing two words.
 */
function matchWordSequence(pWords, tWords) {
  const pCount = pWords.length;
  const tCount = tWords.length;
  if (!pCount || !tCount) return false;

  // Fast path for an exact contiguous phrase.
  for (let i = 0; i + pCount <= tCount; i += 1) {
    let exact = true;
    for (let k = 0; k < pCount; k += 1) {
      if (pWords[k] !== tWords[i + k]) {
        exact = false;
        break;
      }
    }
    if (exact) return true;
  }

  const memo = new Map();
  // Bounded gaps prevent "help me wash clothes for suraksha" matching "help suraksha".
  // Single-word phrases may appear anywhere; 2-3 word phrases allow at most 1 skipped
  // word between parts, longer phrases allow up to 2 skipped words.
  const maxSkip = pCount === 1 ? tCount : pCount <= 3 ? 1 : 2;
  const canMatch = (pi, ti) => {
    if (pi >= pCount) return true;
    if (ti >= tCount) return false;
    const key = `${pi}:${ti}`;
    if (memo.has(key)) return memo.get(key);

    let ok = false;
    const pw = pWords[pi];
    const pwLen = Array.from(pw).length;
    for (let j = ti; j < tCount && !ok; j += 1) {
      if (j - ti > maxSkip) break;
      // 1) One phrase word vs one heard word (fuzzy).
      if (fuzzyWordMatch(pw, tWords[j]) && canMatch(pi + 1, j + 1)) {
        ok = true;
        break;
      }
      // 2) A custom word split by the recogniser into 2-3 words ("sura ksha").
      if (pwLen >= 4) {
        for (let extra = 1; extra <= 2 && j + extra < tCount && !ok; extra += 1) {
          const merged = tWords.slice(j, j + extra + 1).join("");
          if (fuzzyWordMatch(pw, merged) && canMatch(pi + 1, j + extra + 1)) ok = true;
        }
        if (ok) break;
      }
      // 3) Two phrase words glued into one heard word.
      if (pi + 1 < pCount) {
        const mergedPhrase = pw + pWords[pi + 1];
        if (fuzzyWordMatch(mergedPhrase, tWords[j]) && canMatch(pi + 2, j + 1)) {
          ok = true;
          break;
        }
      }
    }
    memo.set(key, ok);
    return ok;
  };
  return canMatch(0, 0);
}

/** Fuzzy phrase matcher: tolerates minor speech-to-text mishearings and Unicode words. */
export function transcriptMatchesPhrase(transcript, phrase) {
  const pWords = normaliseWords(phrase);
  const tWords = normaliseWords(transcript).slice(-28);
  if (!pWords.length || !tWords.length) return false;
  if (matchWordSequence(pWords, tWords)) return true;
  // Multi-word phrases are sometimes returned with every space removed
  // ("help suraksha" -> "helpsuraksha"). Require a reasonably long joined
  // phrase so one short word cannot match inside an unrelated longer word.
  const pJoined = pWords.join("");
  const tJoined = tWords.join("");
  return pWords.length > 1 && pJoined.length >= 5 && tJoined.includes(pJoined);
}

function recognitionLanguage(language, phrase) {
  const text = String(phrase || "");
  if (/[\u0900-\u097F]/.test(text)) return "hi-IN";
  const code = String(language || "en").toLowerCase();
  // A Latin-script phrase with the app set to Hindi is best heard by the
  // Indian-English model; Devanagari phrases use hi-IN above.
  if (code.startsWith("hi")) return "en-IN";
  if (code.startsWith("es")) return "es-ES";
  return "en-IN";
}

function trimWords(text, maxWords = 14) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  return words.slice(-maxWords).join(" ");
}

function speechErrorMessage(code, fallback) {
  switch (code) {
    case "not-allowed":
      return "Microphone or speech recognition permission was denied. Allow microphone access in your device/browser settings, then turn Voice SOS on again. If you opened the app over a network address, use HTTPS or localhost.";
    case "service-not-allowed":
      return "Speech recognition service is unavailable on this device. Enable Google speech services, use Chrome/Edge on web, or build a development app with expo-speech-recognition.";
    case "language-not-supported":
      return "Speech recognition does not support this language on this device.";
    case "audio-capture":
      return "No microphone was found, or it is already in use by another app.";
    case "network":
      return "Speech recognition needs an internet connection on this device.";
    default:
      return fallback || "Speech recognition could not start on this device.";
  }
}

function loudnessListeningLabel(phrase, fallbackNote) {
  const base = `Listening in loudness mode — say “${phrase}” clearly and a little loudly.`;
  return fallbackNote ? `${fallbackNote} Switched to loudness mode — say “${phrase}” clearly and a little loudly.` : base;
}

function serverSttListeningLabel(phrase) {
  return `Listening for “${phrase}” (server recognition) — say it clearly near the phone.`;
}

function bytesToBase64(bytes) {
  // Pure-JS base64 encoder (safe for Hermes; avoids giant btoa binary strings).
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  const len = bytes.length;
  const extra = (3 - (len % 3)) % 3;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63] + chars[(n >> 6) & 63] + chars[n & 63];
  }
  if (extra === 1) out = out.slice(0, -1) + "=";
  else if (extra === 2) out = out.slice(0, -2) + "==";
  return out;
}

function encodeWav16Mono(samples, sampleRate) {
  // samples: Int16Array
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  let offset = 0;
  const writeString = (str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
    offset += str.length;
  };
  writeString("RIFF");
  view.setUint32(offset, 36 + dataSize, true); offset += 4;
  writeString("WAVE");
  writeString("fmt ");
  view.setUint32(offset, 16, true); offset += 4; // PCM chunk size
  view.setUint16(offset, 1, true); offset += 2; // PCM
  view.setUint16(offset, numChannels, true); offset += 2;
  view.setUint32(offset, sampleRate, true); offset += 4;
  view.setUint32(offset, byteRate, true); offset += 4;
  view.setUint16(offset, blockAlign, true); offset += 2;
  view.setUint16(offset, bitsPerSample, true); offset += 2;
  writeString("data");
  view.setUint32(offset, dataSize, true); offset += 4;
  const out = new Int16Array(buffer, 44);
  out.set(samples);
  return new Uint8Array(buffer);
}

function downsampleInt16(input, inputRate, outputRate) {
  if (!input || !input.length) return new Int16Array(0);
  if (inputRate === outputRate) return input instanceof Int16Array ? input : new Int16Array(input);
  const ratio = inputRate / outputRate;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += input[j];
      count += 1;
    }
    out[i] = count ? Math.max(-32768, Math.min(32767, Math.round(sum / count))) : 0;
  }
  return out;
}

function pcmRmsInt16(samples) {
  if (!samples || !samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i] / 32768;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

/**
 * Shared voice-activity detector for loudness fallback modes.
 * Calibrates ambient noise for ~0.7s, then triggers on a clear voice burst:
 * two samples over the threshold within 0.9s, or one sharp peak.
 */
function createLoudnessDetector({ sensitivity, fire, onReady }) {
  const sens = Math.max(0.1, Math.min(1, Number(sensitivity) || 0.6));
  // Low (0.35) ~ -35.5 dBFS, Medium (0.6) ~ -40.5 dBFS, High (0.85) ~ -45.5 dBFS.
  const baseThresholdDb = -35.5 - (sens - 0.35) * 20;
  const CAL_SAMPLES = 6;
  let calibrated = false;
  let calSum = 0;
  let calCount = 0;
  let noiseFloor = -55;
  let loudSamples = [];

  return (db) => {
    if (typeof db !== "number" || !Number.isFinite(db)) return;
    const sample = Math.max(db, -90);
    if (!calibrated) {
      calSum += Math.max(sample, -60);
      calCount += 1;
      if (calCount >= CAL_SAMPLES) {
        calibrated = true;
        noiseFloor = Math.min(-42, Math.max(-60, calSum / calCount));
        if (onReady) onReady();
      }
      return;
    }

    if (sample < baseThresholdDb - 4) {
      const quiet = Math.max(sample, -60);
      noiseFloor = Math.max(-60, noiseFloor * 0.96 + quiet * 0.04);
    }
    const thresholdDb = Math.min(Math.max(baseThresholdDb, noiseFloor + 10), -24);
    const now = Date.now();
    loudSamples = loudSamples.filter((x) => now - x.t <= 1000);
    if (sample >= thresholdDb) {
      loudSamples.push({ t: now, db: sample });
      const peak = loudSamples.reduce((m, x) => Math.max(m, x.db), -200);
      // Two voiced samples (even a short word) or one very sharp peak.
      if (loudSamples.length >= 2 || peak >= thresholdDb + 6) {
        loudSamples = [];
        fire(`Voice detected (${Math.round(peak)} dB)`);
      }
    }
  };
}

function buildGrammarList(w, phrase) {
  const GrammarList = w && (w.SpeechGrammarList || w.webkitSpeechGrammarList);
  if (!GrammarList) return null;
  try {
    const safe = String(phrase || "")
      .replace(/[;="<>|*+?()[\]{}\\]/g, " ")
      .trim();
    if (!safe) return null;
    const list = new GrammarList();
    list.addFromString(`#JSGF V1.0; grammar wakePhrase; public <wake> = ${safe};`, 1);
    return list;
  } catch (e) {
    return null;
  }
}

export function createVoiceActivation({ phrase, sensitivity = 0.6, language = "en", onTrigger, onStatus, onError }) {
  let running = false;
  let lastFire = 0;
  let cleanupFn = null;
  let fellBackToLoudness = false;
  let phraseValue = String(phrase || DEFAULT_PHRASE).trim() || DEFAULT_PHRASE;
  let sensitivityValue = sensitivity;
  const languageValue = language || "en";

  const fire = (detail) => {
    const now = Date.now();
    if (now - lastFire < COOLDOWN_MS) return;
    lastFire = now;
    const message = detail || "Voice activation detected";
    if (onStatus) onStatus({ state: "triggered", detail: message, label: message, message });
    if (onTrigger) onTrigger(message);
  };

  const emit = (status) => {
    if (onStatus) onStatus(status);
  };

  // -------------------------------------------------------------------------
  // Engine 1: browser SpeechRecognition
  // -------------------------------------------------------------------------
  const startWebSpeech = () => {
    const w = globalThis.window;
    const SR = w && (w.SpeechRecognition || w.webkitSpeechRecognition);
    if (!SR) throw new Error("Speech recognition is not supported in this browser.");

    let recognition = null;
    let stopped = false;
    let restartTimer = null;
    let sticky = "";
    let committed = new Set();
    let lastHeard = "";
    let retryDelay = 250;
    let startFailures = 0;
    let networkFailures = 0;
    let grammarFailed = false;
    let currentLang = recognitionLanguage(languageValue, phraseValue);

    const handleResults = (event) => {
      const results = event?.results;
      if (!results || !results.length) return;
      const candidates = [];
      const heardParts = [];
      const startIdx = Math.max(0, results.length - 10);
      for (let i = startIdx; i < results.length; i += 1) {
        const res = results[i];
        if (!res) continue;
        let topAlt = "";
        for (let j = 0; j < res.length; j += 1) {
          const alt = String(res[j]?.transcript || "").trim();
          if (!alt) continue;
          if (!topAlt) topAlt = alt;
          candidates.push(alt);
          if (sticky) candidates.push(`${sticky} ${alt}`);
        }
        if (res.isFinal && topAlt && !committed.has(i)) {
          committed.add(i);
          sticky = trimWords(`${sticky} ${topAlt}`);
        }
        if (topAlt) heardParts.push(topAlt);
      }
      if (!heardParts.length) return;
      const heard = trimWords(heardParts.join(" "), 16);
      candidates.push(heard);
      if (sticky) candidates.push(`${sticky} ${heard}`);

      networkFailures = 0;
      if (heard && heard !== lastHeard) {
        lastHeard = heard;
        emit({
          state: "listening",
          engine: "webspeech",
          exact: true,
          label: `Listening for “${phraseValue}”`,
          lastHeard: heard,
        });
      }
      for (let i = 0; i < candidates.length; i += 1) {
        if (transcriptMatchesPhrase(candidates[i], phraseValue)) {
          sticky = "";
          fire(`Heard “${phraseValue}”`);
          break;
        }
      }
    };

    const spawn = () => {
      if (stopped || !running) return;
      try {
        recognition = new SR();
      } catch (e) {
        stopped = true;
        running = false;
        if (onError) onError("Speech recognition could not start in this browser.");
        return;
      }
      const rec = recognition;
      committed = new Set();
      rec.lang = currentLang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      if (!grammarFailed) {
        const grammars = buildGrammarList(w, phraseValue);
        if (grammars) {
          try {
            rec.grammars = grammars;
          } catch (e) {
            /* grammars are an optional accuracy hint */
          }
        }
      }
      rec.onstart = () => {
        if (stopped || !running) return;
        retryDelay = 250;
        startFailures = 0;
        emit({
          state: "listening",
          engine: "webspeech",
          exact: true,
          label: `Listening for “${phraseValue}”`,
          lastHeard,
        });
      };
      rec.onresult = handleResults;
      rec.onerror = (ev) => {
        if (stopped || !running) return;
        const code = ev?.error || "";
        if (code === "no-speech" || code === "aborted") return;
        if (code === "not-allowed") {
          stopped = true;
          running = false;
          try {
            rec.onend = null;
          } catch (e) {
            /* ignore */
          }
          if (onError) onError(speechErrorMessage("not-allowed"));
          return;
        }
        if (code === "service-not-allowed") {
          try {
            rec.onend = null;
          } catch (e) {
            /* ignore */
          }
          stopped = true;
          clearTimeout(restartTimer);
          fallbackToLoudness("Speech recognition isn't available in this browser.");
          return;
        }
        if (code === "audio-capture") {
          stopped = true;
          running = false;
          if (onError) onError(speechErrorMessage("audio-capture"));
          return;
        }
        if (code === "language-not-supported") {
          if (currentLang !== "en-US") {
            currentLang = "en-US";
            retryDelay = 250;
          } else {
            try {
              rec.onend = null;
            } catch (e) {
              /* ignore */
            }
            stopped = true;
            clearTimeout(restartTimer);
            fallbackToLoudness("Speech recognition doesn't support this language.");
          }
          return;
        }
        if (code === "bad-grammar") {
          grammarFailed = true;
          return;
        }
        if (code === "network") {
          networkFailures += 1;
          if (networkFailures >= 4) {
            try {
              rec.onend = null;
            } catch (e) {
              /* ignore */
            }
            stopped = true;
            clearTimeout(restartTimer);
            fallbackToLoudness("The speech service is unreachable.");
            return;
          }
          retryDelay = Math.min(Math.max(retryDelay * 1.5, 700), 2500);
          emit({
            state: "starting",
            engine: "webspeech",
            exact: true,
            label: "Speech service unreachable — retrying…",
            detail: "Check your internet connection; browser speech recognition needs it.",
            lastHeard: "",
          });
        }
      };
      rec.onend = () => {
        if (stopped || !running) return;
        clearTimeout(restartTimer);
        restartTimer = setTimeout(spawn, retryDelay);
      };
      try {
        rec.start();
      } catch (e) {
        startFailures += 1;
        if (startFailures >= 4) {
          stopped = true;
          if (onError) onError("Browser speech recognition could not start. Check microphone permissions and try again.");
          return;
        }
        clearTimeout(restartTimer);
        restartTimer = setTimeout(spawn, 500);
      }
    };

    spawn();
    cleanupFn = () => {
      stopped = true;
      clearTimeout(restartTimer);
      const rec = recognition;
      recognition = null;
      if (rec) {
        rec.onstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          if (typeof rec.abort === "function") rec.abort();
          else rec.stop();
        } catch (e) {
          /* ignore */
        }
      }
    };
    return "webspeech";
  };

  // -------------------------------------------------------------------------
  // Engine 2: native expo-speech-recognition (dev / production builds)
  // -------------------------------------------------------------------------
  const startNativeSR = (mod) => {
    const subs = [];
    let stopped = false;
    let starting = false;
    let active = false;
    let restartTimer = null;
    let watchdog = null;
    let sticky = "";
    let lastHeard = "";
    let retryDelay = 250;
    let startFailures = 0;
    let serviceErrors = 0;
    let errorHandled = false;
    let lastEventAt = Date.now();
    let currentLang = recognitionLanguage(languageValue, phraseValue);

    const touch = () => {
      lastEventAt = Date.now();
    };

    const teardown = () => {
      stopped = true;
      clearTimeout(restartTimer);
      clearInterval(watchdog);
      subs.forEach((sub) => {
        try {
          if (sub && sub.remove) sub.remove();
        } catch (e) {
          /* ignore */
        }
      });
      subs.length = 0;
      try {
        if (typeof mod.abort === "function") mod.abort();
      } catch (e) {
        /* ignore */
      }
    };

    const schedule = (ms) => {
      if (stopped || !running) return;
      clearTimeout(restartTimer);
      restartTimer = setTimeout(begin, ms);
    };

    const stopForFallback = (note) => {
      if (stopped) return;
      teardown();
      fallbackToLoudness(note);
    };

    const handleResult = (ev) => {
      if (stopped || !running) return;
      touch();
      const results = ev?.results || ev?.payload?.results || [];
      if (!results.length) return;
      const candidates = [];
      let top = "";
      for (let i = 0; i < results.length; i += 1) {
        const text = String(results[i]?.transcript || "").trim();
        if (!text) continue;
        if (!top) top = text;
        candidates.push(text);
        if (sticky) candidates.push(`${sticky} ${text}`);
      }
      if (!top) return;
      serviceErrors = 0;
      const heard = trimWords(top, 16);
      if (heard && heard !== lastHeard) {
        lastHeard = heard;
        emit({
          state: "listening",
          engine: "nativesr",
          exact: true,
          label: `Listening for “${phraseValue}”`,
          lastHeard: heard,
        });
      }
      if (ev?.isFinal) sticky = trimWords(`${sticky} ${top}`);
      for (let i = 0; i < candidates.length; i += 1) {
        if (transcriptMatchesPhrase(candidates[i], phraseValue)) {
          sticky = "";
          fire(`Heard “${phraseValue}”`);
          break;
        }
      }
    };

    const handleError = (ev) => {
      touch();
      active = false;
      if (stopped || !running) return;
      const code = ev?.error || "unknown";
      if (code === "aborted") {
        schedule(200);
        return;
      }
      if (code === "not-allowed" || code === "audio-capture") {
        running = false;
        teardown();
        if (onError) onError(speechErrorMessage(code, ev?.message));
        return;
      }
      if (code === "language-not-supported") {
        if (currentLang !== "en-US") {
          currentLang = "en-US";
          errorHandled = true;
          schedule(250);
          return;
        }
        stopForFallback("Device speech recognition doesn't support this language.");
        return;
      }
      if (code === "service-not-allowed") {
        stopForFallback("Device speech recognition isn't available.");
        return;
      }
      if (code === "network") {
        serviceErrors += 1;
        if (serviceErrors >= 4) {
          stopForFallback("The speech service is unreachable.");
          return;
        }
        retryDelay = Math.min(Math.max(retryDelay * 1.5, 500), 2500);
        emit({
          state: "starting",
          engine: "nativesr",
          exact: true,
          label: "Speech service unreachable — retrying…",
          detail: "Check your internet connection; speech recognition needs it.",
          lastHeard: "",
        });
        errorHandled = true;
        schedule(retryDelay);
        return;
      }
      if (code === "no-speech" || code === "speech-timeout") {
        retryDelay = 250;
        errorHandled = true;
        schedule(250);
        return;
      }
      if (code === "busy") {
        errorHandled = true;
        schedule(700);
        return;
      }
      if (code === "interrupted") {
        errorHandled = true;
        schedule(500);
        return;
      }
      if (code === "too-many-requests") {
        retryDelay = Math.min(Math.max(retryDelay * 2, 1000), 4000);
        errorHandled = true;
        schedule(retryDelay);
        return;
      }
      // "client" / "unknown" and other transient errors.
      serviceErrors += 1;
      if (serviceErrors >= 5) {
        stopForFallback("Device speech recognition kept failing.");
        return;
      }
      retryDelay = Math.min(Math.max(retryDelay * 1.4, 400), 2000);
      errorHandled = true;
      schedule(retryDelay);
    };

    const begin = async () => {
      if (stopped || !running || starting || active) return;
      starting = true;
      try {
        if (typeof mod.requestPermissionsAsync === "function") {
          const perm = await mod.requestPermissionsAsync();
          if (stopped || !running) return;
          if (perm && perm.granted === false) {
            running = false;
            teardown();
            if (onError) onError(speechErrorMessage("not-allowed"));
            return;
          }
        }
        if (stopped || !running || active) return;
        const words = normaliseWords(phraseValue);
        const shortPrompt = words.length <= 2;
        mod.start({
          lang: currentLang,
          interimResults: true,
          continuous: true,
          maxAlternatives: 5,
          contextualStrings: [phraseValue],
          requiresOnDeviceRecognition: false,
          addsPunctuation: false,
          iosTaskHint: shortPrompt ? "confirmation" : "unspecified",
          androidIntentOptions: {
            // Google recommends the web_search model for short custom words.
            EXTRA_LANGUAGE_MODEL: "web_search",
            EXTRA_MASK_OFFENSIVE_WORDS: false,
          },
          volumeChangeEventOptions: { enabled: false },
        });
        active = true;
        startFailures = 0;
        touch();
      } catch (e) {
        active = false;
        startFailures += 1;
        if (startFailures >= 3) {
          stopForFallback("Device speech recognition could not start.");
          return;
        }
        schedule(700);
      } finally {
        starting = false;
      }
    };

    try {
      const add = (name, cb) => {
        if (!mod || typeof mod.addListener !== "function") return;
        const sub = mod.addListener(name, cb);
        if (sub) subs.push(sub);
      };
      add("start", () => {
        touch();
        active = true;
        startFailures = 0;
        retryDelay = 250;
        if (!stopped && running) {
          emit({
            state: "listening",
            engine: "nativesr",
            exact: true,
            label: `Listening for “${phraseValue}”`,
            lastHeard,
          });
        }
      });
      add("result", handleResult);
      add("error", handleError);
      add("end", () => {
        touch();
        active = false;
        if (stopped || !running) return;
        if (errorHandled) {
          errorHandled = false;
          return;
        }
        schedule(150);
      });
    } catch (e) {
      /* watchdog below still attempts to restart */
    }

    watchdog = setInterval(async () => {
      if (!running || stopped || starting) return;
      const idle = Date.now() - lastEventAt;
      if (idle < 6000) return;
      let state = null;
      try {
        if (typeof mod.getStateAsync === "function") state = await mod.getStateAsync();
      } catch (e) {
        state = null;
      }
      if (stopped || !running) return;
      if (state === "recognizing") {
        lastEventAt = Date.now();
        return;
      }
      if (state === "starting" && idle < 20000) return;
      if (state === null && active) {
        lastEventAt = Date.now();
        return;
      }
      if (active) {
        try {
          if (typeof mod.abort === "function") mod.abort();
        } catch (e) {
          /* ignore */
        }
      }
      active = false;
      begin();
    }, 5000);

    begin();
    cleanupFn = () => {
      teardown();
    };
    return "nativesr";
  };

  // -------------------------------------------------------------------------
  // Engine 3: browser Web Audio loudness fallback
  // -------------------------------------------------------------------------
  const startWebLoudness = async (fallbackNote) => {
    const w = globalThis.window;
    const nav = globalThis.navigator;
    if (!w || !nav || !nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== "function") {
      throw new Error("Microphone access needs a secure connection. Open the app over HTTPS or localhost and allow microphone permission.");
    }
    let stream;
    try {
      stream = await nav.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
      });
    } catch (e) {
      running = false;
      if (onError) onError("Microphone permission is required for voice SOS. Allow microphone access in your browser and turn Voice SOS on again.");
      return null;
    }
    if (!running) {
      try {
        stream.getTracks().forEach((t) => t.stop());
      } catch (e) {
        /* ignore */
      }
      return null;
    }
    const AudioCtor = w.AudioContext || w.webkitAudioContext;
    if (!AudioCtor) {
      try {
        stream.getTracks().forEach((t) => t.stop());
      } catch (e) {
        /* ignore */
      }
      throw new Error("Web audio is not available in this browser.");
    }
    const ctx = new AudioCtor();
    try {
      if (ctx.state === "suspended" && typeof ctx.resume === "function") await ctx.resume();
    } catch (e) {
      /* keep going; the context may already be running */
    }
    if (!running) {
      try {
        stream.getTracks().forEach((t) => t.stop());
      } catch (e) {
        /* ignore */
      }
      try {
        const p = ctx.close && ctx.close();
        if (p && p.catch) p.catch(() => {});
      } catch (e) {
        /* ignore */
      }
      return null;
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.15;
    source.connect(analyser);
    const floatBuf =
      typeof analyser.getFloatTimeDomainData === "function"
        ? new globalThis.Float32Array(analyser.fftSize)
        : null;
    const byteBuf = floatBuf ? null : new globalThis.Uint8Array(analyser.fftSize);

    const detector = createLoudnessDetector({
      sensitivity: sensitivityValue,
      fire,
      onReady: () =>
        emit({
          state: "listening",
          engine: "loudness",
          exact: false,
          label: loudnessListeningLabel(phraseValue, fallbackNote),
          lastHeard: "",
        }),
    });
    emit({
      state: "starting",
      engine: "loudness",
      exact: false,
      label: "Calibrating microphone…",
      lastHeard: "",
    });

    const timer = setInterval(() => {
      if (!running) return;
      try {
        let rms = 0;
        if (floatBuf) {
          analyser.getFloatTimeDomainData(floatBuf);
          let sum = 0;
          for (let i = 0; i < floatBuf.length; i += 1) sum += floatBuf[i] * floatBuf[i];
          rms = Math.sqrt(sum / floatBuf.length);
        } else {
          analyser.getByteTimeDomainData(byteBuf);
          let sum = 0;
          for (let i = 0; i < byteBuf.length; i += 1) {
            const v = (byteBuf[i] - 128) / 128;
            sum += v * v;
          }
          rms = Math.sqrt(sum / byteBuf.length);
        }
        const db = 20 * Math.log10(Math.max(rms, 0.0000001));
        detector(db);
      } catch (e) {
        /* keep polling */
      }
    }, 100);

    cleanupFn = () => {
      clearInterval(timer);
      try {
        source.disconnect();
      } catch (e) {
        /* ignore */
      }
      try {
        if (ctx.state !== "closed" && typeof ctx.close === "function") {
          const p = ctx.close();
          if (p && p.catch) p.catch(() => {});
        }
      } catch (e) {
        /* ignore */
      }
      try {
        stream.getTracks().forEach((t) => t.stop());
      } catch (e) {
        /* ignore */
      }
    };
    return "loudness";
  };

  // -------------------------------------------------------------------------
  // Server speech-to-text engine (works inside Expo Go on Android & iOS!)
  // Captures live PCM via expo-audio AudioStream, segments speech with an
  // energy VAD, encodes WAV and transcribes on the backend with Whisper.
  // Recognizes ANY custom phrase the user sets, not just loudness.
  // -------------------------------------------------------------------------
  const startServerStt = async (fallbackNote) => {
    const perm = await requestRecordingPermissionsAsync();
    if (!running) return null;
    if (!perm?.granted) {
      running = false;
      if (onError) onError("Microphone permission is required for voice SOS. Allow microphone access and turn voice activation on again.");
      return null;
    }

    // Ask expo-audio to route audio appropriately. Note: the phrase only leaves
    // the device as short speech segments sent to OUR Suraksha backend over the
    // authenticated API (never to third-party ads/analytics).
    try {
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        allowsBackgroundRecording: false,
      });
    } catch (e) {
      /* best effort */
    }
    if (!running) return null;

    const { AudioModule: audioModule } = require("expo-audio");
    const StreamCtor = audioModule && audioModule.AudioStream;
    if (!StreamCtor) {
      throw new Error("Live audio streaming is not available in this Expo Go version. Update Expo Go to SDK 58 or build a dev client.");
    }

    let stream = null;
    try {
      stream = new StreamCtor({ sampleRate: SERVER_STT_SAMPLE_RATE, channels: SERVER_STT_CHANNELS, encoding: "int16" });
    } catch (e) {
      throw new Error(`Could not create audio stream: ${e?.message || e}`);
    }

    let stopped = false;
    let subBuf = null;
    let subStatus = null;
    let uploading = 0;
    let networkFailCount = 0;
    let lastHeardText = "";
    let lastErrorAt = 0;

    // VAD state
    const preRoll = []; // { samples: Int16Array, rms: number }
    const maxPreRollSamples = Math.round((SERVER_STT_PRE_ROLL_MS / 1000) * SERVER_STT_SAMPLE_RATE);
    let preRollSamples = 0;
    let speaking = false;
    let silenceMs = 0;
    let utterance = [];
    let utteranceSamples = 0;
    const targetMs = SERVER_STT_SILENCE_MS;
    const maxUtterSamples = Math.round((SERVER_STT_MAX_MS / 1000) * SERVER_STT_SAMPLE_RATE);
    const minUtterSamples = Math.round((SERVER_STT_MIN_MS / 1000) * SERVER_STT_SAMPLE_RATE);
    const preSamplesLimit = maxPreRollSamples;

    // Ambient noise floor estimation (adapts slowly while quiet).
    const sens = Math.max(0.1, Math.min(1, Number(sensitivityValue) || 0.6));
    // Higher sensitivity -> lower VAD threshold -> more sensitive.
    let noiseFloor = 0.012;
    const thresholdMultiplier = 3.6 - sens * 2.2; // 0.85->1.73, 0.6->2.28, 0.35->2.83

    const flushPreRollToUtterance = () => {
      for (const seg of preRoll) {
        utterance.push(seg.samples);
        utteranceSamples += seg.samples.length;
      }
      preRoll.length = 0;
      preRollSamples = 0;
    };

    const pushToUtterance = (samples) => {
      utterance.push(samples);
      utteranceSamples += samples.length;
    };

    const emitListening = () => {
      if (stopped || !running) return;
      emit({
        state: "listening",
        engine: "serverstt",
        exact: true,
        label: serverSttListeningLabel(phraseValue),
        lastHeard: lastHeardText,
      });
    };

    const handleTranscriptResponse = (res, segmentPhrase) => {
      if (stopped || !running) return;
      networkFailCount = 0;
      const transcript = String(res?.transcript || "").trim();
      const localMatched = transcriptMatchesPhrase(transcript, phraseValue);
      const verdict = res && typeof res.matched === "boolean" ? res.matched : localMatched;
      // Trust the backend's phrase matcher when it provides a verdict, but keep
      // the client phrase guard so a segment spoken against an OLD phrase (while
      // settings were changing) can never trigger the new phrase.
      const phraseStillSame = String(segmentPhrase || "").trim() === String(phraseValue || "").trim();
      const matched = phraseStillSame && (verdict || localMatched);

      if (transcript) {
        lastHeardText = transcript.length > 140 ? `${transcript.slice(0, 137)}…` : transcript;
        emit({
          state: "listening",
          engine: "serverstt",
          exact: true,
          label: matched ? `Heard “${transcript}”` : `Listening for “${phraseValue}”`,
          lastHeard: lastHeardText,
          lastHeardEngine: res?.model || "whisper",
        });
      } else {
        emitListening();
      }

      if (matched) {
        fire(`Voice heard “${transcript || phraseValue}” — SOS countdown started`);
      }
    };

    const submitUtterance = async (samples, rate) => {
      if (stopped || !running || !samples.length) return;
      if (uploading >= SERVER_STT_MAX_IN_FLIGHT) {
        // Drop overlapping background noise bursts rather than queueing stale clips.
        return;
      }
      uploading += 1;
      const wavBytes = encodeWav16Mono(samples, rate);
      const audioBase64 = bytesToBase64(wavBytes);
      const phraseSnapshot = String(phraseValue || "");
      try {
        emit({
          state: "listening",
          engine: "serverstt",
          exact: true,
          label: `Checking speech for “${phraseValue}”…`,
          lastHeard: lastHeardText,
        });
        const res = await http.post("/voice/transcribe", {
          audio_base64: audioBase64,
          sample_rate: rate,
          phrase: phraseSnapshot,
        });
        handleTranscriptResponse(res, phraseSnapshot);
      } catch (e) {
        if (stopped || !running) return;
        const status = e?.status || 0;
        const now = Date.now();
        const msg = String(e?.message || "");
        if (status === 404) {
          running = false;
          stopped = true;
          try {
            stream.stop();
          } catch (_err) {
            /* ignore */
          }
          if (onError) {
            onError(
              `The backend at ${String(msg || "") ? "your current server" : "your server"} doesn't have voice recognition yet (404 /voice/transcribe). Update/redeploy the backend or point Profile > Backend server to the updated server, then turn Voice SOS off and on.`
            );
          }
          return;
        }
        if (status === 401) {
          running = false;
          stopped = true;
          try {
            stream.stop();
          } catch (_err) {
            /* ignore */
          }
          if (onError) onError("Please sign in again to use custom voice SOS (your session expired).");
          return;
        }
        networkFailCount += 1;
        if (now - lastErrorAt > 12000) {
          lastErrorAt = now;
          emit({
            state: "starting",
            engine: "serverstt",
            exact: true,
            label: status === 429 ? "Voice recognition rate limit — pausing briefly…" : "Waiting for backend voice recognition…",
            detail:
              status === 0
                ? `Cannot reach the backend to recognize your phrase. Make sure the backend is running and reachable from your phone (Profile > Backend server).`
                : msg || "Voice transcription temporarily failed — retrying.",
            lastHeard: lastHeardText,
          });
          if (onError && networkFailCount >= 4 && status !== 429) {
            onError(
              status === 503
                ? "The backend voice model is still loading or failed to load. Open the backend /health or try again in a moment."
                : `Voice SOS couldn't reach the backend speech recognizer. Check Profile > Backend server and make sure the server is running. (${msg || "network error"})`
            );
          }
        }
      } finally {
        uploading -= 1;
      }
    };

    const endUtterance = () => {
      if (!speaking) return;
      speaking = false;
      const merged = new Int16Array(utteranceSamples);
      let offset = 0;
      for (const chunk of utterance) {
        merged.set(chunk, offset);
        offset += chunk.length;
      }
      utterance = [];
      utteranceSamples = 0;
      silenceMs = 0;
      if (merged.length < minUtterSamples) return;
      // Downsample to 16 kHz mono (handles devices running AudioStream at 44.1/48k).
      const effectiveRate = Number(stream && stream.sampleRate) > 0 ? Number(stream.sampleRate) : SERVER_STT_SAMPLE_RATE;
      const pcm16k = downsampleInt16(merged, effectiveRate, SERVER_STT_SAMPLE_RATE);
      submitUtterance(pcm16k, SERVER_STT_SAMPLE_RATE);
    };

    const onBuffer = (bufferEvent) => {
      if (stopped || !running) return;
      const data = bufferEvent && bufferEvent.data;
      if (!data) return;
      // Handle ArrayBuffer (native) or typed array (web/exotic).
      const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
      if (!u8 || u8.byteLength < 4) return;
      // Int16Array requires an even byteOffset; copy into an aligned view if needed.
      const byteOffsetAligned = u8.byteOffset % 2 === 0;
      const bytes = byteOffsetAligned ? u8 : new Uint8Array(u8);
      const byteOffset = byteOffsetAligned ? u8.byteOffset : 0;
      const rawSamples = new Int16Array(bytes.buffer, byteOffset, Math.floor(bytes.byteLength / 2));
      const channels = Math.max(1, Number(bufferEvent.channels) || 1);
      let mono = rawSamples;
      if (channels > 1) {
        const monoLen = Math.floor(rawSamples.length / channels);
        mono = new Int16Array(monoLen);
        for (let i = 0; i < monoLen; i += 1) {
          let sum = 0;
          for (let c = 0; c < channels; c += 1) sum += rawSamples[i * channels + c];
          mono[i] = Math.round(sum / channels);
        }
      }
      const inputRate = Number(bufferEvent.sampleRate) || Number(stream && stream.sampleRate) || SERVER_STT_SAMPLE_RATE;
      const samples = downsampleInt16(mono, inputRate, SERVER_STT_SAMPLE_RATE);
      if (!samples.length) return;

      const rms = pcmRmsInt16(samples);
      const bufMs = (samples.length / SERVER_STT_SAMPLE_RATE) * 1000;
      const thresh = Math.max(0.015, Math.min(0.09, noiseFloor * thresholdMultiplier));

      if (rms >= thresh) {
        if (!speaking) {
          speaking = true;
          silenceMs = 0;
          utterance = [];
          utteranceSamples = 0;
          flushPreRollToUtterance();
        }
        pushToUtterance(samples);
        silenceMs = 0;
      } else {
        // quiet / background: update noise floor slowly
        noiseFloor = noiseFloor * 0.97 + rms * 0.03;
        noiseFloor = Math.max(0.004, Math.min(0.05, noiseFloor));
        if (speaking) {
          pushToUtterance(samples);
          silenceMs += bufMs;
          if (silenceMs >= targetMs || utteranceSamples >= maxUtterSamples) {
            endUtterance();
            emitListening();
          }
        } else {
          preRoll.push({ samples, rms });
          preRollSamples += samples.length;
          while (preRollSamples > preSamplesLimit && preRoll.length > 1) {
            const removed = preRoll.shift();
            preRollSamples -= removed.samples.length;
          }
        }
      }
      if (utteranceSamples >= maxUtterSamples) {
        endUtterance();
        emitListening();
      }
    };

    const cleanup = () => {
      stopped = true;
      try {
        if (subBuf && subBuf.remove) subBuf.remove();
      } catch (e) {
        /* ignore */
      }
      try {
        if (subStatus && subStatus.remove) subStatus.remove();
      } catch (e) {
        /* ignore */
      }
      subBuf = null;
      subStatus = null;
      try {
        if (stream && typeof stream.stop === "function") stream.stop();
      } catch (e) {
        /* ignore */
      }
      stream = null;
    };

    try {
      subBuf = stream.addListener("audioStreamBuffer", onBuffer);
      subStatus = stream.addListener("audioStreamStatus", (st) => {
        if (stopped || !running) return;
        if (st && st.isStreaming === false && !stopped) {
          // If stream stops unexpectedly (interruption), report it.
          emit({
            state: "starting",
            engine: "serverstt",
            exact: true,
            label: "Microphone paused — waiting to resume…",
            lastHeard: lastHeardText,
          });
        }
      });
      await stream.start();
    } catch (e) {
      cleanup();
      throw new Error(`Microphone stream could not start (${e?.message || e}). Close other apps using the microphone and try again.`);
    }

    if (!running || stopped) {
      cleanup();
      return null;
    }

    emit({
      state: "listening",
      engine: "serverstt",
      exact: true,
      label: fallbackNote ? `${fallbackNote} Say “${phraseValue}” clearly.` : serverSttListeningLabel(phraseValue),
      lastHeard: "",
    });

    // Watchdog: if the stream stops unexpectedly (call/interruption), restart it
    // cleanly without touching a half-released stream.
    let restartingStream = false;
    const streamRef = stream;
    const hb = setInterval(async () => {
      if (stopped || !running || restartingStream || !streamRef) return;
      let streaming = true;
      try {
        streaming = streamRef.isStreaming !== false;
      } catch (e) {
        streaming = false;
      }
      if (streaming) return;
      restartingStream = true;
      try {
        await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        allowsBackgroundRecording: false,
      });
        await streamRef.start();
        emitListening();
      } catch (e) {
        /* retry on next tick */
      } finally {
        restartingStream = false;
      }
    }, 5000);

    cleanupFn = () => {
      clearInterval(hb);
      cleanup();
    };
    return "serverstt";
  };


  // Web fallback without browser SpeechRecognition: record short WAV/WebM chunks
  // via MediaRecorder and send to /voice/transcribe.
  const startWebServerStt = async () => {
    const w = globalThis.window;
    const nav = globalThis.navigator;
    if (!w || !nav || !nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== "function") {
      return startWebLoudness();
    }
    let mediaStream;
    try {
      mediaStream = await nav.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      running = false;
      if (onError) onError("Microphone permission is required for voice SOS. Allow microphone access and try again.");
      return null;
    }
    if (!running) {
      mediaStream.getTracks().forEach((t) => t.stop());
      return null;
    }
    const MediaRec = w.MediaRecorder;
    if (!MediaRec) {
      mediaStream.getTracks().forEach((t) => t.stop());
      return startWebLoudness();
    }
    let stopped = false;
    let activeRec = null;
    const cleanupTracks = () => {
      stopped = true;
      try {
        if (activeRec && activeRec.state !== "inactive") activeRec.stop();
      } catch (e) {
        /* ignore */
      }
      try {
        mediaStream.getTracks().forEach((t) => t.stop());
      } catch (e) {
        /* ignore */
      }
    };
    emit({
      state: "listening",
      engine: "serverstt",
      exact: true,
      label: `Listening for “${phraseValue}” (server recognition)`,
      lastHeard: "",
    });

    const cycle = () => {
      if (stopped || !running) return;
      const chunks = [];
      let rec = null;
      try {
        rec = new MediaRec(mediaStream);
      } catch (e) {
        if (onError) onError("Browser audio recording is not supported here. Use Chrome/Edge for voice SOS.");
        return;
      }
      activeRec = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size) chunks.push(ev.data);
      };
      rec.onstop = async () => {
        activeRec = null;
        if (stopped || !running) return;
        try {
          const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
          const buf = new Uint8Array(await blob.arrayBuffer());
          // base64 without FileReader (use loop)
          const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
          let b64 = "";
          for (let i = 0; i < buf.length; i += 3) {
            const b0 = buf[i];
            const b1 = i + 1 < buf.length ? buf[i + 1] : 0;
            const b2 = i + 2 < buf.length ? buf[i + 2] : 0;
            const n = (b0 << 16) | (b1 << 8) | b2;
            b64 += chars[(n >> 18) & 63] + chars[(n >> 12) & 63] + chars[(n >> 6) & 63] + chars[n & 63];
          }
          const rem = buf.length % 3;
          if (rem === 1) b64 = b64.slice(0, -2) + "==";
          else if (rem === 2) b64 = b64.slice(0, -1) + "=";
          const snapshot = String(phraseValue || "");
          const res = await http.post("/voice/transcribe", { audio_base64: b64, phrase: snapshot });
          if (stopped || !running) return;
          const transcript = String(res?.transcript || "").trim();
          if (transcript) {
            emit({
              state: "listening",
              engine: "serverstt",
              exact: true,
              label: `Listening for “${phraseValue}”`,
              lastHeard: transcript,
            });
          }
          const segSame = snapshot === String(phraseValue || "");
          if (segSame && (res?.matched || transcriptMatchesPhrase(transcript, phraseValue))) {
            fire(`Voice heard “${transcript || phraseValue}” — SOS countdown started`);
          }
        } catch (e) {
          if (!stopped && running && onError) {
            onError(e?.message || "Could not transcribe audio on the server.");
          }
        } finally {
          cycle();
        }
      };
      try {
        rec.start();
        setTimeout(() => {
          if (!stopped && running && rec.state !== "inactive") {
            try { rec.stop(); } catch (e) { /* ignore */ }
          }
        }, 2200);
      } catch (e) {
        cleanupTracks();
        if (onError) onError("Microphone recording failed in this browser.");
      }
    };
    cleanupFn = cleanupTracks;
    cycle();
    return "serverstt";
  };

  // -------------------------------------------------------------------------
  // Automatic fallback when the speech service fails after starting
  // -------------------------------------------------------------------------
  const fallbackToLoudness = async (reason) => {
    if (!running || fellBackToLoudness) return null;
    fellBackToLoudness = true;
    const oldCleanup = cleanupFn;
    cleanupFn = null;
    try {
      if (oldCleanup) oldCleanup();
    } catch (e) {
      /* ignore */
    }
    if (!running) return null;
    emit({
      state: "starting",
      engine: "loudness",
      exact: false,
      label: reason || "Switching to loudness mode…",
      lastHeard: "",
    });
    try {
      // Prefer real custom-phrase STT on devices (works in Expo Go!). Only use
      // loudness as a last resort if the platform has no server-STT path.
      if (Platform.OS !== "web") {
        emit({
          state: "starting",
          engine: "serverstt",
          exact: true,
          label: reason ? `${reason} Switching to server voice recognition…` : "Starting server voice recognition…",
          lastHeard: "",
        });
        return await startServerStt(reason);
      }
      return await startWebLoudness(reason);
    } catch (e) {
      running = false;
      if (onError) onError(e?.message || "Voice activation could not start on this device.");
      return null;
    }
  };

  const stop = async () => {
    running = false;
    if (cleanupFn) {
      try {
        cleanupFn();
      } catch (e) {
        /* ignore */
      }
      cleanupFn = null;
    }
    if (Platform.OS !== "web") {
      try {
        await setAudioModeAsync({ allowsRecording: false });
      } catch (e) {
        /* best effort: restore playback audio mode after mic release */
      }
    }
  };

  const start = async () => {
    await stop();
    running = true;
    lastFire = 0;
    fellBackToLoudness = false;
    const cap = getVoiceCapability();
    emit({
      state: "starting",
      engine: cap.engine,
      exact: cap.exact,
      label: "Requesting microphone permission…",
      lastHeard: "",
    });
    try {
      if (cap.engine === "webspeech") return startWebSpeech();
      if (cap.engine === "nativesr") {
        const nativeModule = getNativeSpeechModule();
        if (nativeModule) return startNativeSR(nativeModule);
      }
      if (Platform.OS === "web") {
        // Browser without SpeechRecognition (e.g. Firefox): use server Whisper STT
        // via Web Audio if available; otherwise loudness fallback.
        return await startWebServerStt();
      }
      return await startServerStt();
    } catch (e) {
      running = false;
      if (onError) onError(e?.message || "Voice activation could not start on this device.");
      return null;
    }
  };

  return {
    start,
    stop,
    isRunning() {
      return running;
    },
    setPhrase(next) {
      if (next && String(next).trim()) phraseValue = String(next).trim();
    },
    setSensitivity(next) {
      sensitivityValue = next;
    },
  };
}

/**
 * One-shot phrase check for Settings (#6): records up to 4 seconds of speech
 * and returns exactly what the backend Whisper recognizer heard and whether it
 * matched the user's custom phrase. Lets the user verify activation before
 * relying on it in an emergency.
 */
export async function testPhraseRecognition({ phrase, language = "en" } = {}) {
  const cleanPhrase = String(phrase || "").trim() || DEFAULT_PHRASE;
  if (Platform.OS === "web") {
    throw new Error("In the browser, check the live voice status shown on this screen.");
  }
  const perm = await requestRecordingPermissionsAsync();
  if (!perm?.granted) {
    throw new Error("Microphone permission is required. Allow microphone access, then try again.");
  }
  await setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
    shouldPlayInBackground: false,
  });
  const { AudioModule: audioModule } = require("expo-audio");
  const StreamCtor = audioModule && audioModule.AudioStream;
  if (!StreamCtor) {
    throw new Error("Live audio streaming is not available in this Expo Go version.");
  }
  const stream = new StreamCtor({
    sampleRate: SERVER_STT_SAMPLE_RATE,
    channels: SERVER_STT_CHANNELS,
    encoding: "int16",
  });
  const chunks = [];
  let total = 0;
  const maxSamples = Math.round((SERVER_STT_MAX_MS / 1000) * SERVER_STT_SAMPLE_RATE);
  const sub = stream.addListener("audioStreamBuffer", (ev) => {
    const data = ev && ev.data;
    if (!data) return;
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
    const aligned = u8.byteOffset % 2 === 0;
    const bytes = aligned ? u8 : new Uint8Array(u8);
    const samples = new Int16Array(bytes.buffer, aligned ? u8.byteOffset : 0, Math.floor(bytes.byteLength / 2));
    const channels = Math.max(1, Number(ev.channels) || 1);
    let mono = samples;
    if (channels > 1) {
      const n = Math.floor(samples.length / channels);
      mono = new Int16Array(n);
      for (let i = 0; i < n; i += 1) {
        let sum = 0;
        for (let c = 0; c < channels; c += 1) sum += samples[i * channels + c];
        mono[i] = Math.round(sum / channels);
      }
    }
    const rate = Number(ev.sampleRate) || Number(stream.sampleRate) || SERVER_STT_SAMPLE_RATE;
    const pcm = downsampleInt16(mono, rate, SERVER_STT_SAMPLE_RATE);
    if (!pcm.length) return;
    chunks.push(pcm);
    total += pcm.length;
    if (total >= maxSamples) {
      try {
        stream.stop();
      } catch (_e) {
        /* ignore */
      }
    }
  });

  try {
    await stream.start();
    await new Promise((resolve) => setTimeout(resolve, 4000));
  } finally {
    try {
      if (sub && sub.remove) sub.remove();
    } catch (_e) {
      /* ignore */
    }
    try {
      stream.stop();
    } catch (_e) {
      /* ignore */
    }
    try {
      await setAudioModeAsync({ allowsRecording: false });
    } catch (_e) {
      /* ignore */
    }
  }

  if (total < Math.round(0.25 * SERVER_STT_SAMPLE_RATE)) {
    throw new Error("No audio was captured. Allow microphone access and speak close to the phone.");
  }
  const merged = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  const wav = encodeWav16Mono(merged, SERVER_STT_SAMPLE_RATE);
  const res = await http.post("/voice/transcribe", {
    audio_base64: bytesToBase64(wav),
    sample_rate: SERVER_STT_SAMPLE_RATE,
    phrase: cleanPhrase,
    language: recognitionLanguage(language, cleanPhrase),
  });
  return {
    transcript: String(res?.transcript || ""),
    matched: Boolean(res?.matched),
    model: res?.model || "whisper",
    reason: res?.match_reason || "",
  };
}
