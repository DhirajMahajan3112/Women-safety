"""
Women / Personal Safety App - FastAPI backend
Run:  uvicorn main:app --host 0.0.0.0 --port 8000
Docs: http://localhost:8000/docs
"""
import base64
import concurrent.futures
import hashlib
import json
import math
import os
import re
import secrets
import smtplib
import threading
import time
import uuid
from urllib.parse import quote, unquote, urlencode
from email.message import EmailMessage
from fastapi_offline import FastAPIOffline
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional
from zoneinfo import ZoneInfo

import bcrypt
import httpx
import jwt
import polyline
from dotenv import load_dotenv
from fastapi import (BackgroundTasks, Depends, FastAPI, File, Form,
                     HTTPException, Query, Request, UploadFile)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from supabase import create_client

from voice_stt import stt_status, transcribe_audio_bytes, warm_voice_stt

load_dotenv(override=True)

APP_ENV = os.getenv("APP_ENV", "development").strip().lower()
SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "").strip()
JWT_SECRET = os.getenv("JWT_SECRET", "").strip()

# --------------------------------------------------------------------------
# Offline mode: use a local JSON database when no real Supabase credentials
# are configured.  Set LOCAL_DB=1 explicitly, or leave the .env.example
# placeholders in place and it is detected automatically.
# --------------------------------------------------------------------------
LOCAL_MODE = (
    os.getenv("LOCAL_DB", "").strip().lower() in ("1", "true", "yes")
    or not SUPABASE_URL
    or not SUPABASE_KEY
    or "xxxx" in SUPABASE_URL.lower()
    or SUPABASE_KEY.lower().startswith(("your-", "your_service", "replace"))
)

if APP_ENV in ("prod", "production"):
    if LOCAL_MODE:
        raise RuntimeError(
            "Production requires valid SUPABASE_URL and SUPABASE_KEY; "
            "refusing to start with the local JSON database."
        )
    if len(JWT_SECRET) < 32 or JWT_SECRET.lower().startswith(("change-", "your-")):
        raise RuntimeError("Production requires a strong JWT_SECRET of at least 32 characters.")

# --------------------------------------------------------------------------
# Config
# --------------------------------------------------------------------------
JWT_DAYS = int(os.getenv("JWT_DAYS", "30"))
BASE_URL = os.getenv("BASE_URL", "http://localhost:8000").rstrip("/")
APP_URL = os.getenv("APP_URL", BASE_URL).rstrip("/")  # frontend/deep-link base
GOOGLE_KEY = os.getenv("GOOGLE_MAPS_KEY", "")
BUCKET = os.getenv("STORAGE_BUCKET", "evidence")
TWILIO_SID = os.getenv("TWILIO_SID", "")
TWILIO_TOKEN = os.getenv("TWILIO_TOKEN", "")
TWILIO_FROM = os.getenv("TWILIO_FROM", "")
FAST2SMS_API_KEY = os.getenv("FAST2SMS_API_KEY", "").strip()
MSG91_API_KEY = os.getenv("MSG91_API_KEY", "").strip()
MSG91_SENDER_ID = os.getenv("MSG91_SENDER_ID", "SURAKS").strip()
MSG91_TEMPLATE_ID = os.getenv("MSG91_TEMPLATE_ID", "").strip()
MSG91_ROUTE = os.getenv("MSG91_ROUTE", "4").strip()
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASS = os.getenv("SMTP_PASS", "")
SMTP_FROM = os.getenv("SMTP_FROM", SMTP_USER)
ADMIN_PHONES = {p.strip() for p in os.getenv("ADMIN_PHONES", "").split(",") if p.strip()}
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "")  # optional shared admin token
MAX_UPLOAD_MB = 25
MAX_CONTACTS = 5
LOCAL_TZ = ZoneInfo("Asia/Kolkata")

if LOCAL_MODE:
    from local_db import create_client as create_local_client, local_file
    db = create_local_client()
    print("[db] LOCAL MODE - data stored in .local_db.json (no Supabase needed)")
else:
    local_file = None
    db = create_client(SUPABASE_URL, SUPABASE_KEY)


def ensure_schema() -> None:
    """Applies schema.sql when a direct Postgres URL is configured.

    Set DATABASE_URL (postgresql://user:password@host:5432/postgres) in .env and the
    server creates/updates every table on start-up, so nothing has to be pasted
    into the Supabase SQL editor by hand.  Without it the app still runs and the
    /checkins endpoints explain what is missing.
    """
    if LOCAL_MODE:
        return
    url = os.getenv("DATABASE_URL") or os.getenv("SUPABASE_DB_URL") or ""
    if not url:
        return
    schema_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "schema.sql")
    try:
        import psycopg2
        with open(schema_path, encoding="utf-8") as fh:
            sql = fh.read()
        conn = psycopg2.connect(url)
        try:
            with conn.cursor() as cur:
                cur.execute(sql)
            conn.commit()
        finally:
            conn.close()
        print("[schema] schema.sql applied successfully")
    except Exception as e:  # noqa: BLE001
        print("[schema] could not apply schema.sql:", e)


ensure_schema()

app = FastAPIOffline(title="Safety App API", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"],
                   allow_methods=["*"], allow_headers=["*"])


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def norm_phone(p: str) -> str:
    """Normalise to E.164. 10-digit numbers are assumed to be Indian (+91)."""
    p = (p or "").strip()
    digits = "".join(ch for ch in p if ch.isdigit())
    if not digits:
        return ""
    if p.startswith("+"):
        return "+" + digits
    if len(digits) == 10:
        return "+91" + digits
    if len(digits) == 12 and digits.startswith("91"):
        return "+" + digits
    # National trunk prefix: "09876543210" / "009876543210" -> +91 9876543210
    if len(digits) == 11 and digits.startswith("0"):
        return "+91" + digits[1:]
    if len(digits) == 12 and digits.startswith("00"):
        return "+" + digits[2:]
    return "+" + digits


def public_base_url(request: Optional[Request] = None) -> str:
    """Public URL of this API used inside links sent by SMS / email.

    On Render, RENDER_EXTERNAL_URL is provided automatically (https://...onrender.com).
    Otherwise BASE_URL is used unless it is localhost and we know the real request host.
    """
    render_url = os.getenv("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
    if render_url:
        return render_url
    base = (BASE_URL or "").strip().rstrip("/")
    is_local_base = (not base) or ("localhost" in base) or ("127.0.0.1" in base)
    if request is not None and (is_local_base or APP_ENV in ("prod", "production")):
        fwd_proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip()
        fwd_host = (request.headers.get("x-forwarded-host") or "").split(",")[0].strip()
        scheme = fwd_proto or request.url.scheme
        host = fwd_host or request.headers.get("host") or request.url.netloc
        if host and "localhost" not in host and "127.0.0.1" not in host:
            return f"{scheme}://{host}".rstrip("/")
    return base or "http://localhost:8000"


def public_app_url(request: Optional[Request] = None) -> str:
    app_url = (APP_URL or "").strip().rstrip("/")
    if app_url and "localhost" not in app_url and "127.0.0.1" not in app_url:
        return app_url
    return public_base_url(request)


def is_deliverable_phone(p: Optional[str]) -> bool:
    """False for empty numbers and synthetic '+g...' Google-only placeholders."""
    s = (p or "").strip()
    if not s or s.startswith("+g"):
        return False
    d = norm_phone(s)
    return bool(d and len(d) >= 11 and d[1:].isdigit())


def haversine_m(lat1, lng1, lat2, lng2) -> float:
    r = 6371000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = p2 - p1
    dl = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def signed_url(path: Optional[str], seconds: int = 3600) -> Optional[str]:
    if not path:
        return None
    try:
        res = db.storage.from_(BUCKET).create_signed_url(path, seconds)
        return res.get("signedURL") or res.get("signedUrl")
    except Exception as e:  # noqa: BLE001
        print("signed url error:", e)
        return None


# ---- SMS (Twilio / Fast2SMS / MSG91) ---------------------------------------
def sms_providers_status() -> dict:
    return {
        "twilio": bool(TWILIO_SID and TWILIO_TOKEN and TWILIO_FROM),
        "fast2sms": bool(FAST2SMS_API_KEY),
        "msg91": bool(MSG91_API_KEY),
    }


def sms_configured() -> bool:
    return any(sms_providers_status().values())


def _sms_twilio(dest: str, body: str) -> tuple[bool, str]:
    try:
        r = httpx.post(
            f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_SID}/Messages.json",
            auth=(TWILIO_SID, TWILIO_TOKEN),
            data={"To": dest, "From": TWILIO_FROM, "Body": body},
            timeout=6,
        )
        if r.status_code in (200, 201):
            return True, "sent via Twilio"
        detail = r.text[:180]
        try:
            detail = r.json().get("message") or detail
        except Exception:  # noqa: BLE001
            pass
        return False, f"Twilio HTTP {r.status_code}: {detail}"
    except Exception as e:  # noqa: BLE001
        return False, f"Twilio error: {type(e).__name__} {str(e)[:100]}"


def _sms_fast2sms(dest: str, body: str) -> tuple[bool, str]:
    # Fast2SMS delivers to 10-digit Indian mobile numbers only.
    if not (dest.startswith("+91") and len(dest) == 13 and dest[3:].isdigit()):
        return False, "Fast2SMS only supports +91 Indian mobile numbers"
    local = dest[3:]
    try:
        r = httpx.post(
            "https://www.fast2sms.com/dev/bulkV2",
            headers={"authorization": FAST2SMS_API_KEY},
            json={"route": "q", "message": body[:480], "language": "english",
                  "flash": 0, "numbers": local},
            timeout=6,
        )
        data = r.json() if r.content else {}
        if r.status_code == 200 and (data.get("return") is True or data.get("return") == "true"):
            return True, "sent via Fast2SMS"
        msg = data.get("message") if isinstance(data, dict) else r.text[:150]
        return False, f"Fast2SMS: {msg}"
    except Exception as e:  # noqa: BLE001
        return False, f"Fast2SMS error: {type(e).__name__} {str(e)[:100]}"


def _sms_msg91(dest: str, body: str) -> tuple[bool, str]:
    try:
        digits = dest.lstrip("+")
        if MSG91_TEMPLATE_ID:
            r = httpx.post(
                "https://control.msg91.com/api/v5/flow/",
                headers={"authkey": MSG91_API_KEY, "Content-Type": "application/json"},
                json={"template_id": MSG91_TEMPLATE_ID, "short_url": "1",
                      "recipients": [{"mobiles": digits}]},
                timeout=6,
            )
        else:
            r = httpx.post(
                "https://api.msg91.com/api/v2/sendhttp.php",
                params={"authkey": MSG91_API_KEY, "mobiles": digits, "message": body[:480],
                        "sender": MSG91_SENDER_ID, "route": MSG91_ROUTE,
                        "country": "91" if dest.startswith("+91") else "0",
                        "response": "json"},
                timeout=6,
            )
        txt = (r.text or "").strip()
        low = txt.lower()
        if r.status_code in (200, 201) and "error" not in low[:160] and '"type":"error"' not in low.replace(" ", ""):
            return True, "sent via MSG91"
        return False, f"MSG91 HTTP {r.status_code}: {txt[:160]}"
    except Exception as e:  # noqa: BLE001
        return False, f"MSG91 error: {type(e).__name__} {str(e)[:100]}"


def send_sms_result(to: str, body: str) -> dict:
    """Sends SMS synchronously via configured gateways and reports the real outcome."""
    dest = norm_phone(to) if is_deliverable_phone(to) else ""
    if not dest:
        print(f"[SMS skipped - invalid phone] to={to}")
        return {"ok": False, "provider": None, "detail": "Invalid or placeholder phone number"}
    providers = sms_providers_status()
    errors = []
    attempts = [
        ("twilio", providers["twilio"], _sms_twilio),
        ("fast2sms", providers["fast2sms"], _sms_fast2sms),
        ("msg91", providers["msg91"], _sms_msg91),
    ]
    for name, enabled, fn in attempts:
        if not enabled:
            continue
        ok, detail = fn(dest, body)
        if ok:
            return {"ok": True, "provider": name, "detail": detail}
        errors.append(detail)
        print(f"[SMS {name} failed] {detail}")
    detail = "; ".join(errors) if errors else (
        "No SMS gateway configured on the server. Add TWILIO_SID/TWILIO_TOKEN/TWILIO_FROM "
        "(note: Twilio trial only texts verified numbers), FAST2SMS_API_KEY, or MSG91_API_KEY."
    )
    if not providers["twilio"] and not providers["fast2sms"] and not providers["msg91"]:
        print(f"[SMS skipped - gateway not configured] to={dest} body={body}")
    return {"ok": False, "provider": None, "detail": detail}


def send_sms(to: str, body: str) -> bool:
    return bool(send_sms_result(to, body).get("ok"))


# ---- FCM push (optional) --------------------------------------------------
_fcm_ready: Optional[bool] = None


def fcm_init() -> bool:
    global _fcm_ready
    if _fcm_ready is not None:
        return _fcm_ready
    raw = os.getenv("FIREBASE_CREDENTIALS_JSON", "")
    path = os.getenv("FIREBASE_CREDENTIALS_FILE", "")
    try:
        import firebase_admin
        from firebase_admin import credentials
        if raw:
            cred = credentials.Certificate(json.loads(raw))
        elif path and os.path.exists(path):
            cred = credentials.Certificate(path)
        else:
            _fcm_ready = False
            return False
        if not firebase_admin._apps:
            firebase_admin.initialize_app(cred)
        _fcm_ready = True
    except Exception as e:  # noqa: BLE001
        print("FCM init failed:", e)
        _fcm_ready = False
    return _fcm_ready


def send_push(token: str, title: str, body: str, data: dict) -> bool:
    """Send a push notification to one device; returns True when accepted.

    The app stores the token with a provider prefix so one column is enough:
      * "fcm:<token>"  -> native FCM token, delivered with firebase-admin
      * "expo:<token>" -> Expo push token, delivered with the Expo push service
      * "<token>"      -> assumed to be a raw FCM token (older installs)
    """
    if not token:
        return False
    provider, _, raw = token.partition(":")
    if provider not in ("fcm", "expo"):
        provider, raw = "fcm", token
    raw = raw.strip()
    if not raw:
        return False

    if provider == "expo":
        return _send_expo_push(raw, title, body, data)

    if not fcm_init():
        return False
    try:
        from firebase_admin import messaging
        messaging.send(messaging.Message(
            token=raw,
            notification=messaging.Notification(title=title, body=body),
            data={k: str(v) for k, v in data.items()},
            android=messaging.AndroidConfig(priority="high"),
        ))
        return True
    except Exception as e:  # noqa: BLE001
        print("FCM send error:", e)
        return False


def _send_expo_push(expo_token: str, title: str, body: str, data: dict) -> bool:
    """Delivers an Expo push token through Expo's push service."""
    payload = {
        "to": expo_token,
        "title": title,
        "body": body,
        "data": {k: str(v) for k, v in data.items()},
        "sound": "default",
        "channelId": "default",
        "priority": "high",
    }
    try:
        r = httpx.post("https://exp.host/--/api/v2/push/send", json=payload, timeout=10)
        if r.status_code >= 300:
            print("Expo push error:", r.status_code, r.text[:200])
            return False
        try:
            body_json = r.json()
            ticket = body_json.get("data")
            if isinstance(ticket, dict) and ticket.get("status") == "error":
                print("Expo push ticket error:", ticket)
                return False
        except Exception:  # noqa: BLE001
            pass
        return True
    except Exception as e:  # noqa: BLE001
        print("Expo push exception:", e)
        return False


def _push_tokens_for_contact_phones(phones: set[str]) -> list[str]:
    """Find push tokens for contact phone numbers regardless of stored format."""
    if not phones:
        return []
    wanted = set()
    for p in phones:
        n = norm_phone(p)
        if n:
            wanted.add(n)
            if n.startswith("+91"):
                wanted.add(n[1:])
                wanted.add(n[3:])
    found: list[str] = []
    seen_tokens = set()
    try:
        rows = db.table("users").select("phone,fcm_token").limit(2000).execute().data
    except Exception as e:  # noqa: BLE001
        print("push lookup error:", e)
        return []
    for u in rows:
        tok = u.get("fcm_token")
        if not tok or tok in seen_tokens:
            continue
        up = (u.get("phone") or "").strip()
        variants = {up, norm_phone(up)}
        n = norm_phone(up)
        if n.startswith("+91"):
            variants.update({n[1:], n[3:]})
        if variants & wanted:
            seen_tokens.add(tok)
            found.append(tok)
    return found


def _parallel_call(fn, items: list):
    if not items:
        return []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(6, len(items))) as pool:
        futs = [pool.submit(fn, *it) for it in items]
        out = []
        for f in futs:
            try:
                out.append(f.result(timeout=20))
            except Exception:  # noqa: BLE001
                out.append(None)
        return out


def notify_contacts(user_name: str, contacts: list, link: str,
                    lat: float, lng: float, alert_id: str) -> dict:
    """Sends emergency SMS + push to all contacts and reports real counts."""
    maps = f"https://maps.google.com/?q={lat},{lng}" if (lat or lng) else ""
    msg = f"EMERGENCY! {user_name} needs help. Live location: {link}" + (f" Map: {maps}" if maps else " (GPS locating...)")
    valid = [c for c in contacts if is_deliverable_phone(c.get("phone"))]
    sms_results = _parallel_call(send_sms_result, [(c["phone"], msg) for c in valid])
    sms_sent = sum(1 for r in sms_results if r and r.get("ok"))
    sms_details = [r.get("detail") for r in sms_results if r and not r.get("ok") and r.get("detail")]

    push_tokens = _push_tokens_for_contact_phones({c["phone"] for c in valid})
    push_results = _parallel_call(
        send_push,
        [(tok, "EMERGENCY ALERT", f"{user_name} needs help!",
          {"type": "sos", "track_link": link, "lat": lat, "lng": lng, "alert_id": alert_id})
         for tok in push_tokens],
    )
    push_sent = sum(1 for ok in push_results if ok)
    provider = next((r.get("provider") for r in sms_results if r and r.get("ok") and r.get("provider")), None)
    return {
        "sms_sent": sms_sent,
        "sms_total": len(valid),
        "push_sent": push_sent,
        "push_total": len(push_tokens),
        "sms_configured": sms_configured(),
        "sms_provider": provider,
        "detail": sms_details[0] if sms_details else "",
        "contacts_count": len(contacts),
    }


def notify_safe(user_name: str, contacts: list, alert_id: Optional[str] = None) -> dict:
    valid = [c for c in contacts if is_deliverable_phone(c.get("phone"))]
    sms_results = _parallel_call(
        send_sms_result,
        [(c["phone"], f"{user_name} has marked themselves SAFE. Alert closed.") for c in valid],
    )
    sms_sent = sum(1 for r in sms_results if r and r.get("ok"))
    push_tokens = _push_tokens_for_contact_phones({c["phone"] for c in valid})
    push_results = _parallel_call(
        send_push,
        [(tok, "Safety update", f"{user_name} marked themselves safe.",
          {"type": "sos_resolved", "alert_id": alert_id or ""})
         for tok in push_tokens],
    )
    push_sent = sum(1 for ok in push_results if ok)
    return {"sms_sent": sms_sent, "sms_total": len(valid), "push_sent": push_sent, "push_total": len(push_tokens)}


# --------------------------------------------------------------------------
# Account tokens (password reset / email verification) - hashed at rest
# --------------------------------------------------------------------------
def _hash_token(raw: str) -> str:
    return hashlib.sha256((raw or "").encode("utf-8")).hexdigest()


def _make_token(hours: int = 1) -> tuple[str, str, str]:
    raw = secrets.token_urlsafe(32)
    return raw, _hash_token(raw), (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()


def send_account_email(to_email: str, subject: str, body: str) -> bool:
    """Sends an account email via SMTP if configured; otherwise logs for demo/dev."""
    if not to_email:
        return False
    if not (SMTP_HOST and SMTP_FROM):
        print(f"[EMAIL skipped - SMTP not configured] to={to_email} subject={subject}\n{body}")
        return False
    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = SMTP_FROM
        msg["To"] = to_email
        msg.set_content(body)
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as s:
            s.starttls()
            if SMTP_USER:
                s.login(SMTP_USER, SMTP_PASS)
            s.send_message(msg)
        return True
    except Exception as e:  # noqa: BLE001
        print("Email send failed:", e, "| to=", to_email)
        return False


# --------------------------------------------------------------------------
# Auth
# --------------------------------------------------------------------------
bearer = HTTPBearer()


# --------------------------------------------------------------------------
# Very small in-memory rate limiter (protects the auth endpoints)
# --------------------------------------------------------------------------
_RATE_BUCKETS: dict = {}


def rate_limit(key: str, limit: int, seconds: int):
    now = time.time()
    hits = [t for t in _RATE_BUCKETS.get(key, []) if now - t < seconds]
    if len(hits) >= limit:
        _RATE_BUCKETS[key] = hits
        raise HTTPException(429, "Too many attempts. Please wait a minute and try again.")
    hits.append(now)
    _RATE_BUCKETS[key] = hits


def make_token(uid: str) -> str:
    exp = datetime.now(timezone.utc) + timedelta(days=JWT_DAYS)
    return jwt.encode({"sub": uid, "exp": exp}, JWT_SECRET, algorithm="HS256")


BCRYPT_MAX_BYTES = 72


def pw_bytes(password: str) -> bytes:
    """bcrypt only hashes the first 72 BYTES and raises for longer input."""
    raw = (password or "").encode("utf-8")
    if len(raw) <= BCRYPT_MAX_BYTES:
        return raw
    return raw[:BCRYPT_MAX_BYTES]


def hash_password(password: str) -> str:
    return bcrypt.hashpw(pw_bytes(password), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw_bytes(password), (hashed or "").encode())
    except (ValueError, TypeError):
        return False


def current_user(cred: HTTPAuthorizationCredentials = Depends(bearer)) -> str:
    try:
        payload = jwt.decode(cred.credentials, JWT_SECRET, algorithms=["HS256"])
        return payload["sub"]
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token")


def admin_user(request: Request, uid: str = Depends(current_user)) -> str:
    # Allow a configured shared admin token for operational access
    if ADMIN_TOKEN and request.headers.get("x-admin-token") == ADMIN_TOKEN:
        return uid
    try:
        rows = db.table("users").select("id,phone,role").eq("id", uid).limit(1).execute().data
    except Exception:
        rows = db.table("users").select("id,phone").eq("id", uid).limit(1).execute().data
    if not rows:
        raise HTTPException(403, "Admin access required")
    u = rows[0]
    if u.get("role") == "admin":
        return uid
    if ADMIN_PHONES and norm_phone(u.get("phone", "")) in {norm_phone(p) for p in ADMIN_PHONES}:
        return uid
    raise HTTPException(403, "Admin access required")


def _phone_variants(raw: str) -> list[str]:
    s = (raw or "").strip()
    if not s:
        return []
    out = [s]
    if s.startswith("+"):
        out.append(s[1:])
    digits = "".join(ch for ch in s if ch.isdigit())
    if digits:
        out.append("+" + digits)
        out.append(digits)
    n = norm_phone(s)
    if n and n[1:].isdigit():
        out.append(n)
        out.append(n[1:])
        if n.startswith("+91"):
            out.append(n[3:])
    seen, uniq = set(), []
    for v in out:
        if v and v not in seen:
            seen.add(v)
            uniq.append(v)
    return uniq


def _scan_users(select_cols: str = "*", limit: int = 2000) -> list[dict]:
    try:
        return db.table("users").select(select_cols).limit(limit).execute().data or []
    except Exception:  # noqa: BLE001
        return []


def _find_user_by_identifier(identifier: Optional[str], select_cols: str = "*") -> Optional[dict]:
    """Finds a user by phone (any common format) or case-insensitive email."""
    ident = (identifier or "").strip()
    if not ident:
        return None
    if "@" in ident:
        low = ident.lower()
        try:
            rows = db.table("users").select(select_cols).ilike("email", ident).limit(10).execute().data
            for r in rows or []:
                if (r.get("email") or "").strip().lower() == low:
                    return r
        except Exception:  # noqa: BLE001
            pass
        try:
            rows = db.table("users").select(select_cols).eq("email", low).limit(5).execute().data
            if rows:
                return rows[0]
        except Exception:  # noqa: BLE001
            pass
        for r in _scan_users(select_cols):
            if (r.get("email") or "").strip().lower() == low:
                return r
        return None

    variants = _phone_variants(ident)
    try:
        rows = db.table("users").select(select_cols).in_("phone", variants).limit(10).execute().data
        if rows:
            target_n = norm_phone(ident)
            for r in rows:
                if norm_phone(r.get("phone") or "") == target_n:
                    return r
            return rows[0]
    except Exception:  # noqa: BLE001
        pass
    target_n = norm_phone(ident)
    if target_n and target_n[1:].isdigit():
        for r in _scan_users(select_cols):
            if norm_phone(r.get("phone") or "") == target_n:
                return r
    return None


def _user_payload(u: dict) -> dict:
    d = _safe_user(u)
    d.setdefault("id", u.get("id"))
    d.setdefault("name", u.get("name"))
    d.setdefault("phone", u.get("phone"))
    d.setdefault("email", u.get("email"))
    return d


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    phone: str = Field(min_length=10, max_length=16)
    email: Optional[str] = None
    password: str = Field(min_length=8, max_length=72)


class LoginIn(BaseModel):
    phone: Optional[str] = None
    email: Optional[str] = None
    identifier: Optional[str] = None
    password: str = Field(min_length=1)


class FcmIn(BaseModel):
    token: str
    provider: Optional[Literal["expo", "fcm"]] = None


@app.post("/auth/register", tags=["Auth"])
def register(d: RegisterIn, request: Request, bg: BackgroundTasks):
    rate_limit(f"register:{request.client.host if request.client else 'unknown'}", 10, 300)
    phone = norm_phone(d.phone)
    if db.table("users").select("id").eq("phone", phone).limit(1).execute().data:
        raise HTTPException(409, "Phone already registered")
    pw_hash = hash_password(d.password)
    payload = {"name": d.name, "phone": phone, "email": d.email, "password_hash": pw_hash}
    # Best-effort: include verification fields if schema is migrated
    raw_v, hash_v, exp_v = _make_token(24)
    if d.email:
        payload.update({"email_verified": False, "verification_token": hash_v, "verification_expires": exp_v})
    try:
        u = db.table("users").insert(payload).execute().data[0]
    except Exception:
        u = db.table("users").insert({
            "name": d.name, "phone": phone, "email": d.email, "password_hash": pw_hash
        }).execute().data[0]
    if d.email:
        link = f"{public_base_url(request)}/verify-email?token={raw_v}"
        bg.add_task(send_account_email, d.email, "Verify your Suraksha email",
                    f"Welcome to Suraksha.\n\nVerify your email: {link}\n\nIf you did not create this account, ignore this message.")
    return {"token": make_token(u["id"]),
            "user": _user_payload(u) if "id" in u else {"id": u["id"], "name": u["name"], "phone": u["phone"], "email": u.get("email")},
            "verification_sent": bool(d.email)}


@app.post("/auth/login", tags=["Auth"])
def login(d: LoginIn, request: Request):
    rate_limit(f"login:{request.client.host if request.client else 'unknown'}", 15, 300)
    ident = (d.phone or d.email or d.identifier or "").strip()
    if not ident:
        raise HTTPException(400, "Enter your phone number or email")
    u = _find_user_by_identifier(ident, "*")
    if not u or not verify_password(d.password, u.get("password_hash")):
        raise HTTPException(401, "Wrong phone/email or password")
    return {"token": make_token(u["id"]), "user": _user_payload(u)}


_USER_FIELDS = "id,name,phone,email,email_verified,phone_verified,blood_group,medical_info,emergency_notes,address,profile_photo_url,role"


def _safe_user(row: dict) -> dict:
    # Never expose password hashes or token hashes
    keep = {"id", "name", "phone", "email", "email_verified", "phone_verified", "blood_group",
            "medical_info", "emergency_notes", "address", "profile_photo_url", "role"}
    return {k: row.get(k) for k in keep if k in row}


@app.get("/auth/me", tags=["Auth"])
def me(uid: str = Depends(current_user)):
    rows = db.table("users").select(_USER_FIELDS).eq("id", uid).limit(1).execute().data
    if not rows:
        # Backward-compatible fallback if new columns are not migrated yet
        rows = db.table("users").select("id,name,phone,email").eq("id", uid).limit(1).execute().data
        if not rows:
            raise HTTPException(404, "User not found")
    return _safe_user(rows[0])


class ProfileIn(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=80)
    email: Optional[str] = None
    blood_group: Optional[str] = Field(None, max_length=8)
    medical_info: Optional[str] = Field(None, max_length=2000)
    emergency_notes: Optional[str] = Field(None, max_length=1000)
    address: Optional[str] = Field(None, max_length=500)
    profile_photo_url: Optional[str] = Field(None, max_length=2000)


@app.patch("/auth/profile", tags=["Auth"])
def update_profile(d: ProfileIn, uid: str = Depends(current_user)):
    patch = {"updated_at": now_iso()}
    if d.name is not None:
        patch["name"] = d.name.strip()
    if d.email is not None:
        patch["email"] = d.email.strip() or None
    if d.blood_group is not None:
        patch["blood_group"] = (d.blood_group or "").strip() or None
    if d.medical_info is not None:
        patch["medical_info"] = (d.medical_info or "").strip() or None
    if d.emergency_notes is not None:
        patch["emergency_notes"] = (d.emergency_notes or "").strip() or None
    if d.address is not None:
        patch["address"] = (d.address or "").strip() or None
    if d.profile_photo_url is not None:
        patch["profile_photo_url"] = (d.profile_photo_url or "").strip() or None
    if len(patch) <= 1:
        raise HTTPException(400, "Nothing to update")
    try:
        db.table("users").update(patch).eq("id", uid).execute()
        rows = db.table("users").select(_USER_FIELDS).eq("id", uid).limit(1).execute().data
    except Exception:
        # Fallback if additive columns are not migrated
        basic = {k: v for k, v in patch.items() if k in ("name", "email", "updated_at")}
        db.table("users").update(basic).eq("id", uid).execute()
        rows = db.table("users").select("id,name,phone,email").eq("id", uid).limit(1).execute().data
    if not rows:
        raise HTTPException(404, "User not found")
    return _safe_user(rows[0])


@app.post("/auth/profile/photo", tags=["Auth"])
def upload_profile_photo(file: UploadFile = File(...), uid: str = Depends(current_user)):
    data = file.file.read()
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Photo too large (max 5 MB)")
    ctype = file.content_type or "image/jpeg"
    if not ctype.startswith("image/"):
        raise HTTPException(400, "Please upload an image file")
    safe_name = os.path.basename(file.filename or "profile.jpg").replace(" ", "_")
    path = f"{uid}/profile/{uuid.uuid4().hex}_{safe_name}"
    try:
        db.storage.from_(BUCKET).upload(path=path, file=data, file_options={"content-type": ctype})
    except Exception as e:  # noqa: BLE001
        raise HTTPException(500, f"Photo upload failed: {e}")
    url = signed_url(path, 60 * 60 * 24 * 7)  # 7 days; client can refresh via profile
    try:
        db.table("users").update({"profile_photo_url": path, "updated_at": now_iso()}).eq("id", uid).execute()
    except Exception:
        pass
    return {"ok": True, "path": path, "url": url}


class ChangePasswordIn(BaseModel):
    current_password: Optional[str] = ""
    new_password: str = Field(min_length=8, max_length=72)


@app.post("/auth/change-password", tags=["Auth"])
def change_password(d: ChangePasswordIn, uid: str = Depends(current_user)):
    rows = db.table("users").select("phone,password_hash").eq("id", uid).limit(1).execute().data
    if not rows:
        raise HTTPException(404, "User not found")
    is_google_only = (rows[0].get("phone") or "").startswith("+g") and not (d.current_password or "").strip()
    if not is_google_only and not verify_password(d.current_password or "", rows[0]["password_hash"]):
        raise HTTPException(401, "Current password is incorrect")
    new_hash = hash_password(d.new_password)
    db.table("users").update({"password_hash": new_hash}).eq("id", uid).execute()
    return {"ok": True}


@app.post("/auth/fcm-token", tags=["Auth"])
def save_fcm(d: FcmIn, uid: str = Depends(current_user)):
    """Stores the device push token as "<provider>:<token>"."""
    token = (d.token or "").strip()
    if not token:
        raise HTTPException(400, "Missing push token")
    if ":" not in token and d.provider:
        token = f"{d.provider}:{token}"
    db.table("users").update({"fcm_token": token}).eq("id", uid).execute()
    return {"ok": True}


class ForgotPasswordIn(BaseModel):
    phone: Optional[str] = None
    email: Optional[str] = None
    identifier: Optional[str] = None


def _extract_reset_token(raw: str) -> str:
    s = (raw or "").strip()
    m = re.search(r"[?&#]token=([^&#\s]+)", s)
    if m:
        return unquote(m.group(1)).strip()
    return s


def _reset_expired(exp) -> bool:
    if not exp:
        return False
    try:
        dt = datetime.fromisoformat(str(exp).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt < datetime.now(timezone.utc)
    except Exception:  # noqa: BLE001
        return False


@app.post("/auth/forgot-password", tags=["Auth"])
def forgot_password(d: ForgotPasswordIn, request: Request):
    rate_limit(f"forgot:{request.client.host if request.client else 'unknown'}", 8, 300)
    ident = (d.phone or d.email or d.identifier or "").strip()
    if not ident:
        raise HTTPException(400, "Provide your phone number or email")
    u = _find_user_by_identifier(ident, "id,name,email,phone")
    # Always return ok=True so account existence is not enumerated.
    if not u:
        return {
            "ok": True,
            "message": "If an account exists with that phone/email, reset instructions are below.",
            "sms_sent": False, "email_sent": False,
            "sms_configured": sms_configured(), "delivery": "",
        }
    code = str(secrets.randbelow(900000) + 100000)
    exp = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
    try:
        db.table("users").update({"reset_token": _hash_token(code), "reset_expires": exp}).eq("id", u["id"]).execute()
    except Exception as e:  # noqa: BLE001
        print("reset code store failed (run schema migration?):", e)
        raise HTTPException(503, "Password reset storage is unavailable on this server. Run schema.sql.")

    link = f"{public_base_url(request)}/reset-password?token={code}"
    email_msg = (
        f"Hi {u.get('name') or 'there'},\n\n"
        f"Your Suraksha password reset code is: {code}\n\n"
        f"You can also reset directly here (valid 15 minutes): {link}\n\n"
        f"If you did not request this, ignore this message."
    )
    sms_res = {"ok": False, "provider": None, "detail": "No deliverable phone on account"}
    if is_deliverable_phone(u.get("phone")):
        sms_res = send_sms_result(u["phone"], f"Your Suraksha password reset code is {code}. Valid for 15 minutes.")
    email_sent = False
    if u.get("email"):
        email_sent = send_account_email(u["email"], "Your Suraksha password reset code", email_msg)

    sms_sent = bool(sms_res.get("ok"))
    if sms_sent and email_sent:
        delivery = "Reset code sent by SMS and email."
    elif sms_sent:
        delivery = f"Reset code sent by SMS via {sms_res.get('provider')}."
    elif email_sent:
        delivery = "Reset code sent to your email address."
    else:
        delivery = sms_res.get("detail") or "SMS and email delivery are not configured on this server."
        if not (SMTP_HOST and SMTP_FROM):
            delivery += " (Email SMTP is also not configured.)"

    resp = {
        "ok": True,
        "message": "Use the 6-digit code to set a new password (valid for 15 minutes).",
        "sms_sent": sms_sent,
        "email_sent": email_sent,
        "sms_configured": sms_configured(),
        "delivery": delivery,
        "expires_in_minutes": 15,
    }
    if APP_ENV not in ("prod", "production") and not (sms_sent or email_sent):
        resp["dev_code"] = code
    print(f"[password-reset] user={u['id']} sms_sent={sms_sent} email_sent={email_sent}")
    return resp


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=4, max_length=512)
    new_password: str = Field(min_length=8, max_length=72)
    phone: Optional[str] = None
    email: Optional[str] = None


@app.post("/auth/reset-password", tags=["Auth"])
def reset_password(d: ResetPasswordIn, request: Request):
    rate_limit(f"resetpw:{request.client.host if request.client else 'unknown'}", 15, 300)
    clean_token = _extract_reset_token(d.token)
    hashed = _hash_token(clean_token)
    try:
        rows = db.table("users").select("id,phone,email,reset_expires").eq("reset_token", hashed).limit(5).execute().data
    except Exception:
        raise HTTPException(503, "Password reset is not configured on this server yet. Run schema.sql.")
    ident = (d.phone or d.email or "").strip()
    if ident and rows:
        target_email = ident.lower() if "@" in ident else None
        target_phone = norm_phone(ident) if "@" not in ident else None
        matched = [
            r for r in rows
            if (target_email and (r.get("email") or "").strip().lower() == target_email)
            or (target_phone and norm_phone(r.get("phone") or "") == target_phone)
        ]
        rows = matched
    if not rows:
        raise HTTPException(400, "Invalid or expired reset code / link. Please request a new code.")
    u = rows[0]
    if _reset_expired(u.get("reset_expires")):
        raise HTTPException(400, "Reset code has expired. Please request a new code.")
    db.table("users").update({
        "password_hash": hash_password(d.new_password),
        "reset_token": None, "reset_expires": None,
    }).eq("id", u["id"]).execute()
    return {"ok": True, "message": "Password updated. Please sign in with your new password."}


class VerifyEmailIn(BaseModel):
    token: str = Field(min_length=10)


@app.post("/auth/verify-email", tags=["Auth"])
def verify_email(d: VerifyEmailIn):
    hashed = _hash_token(d.token)
    try:
        rows = db.table("users").select("id,verification_expires").eq("verification_token", hashed).limit(1).execute().data
    except Exception:
        raise HTTPException(503, "Email verification is not configured on this server yet. Run schema.sql.")
    if not rows:
        raise HTTPException(400, "Invalid or expired verification link")
    u = rows[0]
    exp = u.get("verification_expires")
    if exp:
        try:
            if datetime.fromisoformat(str(exp).replace("Z", "+00:00")) < datetime.now(timezone.utc):
                raise HTTPException(400, "Verification link has expired")
        except HTTPException:
            raise
        except Exception:
            pass
    db.table("users").update({
        "email_verified": True, "verification_token": None, "verification_expires": None,
    }).eq("id", u["id"]).execute()
    return {"ok": True, "message": "Email verified."}


@app.post("/auth/resend-verification", tags=["Auth"])
def resend_verification(request: Request, bg: BackgroundTasks, uid: str = Depends(current_user)):
    rows = db.table("users").select("id,name,email,email_verified").eq("id", uid).limit(1).execute().data
    if not rows:
        raise HTTPException(404, "User not found")
    u = rows[0]
    if u.get("email_verified"):
        return {"ok": True, "message": "Email is already verified."}
    if not u.get("email"):
        raise HTTPException(400, "Add an email address to your profile first.")
    raw, hashed, exp = _make_token(24)
    try:
        db.table("users").update({"verification_token": hashed, "verification_expires": exp}).eq("id", uid).execute()
    except Exception:
        raise HTTPException(503, "Email verification is not configured on this server yet. Run schema.sql.")
    link = f"{public_base_url(request)}/verify-email?token={raw}"
    bg.add_task(send_account_email, u["email"], "Verify your Suraksha email",
                f"Hi {u.get('name','')},\n\nVerify your email: {link}")
    return {"ok": True, "message": "Verification email sent."}


class OTPRequestIn(BaseModel):
    phone: str = Field(min_length=10, max_length=16)
    email: Optional[str] = Field(None, max_length=160)


@app.post("/auth/otp/request", tags=["Auth"])
def otp_request(d: OTPRequestIn, request: Request):
    rate_limit(f"otp:{request.client.host if request.client else 'unknown'}", 8, 300)
    phone = norm_phone(d.phone)
    if not is_deliverable_phone(d.phone):
        raise HTTPException(400, "Enter a valid 10-digit mobile number with country code if outside India")
    supplied_email = (d.email or "").strip().lower()
    if supplied_email and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", supplied_email):
        raise HTTPException(400, "Enter a valid email address")
    code = str(secrets.randbelow(900000) + 100000)
    hashed = _hash_token(code)
    expires = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
    existing = _find_user_by_identifier(phone, "id,email")
    try:
        if existing:
            db.table("users").update({"otp_hash": hashed, "otp_expires": expires, "otp_attempts": 0}).eq("id", existing["id"]).execute()
        else:
            placeholder_pw = hash_password(secrets.token_urlsafe(24))
            db.table("users").insert({
                "name": "Suraksha User", "phone": phone, "password_hash": placeholder_pw,
                "otp_hash": hashed, "otp_expires": expires, "otp_attempts": 0, "phone_verified": False,
            }).execute()
    except Exception as e:  # noqa: BLE001
        print("otp store failed (run schema migration?):", e)
        raise HTTPException(503, "Phone OTP is not configured on this server yet. Run schema.sql.")

    sms_res = send_sms_result(phone, f"Your Suraksha verification code is {code}. It expires in 10 minutes.")
    sms_sent = bool(sms_res.get("ok"))

    # Email fallback: existing accounts may only receive the code at the email
    # already on file (never an arbitrary caller-supplied address, which would
    # let someone take over another person's phone account). New accounts may
    # provide an email for delivery.
    email_to = ((existing or {}).get("email") or "").strip().lower() if existing else supplied_email
    email_sent = False
    if email_to:
        email_sent = send_account_email(
            email_to,
            "Your Suraksha verification code",
            f"Hi,\n\nYour Suraksha verification code is: {code}\n\n"
            f"It expires in 10 minutes. If you did not request this, ignore this message.",
        )

    print(f"[OTP] phone={phone} sms_sent={sms_sent} email_sent={email_sent}")
    if sms_sent and email_sent:
        message = "Verification code sent by SMS and email."
    elif sms_sent:
        message = f"Verification code sent by SMS via {sms_res.get('provider')}."
    elif email_sent:
        message = "Verification code sent to your email address."
    else:
        message = "SMS could not be delivered. " + (sms_res.get("detail") or "Configure an SMS gateway on the server.")
        if not (SMTP_HOST and SMTP_FROM):
            message += " Email SMTP is also not configured on the server."
    resp = {
        "ok": True,
        "message": message,
        "sms_sent": sms_sent,
        "email_sent": email_sent,
        "sms_configured": sms_configured(),
        "email_configured": bool(SMTP_HOST and SMTP_FROM),
        "sms_provider": sms_res.get("provider"),
        "delivery": sms_res.get("detail", ""),
    }
    if APP_ENV not in ("prod", "production") and not (sms_sent or email_sent):
        resp["dev_code"] = code
    return resp


class OTPVerifyIn(BaseModel):
    phone: str = Field(min_length=10, max_length=16)
    code: str = Field(min_length=4, max_length=8)
    name: Optional[str] = Field(None, max_length=80)


@app.post("/auth/otp/verify", tags=["Auth"])
def otp_verify(d: OTPVerifyIn):
    phone = norm_phone(d.phone)
    found = _find_user_by_identifier(d.phone, "*")
    rows = [found] if found else []
    if not rows:
        raise HTTPException(400, "Invalid code or phone number")
    u = rows[0]
    phone = u.get("phone") or phone
    attempts = int(u.get("otp_attempts") or 0)
    if attempts >= 5:
        raise HTTPException(429, "Too many attempts. Request a new code.")
    exp = u.get("otp_expires")
    if exp:
        try:
            if datetime.fromisoformat(str(exp).replace("Z", "+00:00")) < datetime.now(timezone.utc):
                raise HTTPException(400, "Code expired. Request a new one.")
        except HTTPException:
            raise
        except Exception:
            pass
    if _hash_token(d.code.strip()) != (u.get("otp_hash") or ""):
        try:
            db.table("users").update({"otp_attempts": attempts + 1}).eq("id", u["id"]).execute()
        except Exception:
            pass
        raise HTTPException(400, "Invalid code")
    patch = {"otp_hash": None, "otp_expires": None, "otp_attempts": 0, "phone_verified": True}
    if d.name and d.name.strip():
        patch["name"] = d.name.strip()
    try:
        db.table("users").update(patch).eq("id", u["id"]).execute()
    except Exception:
        db.table("users").update({"name": patch.get("name", u.get("name", "User"))}).eq("id", u["id"]).execute()
    rows = db.table("users").select(_USER_FIELDS).eq("id", u["id"]).limit(1).execute().data
    if not rows:
        rows = db.table("users").select("id,name,phone,email").eq("id", u["id"]).limit(1).execute().data
    user = _safe_user(rows[0]) if rows else {"id": u["id"], "name": patch.get("name", u.get("name")), "phone": phone}
    return {"token": make_token(u["id"]), "user": user}


class GoogleAuthIn(BaseModel):
    id_token: Optional[str] = ""
    credential: Optional[str] = None  # Google Identity Services uses "credential"
    access_token: Optional[str] = None
    name: Optional[str] = None


def allowed_google_client_ids() -> set[str]:
    keys = (
        "GOOGLE_CLIENT_ID", "GOOGLE_WEB_CLIENT_ID", "GOOGLE_ANDROID_CLIENT_ID",
        "GOOGLE_IOS_CLIENT_ID", "EXPO_PUBLIC_GOOGLE_CLIENT_ID",
    )
    return {os.getenv(k, "").strip() for k in keys if os.getenv(k, "").strip()}


@app.get("/auth/google/config", tags=["Auth"])
def google_auth_config(request: Request):
    """Public setup diagnostics for the app's Google Sign-In screen (no secrets)."""
    return {
        "client_id_configured": bool(allowed_google_client_ids()),
        "callback_url": f"{public_base_url(request)}/auth/google/callback",
        "allowed_return_urls": [
            u.strip().rstrip("/")
            for u in (os.getenv("ALLOWED_GOOGLE_RETURN_URLS") or "").split(",")
            if u.strip()
        ],
    }


def _verify_google_identity(d: GoogleAuthIn) -> dict:
    expected = allowed_google_client_ids()
    id_token = (d.id_token or d.credential or "").strip()
    try:
        if id_token:
            r = httpx.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": id_token}, timeout=12)
            if r.status_code != 200:
                raise HTTPException(401, "Invalid or expired Google sign-in token. Please try again.")
            info = r.json()
            iss = str(info.get("iss") or "")
            if iss and iss not in ("accounts.google.com", "https://accounts.google.com"):
                raise HTTPException(401, "Google sign-in token came from an unexpected issuer.")
            aud = info.get("aud") or ""
            azp = info.get("azp") or ""
            if expected and aud not in expected and azp not in expected:
                raise HTTPException(
                    401,
                    "This Google OAuth Client ID is not allowed on the backend. "
                    "Set GOOGLE_CLIENT_ID on the backend to the same Web OAuth client ID used by the app.",
                )
            if not expected:
                print("[google] GOOGLE_CLIENT_ID is not set on the backend; "
                      "accepting any Google-issued audience (set it to restrict sign-in to your OAuth client).")
            return info
        if d.access_token:
            r = httpx.get(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {d.access_token}"},
                timeout=12,
            )
            if r.status_code != 200:
                raise HTTPException(401, "Invalid Google access token. Please try again.")
            info = r.json()
            if expected:
                tr = httpx.get("https://oauth2.googleapis.com/tokeninfo", params={"access_token": d.access_token}, timeout=10)
                aud = (tr.json() or {}).get("aud") if tr.status_code == 200 else ""
                if aud and aud not in expected:
                    raise HTTPException(401, "Google token audience does not match this app.")
            return info
        raise HTTPException(400, "Missing Google ID token")
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        print("Google verify error:", e)
        raise HTTPException(502, "Could not reach Google to verify sign-in. Check internet and try again.")


@app.post("/auth/google", tags=["Auth"])
def google_auth(d: GoogleAuthIn):
    """Verifies a Google ID token (or access token) and signs in/up the user."""
    info = _verify_google_identity(d)
    email = (info.get("email") or "").strip().lower() or None
    google_id = info.get("sub")
    name = (d.name or info.get("name") or (email.split("@")[0] if email else "Google User")).strip()[:80]
    if not google_id and not email:
        raise HTTPException(400, "Google account information is incomplete")
    u = None
    if google_id:
        try:
            rows = db.table("users").select("*").eq("google_id", google_id).limit(1).execute().data
            if rows:
                u = rows[0]
        except Exception:  # noqa: BLE001
            pass
    if not u and email:
        u = _find_user_by_identifier(email, "*")
    if not u:
        placeholder_phone = f"+g{str(google_id or uuid.uuid4().hex)[:14]}"
        pw_hash = hash_password(secrets.token_urlsafe(24))
        payload = {
            "name": name, "phone": placeholder_phone, "email": email,
            "password_hash": pw_hash, "email_verified": bool(info.get("email_verified", True)),
        }
        if google_id:
            payload["google_id"] = google_id
        try:
            u = db.table("users").insert(payload).execute().data[0]
        except Exception:  # noqa: BLE001
            payload.pop("google_id", None)
            u = db.table("users").insert(payload).execute().data[0]
    else:
        patch = {}
        if google_id:
            patch["google_id"] = google_id
        if email and not u.get("email"):
            patch["email"] = email
        if patch:
            try:
                db.table("users").update(patch).eq("id", u["id"]).execute()
            except Exception:  # noqa: BLE001
                pass
    rows = db.table("users").select(_USER_FIELDS).eq("id", u["id"]).limit(1).execute().data
    if not rows:
        rows = db.table("users").select("id,name,phone,email").eq("id", u["id"]).limit(1).execute().data
    return {"token": make_token(u["id"]), "user": _user_payload(rows[0]) if rows else {"id": u["id"], "name": name, "phone": "", "email": email}}


def _safe_return_to(state_raw: str, request: Request) -> str:
    """Decodes state JSON {'r': return_to} and restricts to safe app/web destinations."""
    default_web = public_base_url(request)
    candidate = ""
    try:
        raw = (state_raw or "").strip()
        if raw:
            pad = "=" * (-len(raw) % 4)
            obj = json.loads(base64.urlsafe_b64decode(raw + pad).decode("utf-8"))
            if isinstance(obj, dict):
                candidate = str(obj.get("r") or "").strip()
    except Exception:  # noqa: BLE001
        candidate = ""
    if candidate.startswith("suraksha://") or candidate.startswith("exp://"):
        return candidate
    if candidate.startswith("http://localhost") or candidate.startswith("http://127.0.0.1") or candidate.startswith("https://localhost"):
        return candidate
    if candidate.startswith("http://192.168.") or candidate.startswith("http://10."):
        return candidate
    # Same-origin web app or explicitly allowlisted web origins only — never send
    # an id_token fragment to an arbitrary https:// domain (open-redirect leak).
    allowed_hosts = {
        (os.getenv("RENDER_EXTERNAL_URL") or "").strip().rstrip("/"),
        (BASE_URL or "").strip().rstrip("/"),
        public_base_url(request),
        public_app_url(request),
    }
    for extra in (os.getenv("ALLOWED_GOOGLE_RETURN_URLS") or "").split(","):
        if extra.strip():
            allowed_hosts.add(extra.strip().rstrip("/"))
    for allowed in allowed_hosts:
        if allowed and (candidate == allowed or candidate.startswith(allowed + "/")):
            return candidate
    return default_web


@app.api_route("/auth/google/callback", methods=["GET", "POST"], response_class=HTMLResponse, include_in_schema=False)
async def google_oauth_callback(request: Request):
    """OAuth redirect bridge: receives Google's form_post id_token (or query error)

    and hands it back to the app via a 302 to `returnUrl#id_token=...`.
    A real HTTP redirect (rather than JS window.location) is required for
    Chrome Custom Tabs / ASWebAuthenticationSession to return to exp:// or
    suraksha:// deep links reliably. The token travels in the URL fragment,
    which browsers never send to a server, and only goes to safe destinations.
    """
    if request.method == "POST":
        form = await request.form()
        id_token = str(form.get("id_token") or "")
        state_raw = str(form.get("state") or "")
        err = str(form.get("error") or "")
    else:
        qp = request.query_params
        id_token = qp.get("id_token", "")
        state_raw = qp.get("state", "")
        err = qp.get("error", "")

    target = _safe_return_to(state_raw, request)
    base_target = target.split("#", 1)[0]
    if err or not id_token:
        dest = f"{base_target}#{urlencode({'google_error': err or 'missing_id_token'})}"
    else:
        dest = f"{base_target}#{urlencode({'id_token': id_token})}"

    return RedirectResponse(
        url=dest,
        status_code=302,
        headers={"Referrer-Policy": "no-referrer", "Cache-Control": "no-store"},
    )


# --------------------------------------------------------------------------
# Emergency contacts
# --------------------------------------------------------------------------
class ContactIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    phone: str = Field(min_length=10, max_length=16)
    relation: str = ""
    is_priority: bool = False
    is_guardian: bool = False


def _insert_contact(uid: str, payload: dict) -> dict:
    try:
        return db.table("emergency_contacts").insert(payload).execute().data[0]
    except Exception:
        # Fallback if priority/guardian columns are not migrated
        basic = {k: v for k, v in payload.items() if k in ("user_id", "name", "phone", "relation")}
        return db.table("emergency_contacts").insert(basic).execute().data[0]


@app.get("/contacts", tags=["Contacts"])
def list_contacts(uid: str = Depends(current_user)):
    try:
        rows = db.table("emergency_contacts").select("*").eq("user_id", uid) \
                 .order("is_priority", desc=True).order("created_at").execute().data
    except Exception:
        rows = db.table("emergency_contacts").select("*").eq("user_id", uid) \
                 .order("created_at").execute().data
    return rows


@app.post("/contacts", tags=["Contacts"])
def add_contact(d: ContactIn, uid: str = Depends(current_user)):
    count = len(db.table("emergency_contacts").select("id").eq("user_id", uid).execute().data)
    if count >= MAX_CONTACTS:
        raise HTTPException(400, f"Maximum {MAX_CONTACTS} contacts allowed")
    return _insert_contact(uid, {
        "user_id": uid, "name": d.name,
        "phone": norm_phone(d.phone), "relation": d.relation,
        "is_priority": bool(d.is_priority), "is_guardian": bool(d.is_guardian),
    })


class ContactImportIn(BaseModel):
    contacts: list[ContactIn] = Field(default_factory=list, max_length=10)


@app.post("/contacts/import", tags=["Contacts"])
def import_contacts(d: ContactImportIn, uid: str = Depends(current_user)):
    existing = db.table("emergency_contacts").select("phone").eq("user_id", uid).execute().data
    existing_phones = {norm_phone(r.get("phone", "")) for r in existing}
    added = []
    for c in d.contacts:
        if len(existing_phones) >= MAX_CONTACTS:
            break
        phone = norm_phone(c.phone)
        if not phone or phone in existing_phones:
            continue
        row = _insert_contact(uid, {
            "user_id": uid, "name": c.name or "Contact", "phone": phone,
            "relation": c.relation or "", "is_priority": bool(c.is_priority),
            "is_guardian": bool(c.is_guardian),
        })
        existing_phones.add(phone)
        added.append(row)
    return {"added": added, "count": len(added)}


@app.patch("/contacts/{contact_id}", tags=["Contacts"])
def update_contact(contact_id: str, d: ContactIn, uid: str = Depends(current_user)):
    rows = db.table("emergency_contacts").select("id").eq("id", contact_id) \
             .eq("user_id", uid).limit(1).execute().data
    if not rows:
        raise HTTPException(404, "Contact not found")
    payload = {
        "name": d.name, "phone": norm_phone(d.phone), "relation": d.relation,
        "is_priority": bool(d.is_priority), "is_guardian": bool(d.is_guardian),
    }
    try:
        db.table("emergency_contacts").update(payload).eq("id", contact_id).eq("user_id", uid).execute()
    except Exception:
        payload.pop("is_priority", None); payload.pop("is_guardian", None)
        db.table("emergency_contacts").update(payload).eq("id", contact_id).eq("user_id", uid).execute()
    return db.table("emergency_contacts").select("*").eq("id", contact_id).limit(1).execute().data[0]


@app.delete("/contacts/{contact_id}", tags=["Contacts"])
def delete_contact(contact_id: str, uid: str = Depends(current_user)):
    db.table("emergency_contacts").delete().eq("id", contact_id).eq("user_id", uid).execute()
    return {"ok": True}


# --------------------------------------------------------------------------
# SOS
# --------------------------------------------------------------------------
class SOSStart(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    trigger_type: Literal["button", "shake", "voice"] = "button"


class Loc(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


def valid_uuid(value) -> bool:
    """Postgres uuid columns reject anything that is not a UUID (error 22P02)."""
    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, AttributeError, TypeError):
        return False


def get_own_alert(alert_id: str, uid: str) -> dict:
    if not valid_uuid(alert_id):
        raise HTTPException(404, "Alert not found")
    rows = db.table("sos_alerts").select("*").eq("id", alert_id).eq("user_id", uid) \
             .limit(1).execute().data
    if not rows:
        raise HTTPException(404, "Alert not found")
    return rows[0]


@app.post("/sos/start", tags=["SOS"])
def start_sos(d: SOSStart, request: Request, uid: str = Depends(current_user)):
    user = db.table("users").select("name").eq("id", uid).limit(1).execute().data[0]
    contacts = db.table("emergency_contacts").select("name,phone").eq("user_id", uid) \
                 .execute().data
    base = public_base_url(request)

    # If an alert is already active (e.g. double trigger), reuse it
    active = db.table("sos_alerts").select("*").eq("user_id", uid).eq("status", "active") \
               .order("started_at", desc=True).limit(1).execute().data
    if active:
        a = active[0]
        started = datetime.fromisoformat(a["started_at"].replace("Z", "+00:00"))
        if datetime.now(timezone.utc) - started < timedelta(hours=2):
            return {"alert_id": a["id"], "track_token": a["track_token"],
                    "track_link": f"{base}/track/{a['track_token']}",
                    "contacts": contacts, "already_active": True, "notify": None}
        db.table("sos_alerts").update({"status": "resolved", "ended_at": now_iso()}) \
          .eq("id", a["id"]).execute()  # close stale alert

    token = secrets.token_urlsafe(12)
    alert = db.table("sos_alerts").insert({
        "user_id": uid, "lat": d.lat, "lng": d.lng,
        "trigger_type": d.trigger_type, "track_token": token
    }).execute().data[0]
    db.table("location_history").insert(
        {"alert_id": alert["id"], "lat": d.lat, "lng": d.lng}).execute()

    link = f"{base}/track/{token}"
    notify_summary = notify_contacts(user["name"], contacts, link, d.lat, d.lng, alert["id"])
    return {"alert_id": alert["id"], "track_token": token, "track_link": link,
            "contacts": contacts, "already_active": False, "notify": notify_summary,
            "sms_sent": notify_summary["sms_sent"], "push_sent": notify_summary["push_sent"]}


@app.post("/sos/{alert_id}/location", tags=["SOS"])
def update_location(alert_id: str, d: Loc, uid: str = Depends(current_user)):
    a = get_own_alert(alert_id, uid)
    if a["status"] != "active":
        raise HTTPException(409, "Alert already resolved")
    db.table("location_history").insert(
        {"alert_id": alert_id, "lat": d.lat, "lng": d.lng}).execute()
    db.table("sos_alerts").update({"lat": d.lat, "lng": d.lng}).eq("id", alert_id).execute()
    return {"ok": True}


@app.post("/sos/{alert_id}/resolve", tags=["SOS"])
def resolve_sos(alert_id: str, uid: str = Depends(current_user)):
    a = get_own_alert(alert_id, uid)
    if a["status"] == "resolved":
        return {"ok": True}
    db.table("sos_alerts").update({"status": "resolved", "ended_at": now_iso()}) \
      .eq("id", alert_id).execute()
    user = db.table("users").select("name").eq("id", uid).limit(1).execute().data[0]
    contacts = db.table("emergency_contacts").select("name,phone").eq("user_id", uid) \
                 .execute().data
    summary = notify_safe(user["name"], contacts, alert_id)
    return {"ok": True, "notify": summary}


@app.get("/sos/active", tags=["SOS"])
def active_alert(request: Request, uid: str = Depends(current_user)):
    rows = db.table("sos_alerts").select(
        "id,trigger_type,status,track_token,lat,lng,started_at,ended_at"
    ).eq("user_id", uid).eq("status", "active") \
             .order("started_at", desc=True).limit(1).execute().data
    if not rows:
        return {"active": None}
    a = rows[0]
    a["track_link"] = f"{public_base_url(request)}/track/{a['track_token']}"
    # The app restores the alert after a restart and shows who was notified.
    a["contacts"] = db.table("emergency_contacts").select("name,phone,relation") \
                       .eq("user_id", uid).execute().data
    return {"active": a}


@app.get("/sos/history", tags=["SOS"])
def sos_history(uid: str = Depends(current_user)):
    return db.table("sos_alerts").select("*").eq("user_id", uid) \
             .order("started_at", desc=True).limit(50).execute().data


@app.get("/sos/{alert_id}", tags=["SOS"])
def sos_detail(alert_id: str, request: Request, uid: str = Depends(current_user)):
    """Alert plus the location trail - used by the in-app timeline and map."""
    a = get_own_alert(alert_id, uid)
    trail = db.table("location_history").select("lat,lng,ts").eq("alert_id", alert_id) \
              .order("ts", desc=True).limit(200).execute().data
    contacts = db.table("emergency_contacts").select("name,phone,relation") \
                 .eq("user_id", uid).execute().data
    a["track_link"] = f"{public_base_url(request)}/track/{a['track_token']}"
    a["trail"] = list(reversed(trail))
    a["contacts"] = contacts
    return a


# --------------------------------------------------------------------------
# Evidence upload (audio / video / image) + incident reports
# --------------------------------------------------------------------------
@app.post("/media/upload", tags=["Evidence"])
def upload_media(
    file: UploadFile = File(...),
    alert_id: Optional[str] = Form(None),
    description: str = Form(""),
    lat: Optional[float] = Form(None),
    lng: Optional[float] = Form(None),
    is_anonymous: Optional[str] = Form(None),
    uid: str = Depends(current_user),
):
    if alert_id:
        get_own_alert(alert_id, uid)  # make sure it belongs to this user
    if description is None:
        description = ""
    data = file.file.read()
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"File too large (max {MAX_UPLOAD_MB} MB)")
    ctype = file.content_type or "application/octet-stream"
    safe_name = os.path.basename(file.filename or "evidence.bin").replace(" ", "_")
    path = f"{uid}/{alert_id or 'general'}/{uuid.uuid4().hex}_{safe_name}"
    try:
        db.storage.from_(BUCKET).upload(path=path, file=data,
                                        file_options={"content-type": ctype})
    except Exception as e:  # noqa: BLE001
        raise HTTPException(500, f"Storage upload failed: {e}")
    payload = {
        "user_id": uid, "alert_id": alert_id, "description": description,
        "media_url": path, "media_type": ctype,
    }
    if lat is not None and lng is not None:
        payload.update({"lat": lat, "lng": lng})
    if is_anonymous is not None:
        payload["is_anonymous"] = str(is_anonymous).lower() in ("1", "true", "yes", "on")
    try:
        rep = db.table("incident_reports").insert(payload).execute().data[0]
    except Exception:
        for k in ("lat", "lng", "is_anonymous"):
            payload.pop(k, None)
        rep = db.table("incident_reports").insert(payload).execute().data[0]
    return {"report_id": rep["id"], "path": path, "url": signed_url(path)}


class IncidentIn(BaseModel):
    description: str = Field(min_length=1, max_length=2000)
    alert_id: Optional[str] = None
    lat: Optional[float] = Field(None, ge=-90, le=90)
    lng: Optional[float] = Field(None, ge=-180, le=180)
    is_anonymous: bool = False


@app.post("/incidents", tags=["Evidence"])
def create_incident(d: IncidentIn, uid: str = Depends(current_user)):
    if d.alert_id:
        get_own_alert(d.alert_id, uid)
    payload = {
        "user_id": uid, "alert_id": d.alert_id, "description": d.description,
        "is_anonymous": bool(d.is_anonymous),
    }
    if d.lat is not None and d.lng is not None:
        payload.update({"lat": d.lat, "lng": d.lng})
    try:
        return db.table("incident_reports").insert(payload).execute().data[0]
    except Exception:
        for k in ("lat", "lng", "is_anonymous"):
            payload.pop(k, None)
        return db.table("incident_reports").insert(payload).execute().data[0]


@app.get("/incidents", tags=["Evidence"])
def list_incidents(uid: str = Depends(current_user)):
    rows = db.table("incident_reports").select("*").eq("user_id", uid) \
             .order("created_at", desc=True).limit(100).execute().data
    for r in rows:
        r["url"] = signed_url(r.get("media_url"))
    return rows


# --------------------------------------------------------------------------
# Nearby help (police/hospital/pharmacy/women's help/safe public places)
# --------------------------------------------------------------------------
EMERGENCY_NUMBERS = {"all_in_one": "112", "police": "100", "ambulance": "108",
                     "women_helpline": "1091", "fire": "101"}
# OSM amenity/tag mapping (kept for reference; matching below uses strict tags)
AMENITY = {
    "police": "police",
    "hospital": "hospital",
    "pharmacy": "pharmacy",
    "womens_help": "social_facility",
    "safe_place": "public_building",
}
GOOGLE_TYPE = {
    "police": "police",
    "hospital": "hospital",
    "pharmacy": "pharmacy",
    "womens_help": "point_of_interest",
    "safe_place": "point_of_interest",
}
NOMINATIM_QUERY = {
    "police": "police station",
    "hospital": "hospital",
    "pharmacy": "pharmacy",
    "womens_help": "women help center",
    "safe_place": "public library mall community center",
}
OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
OVERPASS_HEADERS = {"User-Agent": "SafetyApp-StudentProject/1.0"}
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_HEADERS = {"User-Agent": "SafetyApp-StudentProject/1.0 (student project)"}
_PLACE_CACHE: dict = {}
_PLACE_CACHE_TTL = 300  # seconds


@app.get("/emergency/numbers", tags=["Nearby"])
def emergency_numbers():
    """Helpline numbers - available offline of the places lookup."""
    return {"numbers": EMERGENCY_NUMBERS}


_WOMEN_NAME_RX = re.compile(
    r"(women'?s?|mahila|nari|naari|lady|ladies|sakhi|saheli|shakti|balika|"
    r"crisis cent|shelter|survivor|domestic violence|abuse help|rape crisis)",
    re.I,
)
_WOMEN_HELP_NAME_RX = re.compile(
    r"(women|mahila|nari|naari|shelter|survivor|crisis|rub|helpline|protection|support cent)",
    re.I,
)
_RETAIL_OR_NONHELP_NAME_RX = re.compile(
    r"(wear|clothing|garment|saree|sari|boutique|fashion|tailor|salon|parlou?r|beauty|"
    r"cosmetic|spa|gym|fitness|yoga|shop|store|mart|bazaar|mall|jewell|jewelry|"
    r"lingerie|underwear|textile|dress|lehenga|footwear|shoe|handloom emporium)",
    re.I,
)
_NONHELP_AMENITIES = {
    "restaurant", "cafe", "fast_food", "bar", "pub", "food_court", "clinic",
    "pharmacy", "bank", "atm", "cinema", "theatre", "nightclub", "casino",
}
_NONHELP_LEISURE = {"fitness_centre", "sports_centre", "dance", "swimming_pool", "stadium"}
# OSM sometimes maps traffic signs / barriers / restricted-entry notices with
# amenity=police. Those are not places a person can go to for help.
_NON_PLACE_NAME_RX = re.compile(
    r"(no.?entry|forbidden|restricted|foreigners|check ?post|checkpoint|"
    r"barrier|gate \d+|gate no|toll ?plaza|toll ?gate|speed limit|cctv|"
    r"one way|do not enter|traffic sign|road blocked|prohibited)",
    re.I,
)
_REAL_POLICE_NAME_RX = re.compile(
    r"(police station|police post|police headquarters|police hq|thana|chowki)", re.I
)
_POLICE_NAME_RX = re.compile(r"(police|thana|chowki|dcp|law enforcement)", re.I)
_POLICE_NON_HELP_RX = re.compile(
    r"(residence|quarters|housing|mess|canteen|club|prepaid|auto service|auto rickshaw|parking)", re.I
)
_DEFAULT_PLACE_NAMES = {
    "police": "Police station",
    "hospital": "Hospital",
    "pharmacy": "Pharmacy",
    "womens_help": "Women's help / protection centre",
    "safe_place": "Public safe place",
}


def _has_women_tag_or_name(name: str, tags: dict) -> bool:
    for_for = str(tags.get("social_facility:for") or tags.get("for") or "")
    if re.search(r"woman|women|female", for_for, re.I):
        return True
    if str(tags.get("female") or "").lower() in ("yes", "only") and "social_facility" in str(tags.get("amenity") or tags.get("social_facility") or ""):
        return True
    return bool(_WOMEN_NAME_RX.search(name or ""))


def _osm_item_matches(place_type: str, tags: dict) -> bool:
    """Strictly verifies an OSM element's tags for the requested category.

    Prevents false suggestions like 'Women's Wear' clothing shops appearing as
    women's help centres.
    """
    if not isinstance(tags, dict):
        return False
    amenity = tags.get("amenity") or ""
    shop = tags.get("shop") or ""
    name = tags.get("name") or tags.get("brand") or ""
    if _NON_PLACE_NAME_RX.search(name or "") and not (
        place_type == "police" and _REAL_POLICE_NAME_RX.search(name or "")
    ):
        return False

    if place_type == "police":
        if amenity != "police" or shop:
            return False
        # OSM has many non-station nodes tagged amenity=police (auto services,
        # residences, booths). Only show genuinely police-named help places.
        if name and (not _POLICE_NAME_RX.search(name) or _POLICE_NON_HELP_RX.search(name)):
            return False
        return True
    if place_type == "hospital":
        return amenity == "hospital" or tags.get("healthcare") == "hospital"
    if place_type == "pharmacy":
        return amenity == "pharmacy" or shop in ("chemist", "drugstore")
    if place_type == "safe_place":
        # Only places that are plausibly public/official and safer to enter.
        return amenity in ("library", "community_centre", "townhall", "civic_centre", "police") and shop == ""

    if place_type == "womens_help":
        # Never suggest shops, restaurants, salons, gyms, etc. as women's help.
        if shop or amenity in _NONHELP_AMENITIES or tags.get("leisure") in _NONHELP_LEISURE:
            return False
        if tags.get("healthcare") and amenity != "social_facility":
            return False
        if _RETAIL_OR_NONHELP_NAME_RX.search(name) and not re.search(r"(shelter|rescue|protection|help ?cent|helpline)", name, re.I):
            return False
        if not _has_women_tag_or_name(name, tags):
            return False
        social_ctx = (
            amenity in ("social_facility", "social_centre", "community_centre", "shelter")
            or bool(tags.get("social_facility"))
            or tags.get("office") in ("ngo", "charity", "association", "government")
            or bool(tags.get("social_facility:for"))
            or str(tags.get("charity") or "").lower() == "yes"
        )
        explicit_women_org = bool(re.search(
            r"(women|mahila|nari|naari).*(help|support|shelter|centre|center|cell|commission|ashram|home|rescue|protect|welfare|helpline|counsel|one stop|sakhi)|"
            r"(help|shelter|protect|support|helpline|counsel|one stop).*(women|mahila|nari)",
            name, re.I,
        ))
        return (social_ctx and explicit_women_org) or explicit_women_org
    return False


_GOOGLE_REJECT_TYPES_FOR_WOMEN = {
    "clothing_store", "shoe_store", "jewelry_store", "shopping_mall", "store",
    "supermarket", "department_store", "convenience_store", "beauty_salon",
    "hair_care", "spa", "gym", "health", "restaurant", "cafe", "bar",
    "meal_takeaway", "bakery", "movie_theater", "tourist_attraction",
}


def _google_place_matches(place_type: str, result_types, name: str) -> bool:
    types = set(result_types or [])
    name = name or ""
    if _NON_PLACE_NAME_RX.search(name) and not (
        place_type == "police" and _REAL_POLICE_NAME_RX.search(name)
    ):
        return False
    if place_type == "police":
        return "police" in types
    if place_type == "hospital":
        return "hospital" in types
    if place_type == "pharmacy":
        return "pharmacy" in types
    if place_type == "safe_place":
        # Only clearly public / official places. Avoid generic POIs that can be unsafe.
        allowed = {"library", "city_hall", "local_government_office", "transit_station", "train_station", "bus_station"}
        if bool(types & allowed):
            return True
        if bool(types & {"point_of_interest", "establishment"}) and bool(
            re.search(r"(community cent(er|re)|public library|town hall|civic cent(er|re)|police station|government office)", name, re.I)
        ):
            return not bool(types & _GOOGLE_REJECT_TYPES_FOR_WOMEN)
        return False
    if place_type == "womens_help":
        if types & _GOOGLE_REJECT_TYPES_FOR_WOMEN and "police" not in types and "local_government_office" not in types:
            return False
        if _RETAIL_OR_NONHELP_NAME_RX.search(name) and not re.search(r"(shelter|rescue|protection|helpline)", name, re.I):
            return False
        if not _has_women_tag_or_name(name, {}):
            return False
        # Require an actual help/support/protection context to avoid false matches like "Women's College/Store".
        return bool(re.search(
            r"(help|support|shelter|protection|cell|commission|helpline|counsel|crisis|one stop|sakhi|shakti|welfare|ngo|rescue)",
            name, re.I,
        )) or bool(types & {"local_government_office", "city_hall", "police"})
    return False


def _overpass_query(place_type: str, radius: int, lat: float, lng: float) -> str:
    around = f"(around:{radius},{lat},{lng})"
    parts = []
    if place_type == "police":
        sel = '["amenity"="police"]'
        parts = [f"node{sel}{around};", f"way{sel}{around};"]
    elif place_type == "hospital":
        parts = [
            f'node["amenity"="hospital"]{around};', f'way["amenity"="hospital"]{around};',
            f'node["healthcare"="hospital"]{around};', f'way["healthcare"="hospital"]{around};',
        ]
    elif place_type == "pharmacy":
        parts = [f'node["amenity"="pharmacy"]{around};', f'way["amenity"="pharmacy"]{around};']
    elif place_type == "safe_place":
        sel = '["amenity"~"library|community_centre|townhall|civic_centre|police"]'
        parts = [f"node{sel}{around};", f"way{sel}{around};"]
    else:  # womens_help: tag-filtered, never a bare name~"women" match
        wname = "women|mahila|nari|naari|shelter|sakhi|saheli|shakti"
        parts = [
            f'node["social_facility:for"~"woman|women|female",i]{around};',
            f'way["social_facility:for"~"woman|women|female",i]{around};',
            f'node["amenity"~"social_facility|social_centre"]["name"~"{wname}",i]{around};',
            f'way["amenity"~"social_facility|social_centre"]["name"~"{wname}",i]{around};',
            f'node["office"~"ngo|charity|association"]["name"~"{wname}",i]{around};',
            f'way["office"~"ngo|charity|association"]["name"~"{wname}",i]{around};',
            f'node["amenity"~"shelter"]["name"~"women|mahila|nari",i]{around};',
        ]
    return f"[out:json][timeout:20];({''.join(parts)});out center 30;"


def _overpass_places(place_type: str, lat: float, lng: float, radius: int):
    """Queries Overpass mirrors and returns only tag-verified places within radius."""
    q = _overpass_query(place_type, radius, lat, lng)
    last_err = "unknown"
    for url in OVERPASS_URLS:
        try:
            r = httpx.post(url, data={"data": q}, headers=OVERPASS_HEADERS, timeout=12)
            if r.status_code != 200:
                last_err = f"{url} -> HTTP {r.status_code}"
                continue
            places = []
            for el in r.json().get("elements", []):
                center = el.get("center") or {}
                plat = el.get("lat") if el.get("lat") is not None else center.get("lat")
                plng = el.get("lon") if el.get("lon") is not None else center.get("lon")
                if plat is None or plng is None:
                    continue
                tags = el.get("tags") or {}
                if not _osm_item_matches(place_type, tags):
                    continue
                plat, plng = float(plat), float(plng)
                dist = round(haversine_m(lat, lng, plat, plng))
                if dist > radius:
                    continue
                addr = tags.get("addr:full") or " ".join(
                    x for x in (tags.get("addr:housenumber"), tags.get("addr:street"), tags.get("addr:suburb")) if x
                ) or None
                name = (tags.get("name") or tags.get("operator") or _DEFAULT_PLACE_NAMES[place_type]).strip()
                places.append({
                    "name": name,
                    "lat": plat, "lng": plng,
                    "address": addr or _DEFAULT_PLACE_NAMES[place_type],
                    "phone": tags.get("phone") or tags.get("contact:phone") or None,
                    "distance_m": dist,
                    "category": place_type,
                    "source": "openstreetmap",
                    "maps_url": f"https://www.google.com/maps/search/?api=1&query={plat},{plng}",
                })
            return places, None
        except Exception as e:  # noqa: BLE001
            last_err = f"{url} -> {type(e).__name__}: {str(e)[:80]}"
    return None, last_err


def _nominatim_places(place_type: str, lat: float, lng: float, radius: int):
    """Fallback: OpenStreetMap Nominatim search (also key-free), strictly filtered."""
    label = NOMINATIM_QUERY.get(place_type, place_type.replace("_", " "))
    delta = radius / 111320.0  # degrees for the requested radius
    try:
        r = httpx.get(
            NOMINATIM_URL,
            params={
                "format": "jsonv2", "q": label, "limit": 25,
                "viewbox": f"{lng - delta},{lat + delta},{lng + delta},{lat - delta}",
                "bounded": 1, "extratags": 1, "addressdetails": 1,
            },
            headers=NOMINATIM_HEADERS, timeout=12,
        )
        if r.status_code != 200:
            return None, f"nominatim -> HTTP {r.status_code}"
        places = []
        for item in r.json():
            try:
                plat = float(item["lat"])
                plng = float(item["lon"])
            except (KeyError, TypeError, ValueError):
                continue
            dist = round(haversine_m(lat, lng, plat, plng))
            if dist > radius:
                continue
            cat = item.get("category") or ""
            typ = item.get("type") or ""
            extra = dict(item.get("extratags") or {})
            if cat and cat not in extra:
                extra[cat] = typ
            name = (item.get("name") or item.get("display_name", "").split(",")[0] or "").strip()
            tags = {**extra, "name": name}
            if not _osm_item_matches(place_type, tags):
                continue
            places.append({
                "name": name or _DEFAULT_PLACE_NAMES[place_type],
                "lat": plat, "lng": plng,
                "address": item.get("display_name") or _DEFAULT_PLACE_NAMES[place_type],
                "phone": extra.get("phone") or extra.get("contact:phone") or None,
                "distance_m": dist,
                "category": place_type,
                "source": "openstreetmap",
                "maps_url": f"https://www.google.com/maps/search/?api=1&query={plat},{plng}",
            })
        return places, None
    except Exception as e:  # noqa: BLE001
        return None, f"nominatim -> {type(e).__name__}: {str(e)[:80]}"


def _place_name_tokens(name: str) -> set[str]:
    stop = {"the", "of", "and", "near", "road", "street", "sector", "block", "no"}
    return {t for t in re.findall(r"[a-z0-9]+", (name or "").lower()) if len(t) > 2 and t not in stop}


def _merge_places(*lists) -> list:
    out = []
    seen = set()
    for lst in lists:
        for p in lst or []:
            key = (re.sub(r"\W+", "", (p.get("name") or "").lower())[:22],
                   round(float(p.get("lat") or 0), 4), round(float(p.get("lng") or 0), 4))
            if key in seen:
                continue
            plat, plng = float(p.get("lat") or 0), float(p.get("lng") or 0)
            toks = _place_name_tokens(p.get("name") or "")
            duplicate = False
            for existing in out:
                try:
                    elat, elng = float(existing.get("lat") or 0), float(existing.get("lng") or 0)
                except (TypeError, ValueError):
                    continue
                if haversine_m(plat, plng, elat, elng) > 40:
                    continue
                etoks = _place_name_tokens(existing.get("name") or "")
                if toks & etoks or (not toks and not etoks):
                    duplicate = True
                    break
            if duplicate:
                continue
            seen.add(key)
            out.append(p)
    out.sort(key=lambda x: x["distance_m"])
    return out


def _google_nearby(place_type: str, lat: float, lng: float, radius: int):
    gtype = GOOGLE_TYPE.get(place_type, "point_of_interest")
    params = {"location": f"{lat},{lng}", "radius": radius, "type": gtype, "key": GOOGLE_KEY}
    if place_type == "womens_help":
        params = {"location": f"{lat},{lng}", "radius": radius,
                  "keyword": "women help center shelter mahila", "key": GOOGLE_KEY}
    elif place_type == "safe_place":
        params = {"location": f"{lat},{lng}", "radius": radius,
                  "keyword": "public library community center police station", "key": GOOGLE_KEY}
    try:
        r = httpx.get("https://maps.googleapis.com/maps/api/place/nearbysearch/json",
                      params=params, timeout=12)
        body = r.json()
        status = body.get("status")
        if status not in ("OK", "ZERO_RESULTS"):
            return None, f"Google Places: {status} {str(body.get('error_message') or '')[:120]}"
        places = []
        for p in body.get("results", []):
            try:
                loc = p["geometry"]["location"]
                plat, plng = float(loc["lat"]), float(loc["lng"])
            except (KeyError, TypeError, ValueError):
                continue
            dist = round(haversine_m(lat, lng, plat, plng))
            if dist > radius:
                continue
            name = p.get("name") or _DEFAULT_PLACE_NAMES[place_type]
            if not _google_place_matches(place_type, p.get("types") or [], name):
                continue
            place_id = p.get("place_id")
            maps_url = (
                f"https://www.google.com/maps/place/?q=place_id:{place_id}"
                if place_id else f"https://www.google.com/maps/search/?api=1&query={plat},{plng}"
            )
            places.append({
                "name": name, "lat": plat, "lng": plng,
                "address": p.get("vicinity") or _DEFAULT_PLACE_NAMES[place_type],
                "phone": None, "distance_m": dist,
                "category": place_type, "source": "google",
                "maps_url": maps_url,
            })
        return places, None
    except Exception as e:  # noqa: BLE001
        return None, f"Google Places error: {type(e).__name__} {str(e)[:100]}"


@app.get("/nearby", tags=["Nearby"])
def nearby(place_type: str = Query("police", alias="type"),
           lat: float = Query(..., ge=-90, le=90),
           lng: float = Query(..., ge=-180, le=180),
           radius: int = Query(3000, ge=200, le=10000)):
    if abs(lat) < 0.01 and abs(lng) < 0.01:
        raise HTTPException(400, "Invalid GPS fix (0, 0). Enable location services and retry; we will never invent nearby places.")
    allowed = {"police", "hospital", "pharmacy", "womens_help", "safe_place"}
    if place_type not in allowed:
        aliases = {"women": "womens_help", "women_help": "womens_help", "womens": "womens_help",
                   "safe": "safe_place", "public": "safe_place"}
        place_type = aliases.get(place_type, "police")

    sources_used = []
    google_list = None
    google_err = None
    if GOOGLE_KEY:
        google_list, google_err = _google_nearby(place_type, lat, lng, radius)
        if google_list:
            sources_used.append("google")

    # Always cross-check / merge with verified OpenStreetMap data so we never
    # return unverified keyword-only results and still work if Google fails.
    # ~1 m granularity so two nearby but distinct exact GPS fixes never share
    # cached places or stale distances computed from another location.
    cache_key = (place_type, round(lat, 5), round(lng, 5), radius)
    cached = _PLACE_CACHE.get(cache_key)
    if cached and time.time() - cached[0] < _PLACE_CACHE_TTL:
        osm_places, osm_ok, osm_err = cached[1], True, None
    else:
        overpass_list, err1 = _overpass_places(place_type, lat, lng, radius)
        nom_list = None
        err2 = None
        # Nominatim adds named women's help / NGO listings that Overpass tags miss.
        if place_type in ("womens_help", "safe_place") or overpass_list is None or len(overpass_list) < 3:
            nom_list, err2 = _nominatim_places(place_type, lat, lng, radius)
        # None from _overpass_places / _nominatim_places means "service failed",
        # whereas [] means "responded with zero matching places". Never confuse
        # a total outage with "there is no help near you".
        osm_ok = overpass_list is not None or nom_list is not None
        osm_places = _merge_places(overpass_list, nom_list) if osm_ok else None
        osm_err = err1 or err2
        if osm_ok:
            _PLACE_CACHE[cache_key] = (time.time(), osm_places)
        if osm_places:
            sources_used.append("openstreetmap")

    places = _merge_places(google_list, osm_places or [])
    if google_list is None and not osm_ok:
        raise HTTPException(
            502,
            "Nearby-places services are temporarily unreachable (not a confirmed empty area). "
            "Call 112 (emergency) or 1091 (women helpline) now. "
            f"{(google_err or '')} {(osm_err or '')}".strip(),
        )
    checked_sources = []
    if google_list is not None:
        checked_sources.append("google")
    if osm_ok:
        checked_sources.append("openstreetmap")
    # Recompute every distance from the EXACT GPS coordinates of this request,
    # even when the OSM/Google response came from cache, then sort nearest first.
    final_places = places[:25]
    for p in final_places:
        try:
            p["distance_m"] = round(haversine_m(lat, lng, float(p["lat"]), float(p["lng"])))
        except (KeyError, TypeError, ValueError):
            pass
    final_places.sort(key=lambda p: p.get("distance_m", 999999))
    return {
        "type": place_type,
        "latitude": lat,
        "longitude": lng,
        "count": len(final_places),
        "places": final_places,
        "source": sources_used[0] if sources_used else (checked_sources[0] if checked_sources else ""),
        "sources": sources_used or checked_sources,
        "checked_sources": checked_sources,
        "radius": radius,
        "verified": True,
        "emergency_numbers": EMERGENCY_NUMBERS,
    }


_GEOCODE_CACHE: dict = {}
_GEOCODE_LAST_CALL = [0.0]


@app.get("/geocode", tags=["Nearby"])
def geocode_address(q: str = Query(..., min_length=2, max_length=180),
                    lat: Optional[float] = Query(None, ge=-90, le=90),
                    lng: Optional[float] = Query(None, ge=-180, le=180)):
    """Turns a place name / address into coordinates using OpenStreetMap Nominatim.

    Respects Nominatim's 1 req/sec policy via an in-memory throttle + cache.
    """
    query = q.strip()
    # Allow "lat, lng" typed directly too.
    m = re.match(r"^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$", query)
    if m:
        la, ln = float(m.group(1)), float(m.group(2))
        if -90 <= la <= 90 and -180 <= ln <= 180:
            return {"results": [{"name": query, "display_name": f"Coordinates ({la}, {ln})", "lat": la, "lng": ln}]}

    ck = (query.lower(), round(lat, 2) if lat is not None else None, round(lng, 2) if lng is not None else None)
    cached = _GEOCODE_CACHE.get(ck)
    if cached and time.time() - cached[0] < 300:
        return {"results": cached[1]}

    wait = 1.1 - (time.time() - _GEOCODE_LAST_CALL[0])
    if wait > 0:
        time.sleep(min(wait, 1.1))
    params = {"format": "jsonv2", "q": query, "limit": 5, "addressdetails": 1}
    if lat is not None and lng is not None:
        delta = 0.6
        params["viewbox"] = f"{lng - delta},{lat + delta},{lng + delta},{lat - delta}"
        params["bounded"] = 0
    try:
        r = httpx.get(NOMINATIM_URL, params=params, headers=NOMINATIM_HEADERS, timeout=10)
        _GEOCODE_LAST_CALL[0] = time.time()
        if r.status_code != 200:
            raise HTTPException(502, "Place search is busy right now. Try again in a moment.")
        results = []
        for item in r.json():
            try:
                la, ln = float(item["lat"]), float(item["lon"])
            except (KeyError, TypeError, ValueError):
                continue
            name = (item.get("name") or (item.get("display_name") or "").split(",")[0] or query).strip()
            results.append({
                "name": name,
                "display_name": item.get("display_name") or name,
                "lat": la,
                "lng": ln,
            })
        _GEOCODE_CACHE[ck] = (time.time(), results)
        return {"results": results}
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Place search failed ({type(e).__name__}). You can still enter latitude/longitude.")


# --------------------------------------------------------------------------
# AI risk prediction
# --------------------------------------------------------------------------
MODEL = None
_MODEL_TRIED = False
_MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "risk_model.pkl")


def _get_model():
    """Loads risk_model.pkl lazily on first use.

    Importing joblib/sklearn at module load adds several seconds to start-up
    before uvicorn accepts any connection, which makes early requests (e.g.
    sign-in right after the server starts) time out on the client. Loading on
    first /risk/predict keeps start-up - and therefore login - fast.
    """
    global MODEL, _MODEL_TRIED
    if _MODEL_TRIED:
        return MODEL
    _MODEL_TRIED = True
    try:
        import joblib
        if os.path.exists(_MODEL_PATH):
            MODEL = joblib.load(_MODEL_PATH)
            print("Risk model loaded")
        else:
            print("risk_model.pkl not found - using rule-based fallback (run train_model.py)")
    except Exception as e:  # noqa: BLE001
        print("Could not load model:", e)
    return MODEL


def _model_available() -> bool:
    """True if a model is loaded or a model file exists (without loading it)."""
    return MODEL is not None or os.path.exists(_MODEL_PATH)

RISK_LABELS = ["Low", "Medium", "High"]


def risk_level(hour: int, day: int, lat: float, lng: float,
               crowd: int = 1, light: int = 1) -> int:
    model = _get_model()
    if model is not None:
        return int(model.predict([[hour, day, lat, lng, crowd, light]])[0])
    score = 0
    if hour >= 22 or hour < 5:
        score += 2
    elif hour >= 19 or hour < 6:
        score += 1
    if crowd == 0:
        score += 1
    if light == 0:
        score += 1
    return 0 if score <= 1 else (1 if score <= 2 else 2)


class RiskIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    hour: Optional[int] = Field(None, ge=0, le=23)     # default = current hour
    day: Optional[int] = Field(None, ge=0, le=6)       # 0=Mon
    crowd: int = Field(1, ge=0, le=2)                  # 0 empty, 1 normal, 2 crowded
    light: int = Field(1, ge=0, le=1)                  # 0 dark, 1 lit


@app.post("/risk/predict", tags=["AI"])
def predict_risk(d: RiskIn):
    now = datetime.now(LOCAL_TZ)
    hour = d.hour if d.hour is not None else now.hour
    day = d.day if d.day is not None else now.weekday()
    r = risk_level(hour, day, d.lat, d.lng, d.crowd, d.light)
    return {"risk": RISK_LABELS[r], "level": r, "hour": hour, "day": day,
            "model": "random_forest" if _get_model() is not None else "rule_based"}


class CheckinIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    risk_level: int = Field(ge=0, le=2)
    hour: Optional[int] = Field(None, ge=0, le=23)
    day: Optional[int] = Field(None, ge=0, le=6)
    crowd: Optional[int] = Field(None, ge=0, le=2)
    light: Optional[int] = Field(None, ge=0, le=1)
    note: str = ""


CHECKINS_HINT = (
    "The safety journal is not enabled on this server yet. "
    "Run `python tools/setup_db.py` (or paste schema.sql into the Supabase SQL editor)."
)


@app.post("/checkins", tags=["AI"])
def create_checkin(d: CheckinIn, uid: str = Depends(current_user)):
    """Stores a safety-journal entry for the user's own history."""
    try:
        row = db.table("safety_checkins").insert({
            "user_id": uid, "lat": d.lat, "lng": d.lng,
            "risk_level": d.risk_level, "hour": d.hour, "day": d.day,
            "crowd": d.crowd, "light": d.light, "note": d.note[:280],
        }).execute().data[0]
    except Exception as e:  # noqa: BLE001
        print("checkins insert failed:", e)
        raise HTTPException(503, CHECKINS_HINT)
    return row


@app.get("/checkins", tags=["AI"])
def list_checkins(uid: str = Depends(current_user)):
    try:
        rows = db.table("safety_checkins").select("*").eq("user_id", uid) \
                 .order("created_at", desc=True).limit(60).execute().data
    except Exception as e:  # noqa: BLE001
        print("checkins select failed:", e)
        raise HTTPException(503, CHECKINS_HINT)
    for r in rows:
        r["risk"] = RISK_LABELS[min(2, int(r.get("risk_level") or 0))]
    return rows


# --------------------------------------------------------------------------
# Safe route (Google Directions + risk score)
# --------------------------------------------------------------------------
def _decimate_points(pts: list, limit: int = 120) -> list[dict]:
    if not pts:
        return []
    step = max(1, math.ceil(len(pts) / limit))
    sub = list(pts[::step])
    if sub[-1] != pts[-1]:
        sub.append(pts[-1])
    return [{"latitude": round(float(la), 6), "longitude": round(float(ln), 6)} for la, ln in sub]


def _format_distance(meters: float) -> str:
    if meters >= 1000:
        return f"{meters / 1000:.1f} km"
    return f"{max(10, int(round(meters)))} m"


def _format_duration(seconds: float) -> str:
    mins = max(1, int(round(seconds / 60.0)))
    if mins >= 60:
        return f"{mins // 60} hr {mins % 60} min"
    return f"{mins} min"


def _route_item(enc: str, summary: str, dist_m: float, dur_s: float, provider: str,
                now: datetime, estimated: bool = False, note: str = "",
                origin: tuple[float, float] | None = None,
                dest: tuple[float, float] | None = None,
                mode: str = "walking") -> Optional[dict]:
    try:
        pts = polyline.decode(enc, 5)
    except Exception:  # noqa: BLE001
        pts = []
    if not pts:
        return None
    step = max(1, len(pts) // 12)
    sample = pts[::step][:14] or pts[:1]
    try:
        lv = [risk_level(now.hour, now.weekday(), la, ln) for la, ln in sample]
    except Exception:  # noqa: BLE001
        lv = [0 for _ in sample]
    avg = sum(lv) / max(1, len(lv))
    travel_mode = {"walking": "walking", "driving": "driving", "bicycling": "bicycling", "transit": "transit"}.get(mode, "walking")
    maps_url = None
    if origin and dest:
        maps_url = (
            "https://www.google.com/maps/dir/?api=1"
            f"&origin={origin[0]},{origin[1]}"
            f"&destination={dest[0]},{dest[1]}"
            f"&travelmode={travel_mode}"
        )
    return {
        "summary": summary or ("Direct estimate" if estimated else "Route"),
        "distance": _format_distance(dist_m),
        "distance_m": round(dist_m),
        "duration": _format_duration(dur_s),
        "duration_s": int(round(dur_s)),
        "risk_score": round(avg, 2),
        "risk_label": RISK_LABELS[min(2, int(round(avg)))],
        "polyline": enc,
        "points": _decimate_points(pts),
        "provider": provider,
        "estimated": bool(estimated),
        "note": note,
        "maps_url": maps_url,
    }


@app.get("/route/safe", tags=["AI"])
def safe_route(origin_lat: float, origin_lng: float, dest_lat: float, dest_lng: float,
               mode: Literal["walking", "driving", "bicycling", "transit"] = "walking"):
    if (abs(origin_lat) < 0.01 and abs(origin_lng) < 0.01) or (abs(dest_lat) < 0.01 and abs(dest_lng) < 0.01):
        raise HTTPException(400, "Invalid GPS fix (0, 0). Enable location services and retry; we will never invent a route.")
    now = datetime.now(LOCAL_TZ)
    out = []

    # 1) Google Directions (if configured and returning OK)
    if GOOGLE_KEY:
        try:
            r = httpx.get("https://maps.googleapis.com/maps/api/directions/json", params={
                "origin": f"{origin_lat},{origin_lng}", "destination": f"{dest_lat},{dest_lng}",
                "alternatives": "true", "mode": mode, "key": GOOGLE_KEY},
                timeout=httpx.Timeout(8.0, connect=4.0)).json()
            if r.get("status") == "OK":
                for rt in r.get("routes", []):
                    enc = (rt.get("overview_polyline") or {}).get("points", "")
                    legs = rt.get("legs") or [{}]
                    leg = legs[0]
                    dist_m = float((leg.get("distance") or {}).get("value") or 0)
                    dur_s = float((leg.get("duration") or {}).get("value") or 0)
                    item = _route_item(enc, rt.get("summary", "Google route"), dist_m, dur_s,
                                       "google", now, origin=(origin_lat, origin_lng),
                                       dest=(dest_lat, dest_lng), mode=mode)
                    if item:
                        out.append(item)
        except Exception as e:  # noqa: BLE001
            print("Google directions error (falling back to OSRM):", e)

    # 2) Free OSRM fallback (no API key required)
    provider_used = "google" if out else ""
    if not out:
        profile = {"walking": "foot", "driving": "driving", "bicycling": "bike", "transit": "foot"}.get(mode, "foot")
        tried = []
        for prof in (profile, "driving"):
            if prof in tried:
                continue
            tried.append(prof)
            try:
                url = f"https://router.project-osrm.org/route/v1/{prof}/{origin_lng},{origin_lat};{dest_lng},{dest_lat}"
                r = httpx.get(url, params={"alternatives": "true", "overview": "full", "geometries": "polyline", "steps": "false"},
                              headers={"User-Agent": OVERPASS_HEADERS["User-Agent"]},
                              timeout=httpx.Timeout(8.0, connect=3.5))
                if r.status_code != 200:
                    continue
                data = r.json()
                if data.get("code") != "Ok":
                    continue
                note = ""
                if prof != profile:
                    note = f"{mode.capitalize()} path approximated along roads."
                for idx, rt in enumerate(data.get("routes", [])[:4]):
                    enc = rt.get("geometry") or ""
                    summary = f"{mode.capitalize()} route {idx + 1}"
                    if note:
                        summary = note
                    item = _route_item(enc, summary, float(rt.get("distance") or 0),
                                       float(rt.get("duration") or 0), "osrm", now,
                                       note=note or "OpenStreetMap road routing (OSRM)",
                                       origin=(origin_lat, origin_lng), dest=(dest_lat, dest_lng), mode=mode)
                    if item:
                        out.append(item)
                if out:
                    provider_used = "osrm"
                    break
            except (httpx.ConnectError, httpx.TimeoutException) as e:
                # Host unreachable or blackholing TCP connects — trying another
                # profile on the same host just doubles the wait past app timeout.
                print("OSRM unreachable (using direct estimate):", e)
                break
            except Exception as e:  # noqa: BLE001
                print("OSRM directions error:", e)

    # 3) Honest last-resort direct estimate so navigation still shows a line
    if not out:
        dist_m = haversine_m(origin_lat, origin_lng, dest_lat, dest_lng)
        speed_mps = {"walking": 1.3, "driving": 9.0, "bicycling": 4.5, "transit": 5.0}.get(mode, 1.3)
        pts = [
            (origin_lat + (dest_lat - origin_lat) * t / 40.0, origin_lng + (dest_lng - origin_lng) * t / 40.0)
            for t in range(41)
        ]
        enc = polyline.encode(pts, 5)
        item = _route_item(enc, "Straight-line estimate (routing service unreachable)",
                           dist_m * 1.25, (dist_m * 1.25) / speed_mps, "direct", now,
                           estimated=True,
                           note="Estimated straight line — open in Google Maps for turn-by-turn directions.",
                           origin=(origin_lat, origin_lng), dest=(dest_lat, dest_lng), mode=mode)
        if item:
            out.append(item)
        provider_used = "direct"

    out.sort(key=lambda x: (x["risk_score"], x["duration_s"]))
    for i, o in enumerate(out):
        o["safest"] = (i == 0)
    return {"routes": out, "provider": provider_used,
            "origin": {"latitude": origin_lat, "longitude": origin_lng},
            "destination": {"latitude": dest_lat, "longitude": dest_lng}}


# --------------------------------------------------------------------------
# Public live-tracking page (for family, no app / login needed)
# --------------------------------------------------------------------------
@app.get("/track/{token}/data", tags=["Tracking"])
def track_data(token: str):
    rows = db.table("sos_alerts").select("id,user_id,lat,lng,status,started_at,ended_at") \
             .eq("track_token", token).limit(1).execute().data
    if not rows:
        raise HTTPException(404, "Invalid tracking link")
    a = rows[0]
    trail = db.table("location_history").select("lat,lng,ts").eq("alert_id", a["id"]) \
              .order("ts", desc=True).limit(100).execute().data
    u = db.table("users").select("name").eq("id", a["user_id"]).limit(1).execute().data
    return {"name": u[0]["name"] if u else "User", "lat": a["lat"], "lng": a["lng"],
            "status": a["status"], "started_at": a["started_at"],
            "ended_at": a["ended_at"], "trail": list(reversed(trail))}


TRACK_HTML = """<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Live Emergency Tracking | Suraksha</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  :root{
    --danger:#e5484d; --danger-dark:#b72a2f; --success:#12a594;
    --ink:#101322; --muted:#626a7e; --surface:#ffffff; --bg:#f4f5fa; --border:#e5e8f0;
  }
  *{box-sizing:border-box}
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
       background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased}
  header{background:linear-gradient(135deg,#4f46e5,#312e81);color:#fff;padding:18px 18px 22px;
         border-radius:0 0 22px 22px;box-shadow:0 8px 24px rgba(49,46,129,.18)}
  .row{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .title{font-size:19px;font-weight:800;letter-spacing:-.3px}
  .sub{font-size:13px;opacity:.85;margin-top:3px}
  .badge{display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,.18);
         padding:6px 11px;border-radius:999px;font-size:11px;font-weight:800;letter-spacing:.8px}
  .dot{width:8px;height:8px;border-radius:50%;background:#fff;animation:blink 1.4s infinite}
  @keyframes blink{0%,100%{opacity:1}50%{opacity:.25}}
  .status{margin:14px 18px 0;background:var(--surface);border:1px solid var(--border);
          border-radius:16px;padding:16px;display:flex;align-items:center;gap:12px;
          box-shadow:0 6px 18px rgba(16,19,34,.07)}
  .status .icon{width:44px;height:44px;border-radius:14px;display:flex;align-items:center;
                justify-content:center;font-size:20px;background:#fdecec;color:var(--danger-dark)}
  .status.safe .icon{background:#e3f7f4;color:#0b7f72}
  .status h2{margin:0;font-size:15px;font-weight:700}
  .status p{margin:3px 0 0;font-size:12.5px;color:var(--muted)}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 18px 0}
  .metric{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:12px}
  .metric .v{font-size:15px;font-weight:800}
  .metric .l{font-size:11px;color:var(--muted);margin-top:2px}
  #map{height:44vh;min-height:260px;margin:12px 18px 0;border-radius:16px;overflow:hidden;
       border:1px solid var(--border);box-shadow:0 6px 18px rgba(16,19,34,.07)}
  .actions{display:flex;gap:10px;margin:14px 18px 24px}
  .btn{flex:1;text-align:center;text-decoration:none;padding:13px;border-radius:14px;font-size:14px;
       font-weight:700;background:var(--danger);color:#fff;box-shadow:0 6px 16px rgba(229,72,77,.3)}
  .btn.alt{background:var(--surface);color:var(--ink);border:1px solid var(--border);box-shadow:none}
  .foot{margin:0 18px 26px;font-size:11.5px;color:var(--muted);text-align:center;line-height:1.5}
  @media(max-width:420px){.grid{grid-template-columns:repeat(3,1fr)}}
</style></head>
<body>
<header>
  <div class="row">
    <div>
      <div class="title" id="name">Live tracking</div>
      <div class="sub" id="since">Connecting...</div>
    </div>
    <span class="badge"><span class="dot"></span><span id="live">LIVE</span></span>
  </div>
</header>

<div class="status" id="card">
  <div class="icon" id="icon">&#9889;</div>
  <div>
    <h2 id="title">Connecting to the alert...</h2>
    <p id="detail">This page updates automatically every few seconds.</p>
  </div>
</div>

<div class="grid">
  <div class="metric"><div class="v" id="updated">-</div><div class="l">Last update</div></div>
  <div class="metric"><div class="v" id="points">0</div><div class="l">Positions sent</div></div>
  <div class="metric"><div class="v" id="elapsed">0s</div><div class="l">Alert running</div></div>
</div>

<div id="map"></div>

<div class="actions">
  <a class="btn" id="gm" target="_blank" rel="noopener">Open in Maps</a>
  <a class="btn alt" id="call" href="tel:112">Call 112</a>
</div>

<p class="foot">Suraksha shares the location only while an SOS alert is active.
This link stops working when the alert is closed.</p>

<script>
const TOKEN="__TOKEN__";
const map=L.map('map',{zoomControl:false,attributionControl:true}).setView([20,78],5);
L.control.zoom({position:'bottomright'}).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);

let marker=null, halo=null, line=L.polyline([],{color:'#e5484d',weight:4,opacity:.85}).addTo(map);
let first=true, timer=null, started=null;

function ago(iso){
  if(!iso) return '-';
  const s=Math.max(0,Math.floor((Date.now()-new Date(iso).getTime())/1000));
  if(s<60) return s+'s ago';
  if(s<3600) return Math.floor(s/60)+'m ago';
  return Math.floor(s/3600)+'h ago';
}
function dur(iso){
  if(!started) return '-';
  const s=Math.max(0,Math.floor((Date.now()-new Date(started).getTime())/1000));
  if(s<60) return s+'s';
  const m=Math.floor(s/60);
  return m<60 ? m+'m '+String(s%60).padStart(2,'0')+'s' : Math.floor(m/60)+'h '+(m%60)+'m';
}

async function tick(){
  try{
    const r=await fetch('/track/'+TOKEN+'/data');
    if(!r.ok){
      document.getElementById('title').textContent='Invalid tracking link';
      document.getElementById('detail').textContent='Ask the person who shared it for a new link.';
      clearInterval(timer); return;
    }
    const d=await r.json();
    const ll=[d.lat,d.lng];
    started=d.started_at;

    if(!marker){
      marker=L.marker(ll,{icon:L.divIcon({className:'',html:'<div style="width:18px;height:18px;border-radius:50%;background:#e5484d;border:3px solid #fff;box-shadow:0 0 0 6px rgba(229,72,77,.25)"></div>'})}).addTo(map);
    }else{ marker.setLatLng(ll); }

    line.setLatLngs((d.trail||[]).map(p=>[p.lat,p.lng]));
    if(first){ map.setView(ll,16); first=false; }
    else if(d.status==='active'){ map.panTo(ll,{animate:true}); }

    document.getElementById('gm').href='https://www.google.com/maps/search/?api=1&query='+d.lat+','+d.lng;
    document.getElementById('name').textContent=d.name;
    document.getElementById('since').textContent='Alert started '+new Date(d.started_at).toLocaleString();
    document.getElementById('updated').textContent=ago(new Date().toISOString());
    document.getElementById('points').textContent=(d.trail||[]).length;
    document.getElementById('elapsed').textContent=dur(d.started_at);

    const card=document.getElementById('card');
    if(d.status==='active'){
      card.className='status';
      document.getElementById('icon').innerHTML='&#9889;';
      document.getElementById('title').textContent=d.name+' needs help';
      document.getElementById('detail').textContent='Live location is being shared with you right now.';
      document.getElementById('live').textContent='LIVE';
    }else{
      card.className='status safe';
      document.getElementById('icon').innerHTML='&#10003;';
      document.getElementById('title').textContent=d.name+' is safe';
      document.getElementById('detail').textContent='The alert was closed. No further updates will arrive.';
      document.getElementById('live').textContent='CLOSED';
      clearInterval(timer);
    }
  }catch(e){
    document.getElementById('detail').textContent='Reconnecting...';
  }
}
tick();
timer=setInterval(tick,5000);
</script></body></html>"""


AUTH_PAGE_CSS = """
  :root{--primary:#5b4bff;--primary-dark:#3f2fd1;--ink:#101322;--muted:#626a7e;--bg:#f4f5fa;--border:#e5e8f0;--ok:#0b7f72;--err:#c62828}
  *{box-sizing:border-box}
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink);padding:20px 14px 40px;-webkit-font-smoothing:antialiased}
  .wrap{max-width:460px;margin:0 auto}
  .hero{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;border-radius:22px;padding:24px 22px;margin-bottom:16px;box-shadow:0 10px 26px rgba(79,70,229,.22)}
  .hero h1{margin:0;font-size:23px;letter-spacing:-.4px}
  .hero p{margin:6px 0 0;font-size:13.5px;opacity:.9}
  .card{background:#fff;border:1px solid var(--border);border-radius:18px;padding:20px;margin-bottom:14px;box-shadow:0 6px 20px rgba(16,19,34,.05)}
  h2{margin:0 0 10px;font-size:16px}
  label{display:block;font-size:13px;font-weight:600;margin:12px 0 6px;color:#2c3245}
  input{width:100%;padding:13px 14px;border:1.5px solid var(--border);border-radius:12px;font-size:16px;background:#fafbff;color:var(--ink)}
  input:focus{outline:none;border-color:var(--primary);background:#fff}
  button,.btn{width:100%;border:none;cursor:pointer;margin-top:14px;padding:14px;border-radius:13px;font-size:15px;font-weight:700;background:var(--primary);color:#fff;text-decoration:none;text-align:center;display:inline-block}
  button:disabled{opacity:.6}
  .btn.alt{background:#eef0ff;color:var(--primary-dark)}
  .msg{margin-top:14px;padding:12px 14px;border-radius:12px;font-size:13.5px;line-height:1.45;display:none;white-space:pre-wrap}
  .msg.info{display:block;background:#eef2ff;color:#2d2a7a}
  .msg.ok{display:block;background:#e3f7f4;color:var(--ok)}
  .msg.err{display:block;background:#fdecec;color:var(--err)}
  .code{font-size:26px;font-weight:800;letter-spacing:4px;text-align:center;background:#fff8e1;color:#8a5300;border:1.5px dashed #f0b429;padding:12px;border-radius:12px;margin-top:12px;display:none}
  .muted{font-size:12.5px;color:var(--muted);line-height:1.5;margin-top:10px}
  .links{display:flex;gap:10px;margin-top:8px}
  .links a{flex:1;text-align:center;font-size:13px;color:var(--primary);text-decoration:none;padding:10px;font-weight:600}
"""


RESET_PASSWORD_HTML = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reset Password | Suraksha</title><style>__CSS__</style></head><body>
<div class="wrap">
  <div class="hero"><h1>Reset your password</h1><p>Suraksha account recovery</p></div>

  <div class="card">
    <h2>1. Get a 6-digit reset code</h2>
    <label for="ident">Registered phone number or email</label>
    <input id="ident" type="text" placeholder="9876543210 or you@example.com" autocomplete="username">
    <button id="sendBtn" type="button">Send reset code</button>
    <div id="reqMsg" class="msg"></div>
    <div id="devCodeBox" class="code"></div>
    <div id="devNote" class="muted" style="display:none">Development mode: SMS/email gateway is not configured on this server, so your code is shown above.</div>
  </div>

  <div class="card">
    <h2>2. Enter code &amp; new password</h2>
    <label for="token">6-digit code (or reset link token)</label>
    <input id="token" type="text" placeholder="123456" autocomplete="one-time-code" autocapitalize="off">
    <label for="pw">New password (min 8 characters)</label>
    <input id="pw" type="password" placeholder="New password" autocomplete="new-password">
    <label for="pw2">Confirm new password</label>
    <input id="pw2" type="password" placeholder="Confirm new password" autocomplete="new-password">
    <button id="resetBtn" type="button">Update password</button>
    <div id="resMsg" class="msg"></div>
  </div>

  <div class="card links">
    <a href="/login">Sign in on web</a>
    <a href="suraksha://reset-password" id="openApp">Open in mobile app</a>
  </div>
</div>
<script>
const $ = id => document.getElementById(id);
function show(id, text, kind){ const el = $(id); el.className = 'msg ' + kind; el.textContent = text; }
const qs = new URLSearchParams(location.search);
if (qs.get('token')) $('token').value = qs.get('token');
if (qs.get('phone')) $('ident').value = qs.get('phone');
if (qs.get('email')) $('ident').value = qs.get('email');
$('openApp').href = 'suraksha://reset-password' + (qs.get('token') ? '?token=' + encodeURIComponent(qs.get('token')) : '');

$('sendBtn').onclick = async () => {
  const val = $('ident').value.trim();
  if (!val) { show('reqMsg', 'Enter your registered phone number or email first.', 'err'); return; }
  $('sendBtn').disabled = true;
  try {
    const body = val.includes('@') ? { email: val } : { phone: val };
    const r = await fetch('/auth/forgot-password', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.detail || 'Could not request reset code');
    const detail = d.delivery ? ('\n\nDelivery info: ' + d.delivery) : '';
    show('reqMsg', (d.message || 'If the account exists, a reset code was issued.') + detail, d.sms_sent || d.email_sent ? 'ok' : 'info');
    if (d.dev_code) {
      $('devCodeBox').style.display = 'block';
      $('devCodeBox').textContent = d.dev_code;
      $('devNote').style.display = 'block';
      $('token').value = d.dev_code;
    } else {
      $('devCodeBox').style.display = 'none';
      $('devNote').style.display = 'none';
    }
  } catch (e) { show('reqMsg', e.message || String(e), 'err'); }
  $('sendBtn').disabled = false;
};

$('resetBtn').onclick = async () => {
  const tok = $('token').value.trim();
  const p1 = $('pw').value, p2 = $('pw2').value;
  if (!tok) { show('resMsg', 'Enter the 6-digit code or reset link token.', 'err'); return; }
  if (p1.length < 8) { show('resMsg', 'New password must be at least 8 characters.', 'err'); return; }
  if (p1 !== p2) { show('resMsg', 'Passwords do not match.', 'err'); return; }
  $('resetBtn').disabled = true;
  try {
    const ident = $('ident').value.trim();
    const payload = { token: tok, new_password: p1 };
    if (ident.includes('@')) payload.email = ident; else if (ident) payload.phone = ident;
    const r = await fetch('/auth/reset-password', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.detail || 'Reset failed');
    show('resMsg', (d.message || 'Password updated!') + '\nGo to Sign in below to use your new password.', 'ok');
  } catch (e) { show('resMsg', e.message || String(e), 'err'); }
  $('resetBtn').disabled = false;
};
</script></body></html>"""


VERIFY_EMAIL_HTML = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Verify Email | Suraksha</title><style>__CSS__</style></head><body>
<div class="wrap">
  <div class="hero"><h1>Email verification</h1><p>Confirming your Suraksha email address</p></div>
  <div class="card">
    <h2 id="title">Verifying your email...</h2>
    <p class="muted" id="detail">Please wait a moment.</p>
    <button id="retryBtn" type="button" style="display:none">Verify now</button>
    <div class="links"><a href="/login">Go to sign in</a></div>
  </div>
</div>
<script>
const token = new URLSearchParams(location.search).get('token') || '';
async function run(){
  const btn = document.getElementById('retryBtn');
  if(!token){ document.getElementById('title').textContent = 'Missing verification token'; document.getElementById('detail').textContent = 'Open the full link sent to your email.'; return; }
  btn.style.display = 'none';
  try{
    const r = await fetch('/auth/verify-email', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({token})});
    const d = await r.json();
    if(!r.ok) throw new Error(d.detail || 'Verification failed');
    document.getElementById('title').textContent = 'Email verified ✓';
    document.getElementById('detail').textContent = 'Your email is verified. You can now sign in to Suraksha.';
  }catch(e){
    document.getElementById('title').textContent = 'Verification link invalid or expired';
    document.getElementById('detail').textContent = e.message || String(e);
    btn.style.display = 'block';
  }
}
document.getElementById('retryBtn').onclick = run;
run();
</script></body></html>"""


WEB_LOGIN_HTML = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in | Suraksha</title><style>__CSS__</style></head><body>
<div class="wrap">
  <div class="hero"><h1>Sign in to Suraksha</h1><p>Web account access &amp; password check</p></div>
  <div class="card">
    <h2>Your account</h2>
    <label for="ident">Phone number or email</label>
    <input id="ident" type="text" placeholder="9876543210 or you@example.com" autocomplete="username">
    <label for="pw">Password</label>
    <input id="pw" type="password" placeholder="Password" autocomplete="current-password">
    <button id="loginBtn" type="button">Sign in</button>
    <div id="msg" class="msg"></div>
    <div id="profile" class="muted" style="display:none"></div>
  </div>
  <div class="card links">
    <a href="/reset-password">Forgot password?</a>
    <a href="suraksha://login">Open mobile app</a>
  </div>
  <p class="muted" id="srv"></p>
</div>
<script>
const $ = id => document.getElementById(id);
$('srv').textContent = 'Connected to API: ' + location.origin;
fetch('/health').then(r => r.json()).then(h => {
  const dbMode = h.database === 'supabase' ? 'Supabase (shared across devices)' : 'LOCAL JSON on this server only (accounts are NOT shared with other servers/databases)';
  $('srv').textContent = 'Connected to API: ' + location.origin + '  |  Database: ' + dbMode;
}).catch(() => {});
function show(t, kind){ const m = $('msg'); m.className = 'msg ' + kind; m.textContent = t; }
$('loginBtn').onclick = async () => {
  const val = $('ident').value.trim(), pw = $('pw').value;
  if(!val || !pw){ show('Enter your phone/email and password.', 'err'); return; }
  $('loginBtn').disabled = true;
  try{
    const body = val.includes('@') ? { email: val, password: pw } : { phone: val, password: pw };
    const r = await fetch('/auth/login', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    const d = await r.json();
    if(!r.ok) throw new Error(d.detail || 'Sign in failed');
    localStorage.setItem('suraksha_token', d.token);
    show('Signed in successfully as ' + (d.user && d.user.name ? d.user.name : 'user') + '.', 'ok');
    const p = $('profile'); p.style.display = 'block';
    p.textContent = 'Name: ' + (d.user?.name || '-') + ' | Phone: ' + (d.user?.phone || '-') + ' | Email: ' + (d.user?.email || '-');
  }catch(e){ show(e.message || String(e), 'err'); }
  $('loginBtn').disabled = false;
};
$('pw').addEventListener('keydown', e => { if(e.key === 'Enter') $('loginBtn').click(); });
</script></body></html>"""


@app.get("/reset-password", response_class=HTMLResponse, tags=["Auth"])
def reset_password_page():
    return HTMLResponse(RESET_PASSWORD_HTML.replace("__CSS__", AUTH_PAGE_CSS),
                        headers={"Cache-Control": "no-store"})


@app.get("/verify-email", response_class=HTMLResponse, tags=["Auth"])
def verify_email_page():
    return HTMLResponse(VERIFY_EMAIL_HTML.replace("__CSS__", AUTH_PAGE_CSS),
                        headers={"Cache-Control": "no-store"})


@app.get("/login", response_class=HTMLResponse, tags=["Auth"])
def login_page():
    return HTMLResponse(WEB_LOGIN_HTML.replace("__CSS__", AUTH_PAGE_CSS),
                        headers={"Cache-Control": "no-store"})


@app.get("/track/{token}", response_class=HTMLResponse, tags=["Tracking"])
def track_page(token: str):
    safe = "".join(ch for ch in token if ch.isalnum() or ch in "-_")
    return TRACK_HTML.replace("__TOKEN__", safe)


# --------------------------------------------------------------------------
# Admin (protected)
# --------------------------------------------------------------------------
@app.get("/admin/analytics", tags=["Admin"])
def admin_analytics(_: str = Depends(admin_user)):
    def _count(table, **filters):
        try:
            q = db.table(table).select("id", count="exact")
            for k, v in filters.items():
                q = q.eq(k, v)
            res = q.limit(1).execute()
            return getattr(res, "count", None) if getattr(res, "count", None) is not None else len(res.data or [])
        except Exception:
            try:
                return len(db.table(table).select("id").execute().data or [])
            except Exception:
                return 0
    return {
        "users": _count("users"),
        "contacts": _count("emergency_contacts"),
        "alerts_total": _count("sos_alerts"),
        "alerts_active": _count("sos_alerts", status="active"),
        "incidents": _count("incident_reports"),
        "checkins": _count("safety_checkins"),
    }


@app.get("/admin/users", tags=["Admin"])
def admin_users(_: str = Depends(admin_user), limit: int = Query(100, ge=1, le=500)):
    try:
        rows = db.table("users").select("id,name,phone,email,role,created_at,email_verified,blood_group") \
                 .order("created_at", desc=True).limit(limit).execute().data
    except Exception:
        rows = db.table("users").select("id,name,phone,email,created_at") \
                 .order("created_at", desc=True).limit(limit).execute().data
    return rows


class AdminUserPatch(BaseModel):
    role: Optional[Literal["user", "admin"]] = None


@app.patch("/admin/users/{user_id}", tags=["Admin"])
def admin_update_user(user_id: str, d: AdminUserPatch, _: str = Depends(admin_user)):
    if not valid_uuid(user_id):
        raise HTTPException(404, "User not found")
    patch = {}
    if d.role is not None:
        patch["role"] = d.role
    if not patch:
        raise HTTPException(400, "Nothing to update")
    db.table("users").update(patch).eq("id", user_id).execute()
    return {"ok": True}


@app.get("/admin/incidents", tags=["Admin"])
def admin_incidents(_: str = Depends(admin_user), status: Optional[str] = None,
                    limit: int = Query(100, ge=1, le=500)):
    q = db.table("incident_reports").select("*").order("created_at", desc=True).limit(limit)
    if status:
        q = q.eq("status", status)
    try:
        rows = q.execute().data
    except Exception:
        rows = db.table("incident_reports").select("*").order("created_at", desc=True).limit(limit).execute().data
    for r in rows:
        r["url"] = signed_url(r.get("media_url"))
    return rows


class IncidentStatusIn(BaseModel):
    status: Literal["open", "reviewed", "closed"]


@app.patch("/admin/incidents/{incident_id}", tags=["Admin"])
def admin_update_incident(incident_id: str, d: IncidentStatusIn, _: str = Depends(admin_user)):
    if not valid_uuid(incident_id):
        raise HTTPException(404, "Incident not found")
    try:
        db.table("incident_reports").update({"status": d.status}).eq("id", incident_id).execute()
    except Exception:
        pass
    return {"ok": True}


# --------------------------------------------------------------------------
if LOCAL_MODE:
    from fastapi.responses import FileResponse

    @app.get("/local-storage/{path:path}", include_in_schema=False)
    def local_storage_file(path: str):
        target = local_file(path)
        if not target:
            raise HTTPException(404, "File not found")
        return FileResponse(target)


# Best-effort background warmup for custom wake-word STT (does not block startup).
try:
    if (os.getenv("VOICE_STT_WARMUP") or "1").strip().lower() not in ("0", "false", "no", "off"):
        threading.Thread(target=warm_voice_stt, daemon=True, name="voice-stt-warmup").start()
except Exception:
    pass


@app.post("/voice/transcribe", tags=["Voice"])
async def voice_transcribe(
    request: Request,
    uid: str = Depends(current_user),
):
    """
    Transcribe a short spoken audio clip and report whether it matches the user's
    custom wake phrase. Used by the Expo Go / no-native-STT fallback so custom
    voice activation works on real phones.

    Accepts either JSON {audio_base64, phrase, language?} or multipart form with
    `audio` file field (and optional `phrase`, `language` fields).
    """
    rate_limit(f"voice-stt:{uid}", limit=60, seconds=60)

    raw = b""
    filename = "audio.wav"
    phrase_value = ""
    lang_value = None
    ctype = (request.headers.get("content-type") or "").lower()

    if ctype.startswith("application/json") or "application/json" in ctype:
        try:
            payload = await request.json()
        except Exception:
            raise HTTPException(400, "Invalid JSON body")
        if not isinstance(payload, dict):
            raise HTTPException(400, "Expected JSON object")
        phrase_value = str(payload.get("phrase") or "").strip()[:120]
        lang_raw = str(payload.get("language") or "").strip()[:16]
        lang_value = lang_raw or None
        b64 = str(payload.get("audio_base64") or "").strip()
        if len(b64) > 2_000_000:
            raise HTTPException(413, "Audio clip is too large (max ~8 seconds)")
        if "," in b64 and b64.lower().startswith("data:"):
            b64 = b64.split(",", 1)[1]
        b64 += "=" * ((4 - len(b64) % 4) % 4)
        try:
            raw = base64.b64decode(b64, validate=False)
        except Exception:
            raise HTTPException(400, "Invalid audio_base64 payload")
    elif "multipart/form-data" in ctype:
        form = await request.form()
        phrase_value = str(form.get("phrase") or "").strip()[:120]
        lang_raw = str(form.get("language") or "").strip()[:16]
        lang_value = lang_raw or None
        upload = form.get("audio")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(400, "Provide an 'audio' file field in multipart form")
        raw = await upload.read()
        filename = getattr(upload, "filename", None) or filename
    else:
        raise HTTPException(400, "Provide application/json with audio_base64 or multipart/form-data with audio")

    if not raw:
        raise HTTPException(400, "Audio payload was empty")
    if len(raw) > 900_000:
        raise HTTPException(413, "Audio clip is too large (max ~8 seconds)")

    try:
        result = transcribe_audio_bytes(raw, phrase=phrase_value, filename=filename, language=lang_value)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except RuntimeError as e:
        # model unavailable/misconfigured
        raise HTTPException(503, f"Voice recognition unavailable: {e}")
    except Exception as e:
        raise HTTPException(503, f"Voice recognition failed: {e}")

    return {
        "ok": True,
        **result,
        "phrase": phrase_value,
    }


@app.get("/health", tags=["Health"])
@app.get("/", tags=["Health"])
def health():
    render_env = bool(os.getenv("RENDER_EXTERNAL_URL"))
    resp = {
        "status": "ok", "service": "safety-app-api",
        "database": "local" if LOCAL_MODE else "supabase",
        "sms": sms_configured(), "sms_provider": next((k for k, v in sms_providers_status().items() if v), None),
        "sms_providers": sms_providers_status(),
        "push": fcm_init(), "expo_push": True,
        "risk_model": _model_available(), "google_maps": bool(GOOGLE_KEY),
        "google_client_id": bool(allowed_google_client_ids()),
        "email_smtp": bool(SMTP_HOST and SMTP_FROM),
        "voice_stt": stt_status(),
        "app_url": public_base_url(),
    }
    if LOCAL_MODE and render_env:
        resp["database_warning"] = (
            "Server is using the ephemeral local JSON database on Render; accounts reset on redeploy "
            "and are separate from your PC's .local_db.json. Connect Supabase or set LOCAL_DB_PATH "
            "to a mounted persistent disk."
        )
    return resp
