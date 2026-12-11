"""
Women / Personal Safety App - FastAPI backend
Run:  uvicorn main:app --host 0.0.0.0 --port 8000
Docs: http://localhost:8000/docs
"""
import hashlib
import json
import math
import os
import secrets
import smtplib
import time
import uuid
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
from fastapi.responses import HTMLResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from supabase import create_client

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


# ---- SMS (Twilio, optional) ----------------------------------------------
def send_sms(to: str, body: str) -> bool:
    if not (TWILIO_SID and TWILIO_TOKEN and TWILIO_FROM):
        print(f"[SMS skipped - Twilio not configured] to={to} body={body}")
        return False
    try:
        r = httpx.post(
            f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_SID}/Messages.json",
            auth=(TWILIO_SID, TWILIO_TOKEN),
            data={"To": to, "From": TWILIO_FROM, "Body": body},
            timeout=15,
        )
        ok = r.status_code in (200, 201)
        if not ok:
            print("Twilio error:", r.status_code, r.text[:200])
        return ok
    except Exception as e:  # noqa: BLE001
        print("SMS exception:", e)
        return False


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
        firebase_admin.initialize_app(cred)
        _fcm_ready = True
    except Exception as e:  # noqa: BLE001
        print("FCM init failed:", e)
        _fcm_ready = False
    return _fcm_ready


def send_push(token: str, title: str, body: str, data: dict) -> None:
    """Send a push notification to one device.

    The app stores the token with a provider prefix so one column is enough:
      * "fcm:<token>"  -> native FCM token, delivered with firebase-admin
      * "expo:<token>" -> Expo push token, delivered with the Expo push service
      * "<token>"      -> assumed to be a raw FCM token (older installs)
    """
    if not token:
        return
    provider, _, raw = token.partition(":")
    if provider not in ("fcm", "expo"):
        provider, raw = "fcm", token
    raw = raw.strip()
    if not raw:
        return

    if provider == "expo":
        _send_expo_push(raw, title, body, data)
        return

    if not fcm_init():
        return
    try:
        from firebase_admin import messaging
        messaging.send(messaging.Message(
            token=raw,
            notification=messaging.Notification(title=title, body=body),
            data={k: str(v) for k, v in data.items()},
            android=messaging.AndroidConfig(priority="high"),
        ))
    except Exception as e:  # noqa: BLE001
        print("FCM send error:", e)


def _send_expo_push(expo_token: str, title: str, body: str, data: dict) -> None:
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
        r = httpx.post("https://exp.host/--/api/v2/push/send", json=payload, timeout=15)
        if r.status_code >= 300:
            print("Expo push error:", r.status_code, r.text[:200])
    except Exception as e:  # noqa: BLE001
        print("Expo push exception:", e)


def notify_contacts(user_name: str, contacts: list, link: str,
                    lat: float, lng: float, alert_id: str) -> None:
    """Runs in background after /sos/start has already responded."""
    maps = f"https://maps.google.com/?q={lat},{lng}"
    msg = (f"EMERGENCY! {user_name} needs help. "
           f"Live location: {link}  Map: {maps}")
    phones = []
    for c in contacts:
        send_sms(c["phone"], msg)
        phones.append(c["phone"])
    # contacts who also use the app get a push notification
    if phones:
        try:
            users = db.table("users").select("fcm_token").in_("phone", phones).execute().data
            for u in users:
                if u.get("fcm_token"):
                    send_push(u["fcm_token"], "EMERGENCY ALERT",
                              f"{user_name} needs help!",
                              {"type": "sos", "track_link": link,
                               "lat": lat, "lng": lng, "alert_id": alert_id})
        except Exception as e:  # noqa: BLE001
            print("push lookup error:", e)


def notify_safe(user_name: str, contacts: list, alert_id: Optional[str] = None) -> None:
    for c in contacts:
        send_sms(c["phone"], f"{user_name} has marked themselves SAFE. Alert closed.")
    # Push "safe" status to contacts who also use the app
    phones = [c["phone"] for c in contacts if c.get("phone")]
    if phones:
        try:
            users = db.table("users").select("fcm_token").in_("phone", phones).execute().data
            for u in users:
                if u.get("fcm_token"):
                    send_push(u["fcm_token"], "Safety update",
                              f"{user_name} marked themselves safe.",
                              {"type": "sos_resolved", "alert_id": alert_id or ""})
        except Exception as e:  # noqa: BLE001
            print("safe push lookup error:", e)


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


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    phone: str = Field(min_length=10, max_length=16)
    email: Optional[str] = None
    password: str = Field(min_length=8, max_length=72)


class LoginIn(BaseModel):
    phone: str
    password: str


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
        link = f"{APP_URL}/verify-email?token={raw_v}"
        bg.add_task(send_account_email, d.email, "Verify your Suraksha email",
                    f"Welcome to Suraksha.\n\nVerify your email: {link}\n\nIf you did not create this account, ignore this message.")
    return {"token": make_token(u["id"]),
            "user": _safe_user(u) if "id" in u else {"id": u["id"], "name": u["name"], "phone": u["phone"]},
            "verification_sent": bool(d.email)}


@app.post("/auth/login", tags=["Auth"])
def login(d: LoginIn, request: Request):
    rate_limit(f"login:{request.client.host if request.client else 'unknown'}", 15, 300)
    rows = db.table("users").select("*").eq("phone", norm_phone(d.phone)).limit(1).execute().data
    if not rows or not verify_password(d.password, rows[0]["password_hash"]):
        raise HTTPException(401, "Wrong phone or password")
    u = rows[0]
    return {"token": make_token(u["id"]),
            "user": {"id": u["id"], "name": u["name"], "phone": u["phone"]}}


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
    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=8, max_length=72)


@app.post("/auth/change-password", tags=["Auth"])
def change_password(d: ChangePasswordIn, uid: str = Depends(current_user)):
    rows = db.table("users").select("password_hash").eq("id", uid).limit(1).execute().data
    if not rows:
        raise HTTPException(404, "User not found")
    if not verify_password(d.current_password, rows[0]["password_hash"]):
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


@app.post("/auth/forgot-password", tags=["Auth"])
def forgot_password(d: ForgotPasswordIn, request: Request, bg: BackgroundTasks):
    rate_limit(f"forgot:{request.client.host if request.client else 'unknown'}", 8, 300)
    if not d.phone and not d.email:
        raise HTTPException(400, "Provide your phone number or email")
    q = db.table("users").select("id,name,email,phone")
    if d.phone:
        q = q.eq("phone", norm_phone(d.phone))
    else:
        q = q.eq("email", (d.email or "").strip())
    rows = q.limit(1).execute().data
    # Always return ok to avoid account enumeration
    if not rows:
        return {"ok": True, "message": "If an account exists, reset instructions have been sent."}
    u = rows[0]
    raw, hashed, exp = _make_token(1)
    try:
        db.table("users").update({"reset_token": hashed, "reset_expires": exp}).eq("id", u["id"]).execute()
    except Exception as e:
        print("reset token store failed (run schema migration?):", e)
    link = f"{APP_URL}/reset-password?token={raw}"
    msg = (f"Hi {u.get('name','')},\n\nReset your Suraksha password: {link}\n\n"
           f"This link expires in 1 hour. If you did not request this, ignore it.")
    if u.get("email"):
        bg.add_task(send_account_email, u["email"], "Reset your Suraksha password", msg)
    # SMS fallback is useful when email is unavailable
    if u.get("phone"):
        bg.add_task(send_sms, u["phone"], f"Suraksha password reset link (1h): {link}")
    print(f"[password-reset] user={u['id']} link={link}")
    return {"ok": True, "message": "If an account exists, reset instructions have been sent."}


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=10)
    new_password: str = Field(min_length=8, max_length=72)


@app.post("/auth/reset-password", tags=["Auth"])
def reset_password(d: ResetPasswordIn):
    hashed = _hash_token(d.token)
    try:
        rows = db.table("users").select("id,reset_expires").eq("reset_token", hashed).limit(1).execute().data
    except Exception:
        raise HTTPException(503, "Password reset is not configured on this server yet. Run schema.sql.")
    if not rows:
        raise HTTPException(400, "Invalid or expired reset link")
    u = rows[0]
    exp = u.get("reset_expires")
    if exp:
        try:
            if datetime.fromisoformat(str(exp).replace("Z", "+00:00")) < datetime.now(timezone.utc):
                raise HTTPException(400, "Reset link has expired")
        except HTTPException:
            raise
        except Exception:
            pass
    db.table("users").update({
        "password_hash": hash_password(d.new_password),
        "reset_token": None, "reset_expires": None,
    }).eq("id", u["id"]).execute()
    return {"ok": True, "message": "Password updated. Please sign in."}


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
def resend_verification(bg: BackgroundTasks, uid: str = Depends(current_user)):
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
    link = f"{APP_URL}/verify-email?token={raw}"
    bg.add_task(send_account_email, u["email"], "Verify your Suraksha email",
                f"Hi {u.get('name','')},\n\nVerify your email: {link}")
    return {"ok": True, "message": "Verification email sent."}


class OTPRequestIn(BaseModel):
    phone: str = Field(min_length=10, max_length=16)


@app.post("/auth/otp/request", tags=["Auth"])
def otp_request(d: OTPRequestIn, request: Request, bg: BackgroundTasks):
    rate_limit(f"otp:{request.client.host if request.client else 'unknown'}", 8, 300)
    phone = norm_phone(d.phone)
    if not phone:
        raise HTTPException(400, "Enter a valid phone number")
    code = str(secrets.randbelow(900000) + 100000)
    hashed = _hash_token(code)
    expires = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
    rows = db.table("users").select("id").eq("phone", phone).limit(1).execute().data
    try:
        if rows:
            db.table("users").update({"otp_hash": hashed, "otp_expires": expires, "otp_attempts": 0}).eq("id", rows[0]["id"]).execute()
        else:
            # Pre-create a minimal user record for OTP login/signup (password is random/unused until set)
            placeholder_pw = hash_password(secrets.token_urlsafe(24))
            db.table("users").insert({
                "name": "Suraksha User", "phone": phone, "password_hash": placeholder_pw,
                "otp_hash": hashed, "otp_expires": expires, "otp_attempts": 0, "phone_verified": False,
            }).execute()
    except Exception as e:
        print("otp store failed (run schema migration?):", e)
        raise HTTPException(503, "Phone OTP is not configured on this server yet. Run schema.sql.")
    bg.add_task(send_sms, phone, f"Your Suraksha verification code is {code}. It expires in 10 minutes.")
    print(f"[OTP] phone={phone} code={code}")  # dev fallback when SMS not configured
    return {"ok": True, "message": "If the number is valid, an OTP has been sent."}


class OTPVerifyIn(BaseModel):
    phone: str = Field(min_length=10, max_length=16)
    code: str = Field(min_length=4, max_length=8)
    name: Optional[str] = Field(None, max_length=80)


@app.post("/auth/otp/verify", tags=["Auth"])
def otp_verify(d: OTPVerifyIn):
    phone = norm_phone(d.phone)
    rows = db.table("users").select("*").eq("phone", phone).limit(1).execute().data
    if not rows:
        raise HTTPException(400, "Invalid code or phone number")
    u = rows[0]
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
    id_token: str = Field(min_length=20)
    name: Optional[str] = None


@app.post("/auth/google", tags=["Auth"])
def google_auth(d: GoogleAuthIn):
    """Verifies a Google ID token (tokeninfo) and signs in/up the user."""
    try:
        r = httpx.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": d.id_token}, timeout=12)
        if r.status_code != 200:
            raise HTTPException(401, "Invalid Google sign-in token")
        info = r.json()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(502, "Could not verify Google sign-in")
    aud = info.get("aud") or ""
    expected = os.getenv("GOOGLE_CLIENT_ID", "")
    if expected and aud != expected:
        raise HTTPException(401, "Google token is not valid for this app")
    email = (info.get("email") or "").strip().lower() or None
    google_id = info.get("sub")
    name = (d.name or info.get("name") or (email.split("@")[0] if email else "Google User")).strip()[:80]
    if not google_id and not email:
        raise HTTPException(400, "Google account information is incomplete")
    # Find existing by google_id or email
    u = None
    if google_id:
        try:
            rows = db.table("users").select("*").eq("google_id", google_id).limit(1).execute().data
            if rows: u = rows[0]
        except Exception:
            pass
    if not u and email:
        rows = db.table("users").select("*").eq("email", email).limit(1).execute().data
        if rows: u = rows[0]
    if not u:
        # Create account; phone is required in schema - use placeholder unique value
        placeholder_phone = f"+g{str(google_id or uuid.uuid4().hex)[:14]}"
        pw_hash = hash_password(secrets.token_urlsafe(24))
        payload = {"name": name, "phone": placeholder_phone, "email": email, "password_hash": pw_hash, "email_verified": bool(info.get("email_verified"))}
        if google_id:
            payload["google_id"] = google_id
        try:
            u = db.table("users").insert(payload).execute().data[0]
        except Exception:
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
            except Exception:
                pass
    rows = db.table("users").select(_USER_FIELDS).eq("id", u["id"]).limit(1).execute().data
    if not rows:
        rows = db.table("users").select("id,name,phone,email").eq("id", u["id"]).limit(1).execute().data
    return {"token": make_token(u["id"]), "user": _safe_user(rows[0]) if rows else {"id": u["id"], "name": name, "email": email}}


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
def start_sos(d: SOSStart, bg: BackgroundTasks, uid: str = Depends(current_user)):
    user = db.table("users").select("name").eq("id", uid).limit(1).execute().data[0]
    contacts = db.table("emergency_contacts").select("name,phone").eq("user_id", uid) \
                 .execute().data

    # If an alert is already active (e.g. double trigger), reuse it
    active = db.table("sos_alerts").select("*").eq("user_id", uid).eq("status", "active") \
               .order("started_at", desc=True).limit(1).execute().data
    if active:
        a = active[0]
        started = datetime.fromisoformat(a["started_at"].replace("Z", "+00:00"))
        if datetime.now(timezone.utc) - started < timedelta(hours=2):
            return {"alert_id": a["id"], "track_token": a["track_token"],
                    "track_link": f"{BASE_URL}/track/{a['track_token']}",
                    "contacts": contacts, "already_active": True}
        db.table("sos_alerts").update({"status": "resolved", "ended_at": now_iso()}) \
          .eq("id", a["id"]).execute()  # close stale alert

    token = secrets.token_urlsafe(12)
    alert = db.table("sos_alerts").insert({
        "user_id": uid, "lat": d.lat, "lng": d.lng,
        "trigger_type": d.trigger_type, "track_token": token
    }).execute().data[0]
    db.table("location_history").insert(
        {"alert_id": alert["id"], "lat": d.lat, "lng": d.lng}).execute()

    link = f"{BASE_URL}/track/{token}"
    bg.add_task(notify_contacts, user["name"], contacts, link, d.lat, d.lng, alert["id"])
    return {"alert_id": alert["id"], "track_token": token, "track_link": link,
            "contacts": contacts, "already_active": False}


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
def resolve_sos(alert_id: str, bg: BackgroundTasks, uid: str = Depends(current_user)):
    a = get_own_alert(alert_id, uid)
    if a["status"] == "resolved":
        return {"ok": True}
    db.table("sos_alerts").update({"status": "resolved", "ended_at": now_iso()}) \
      .eq("id", alert_id).execute()
    user = db.table("users").select("name").eq("id", uid).limit(1).execute().data[0]
    contacts = db.table("emergency_contacts").select("name,phone").eq("user_id", uid) \
                 .execute().data
    bg.add_task(notify_safe, user["name"], contacts, alert_id)
    return {"ok": True}


@app.get("/sos/active", tags=["SOS"])
def active_alert(uid: str = Depends(current_user)):
    rows = db.table("sos_alerts").select(
        "id,trigger_type,status,track_token,lat,lng,started_at,ended_at"
    ).eq("user_id", uid).eq("status", "active") \
             .order("started_at", desc=True).limit(1).execute().data
    if not rows:
        return {"active": None}
    a = rows[0]
    a["track_link"] = f"{BASE_URL}/track/{a['track_token']}"
    # The app restores the alert after a restart and shows who was notified.
    a["contacts"] = db.table("emergency_contacts").select("name,phone,relation") \
                       .eq("user_id", uid).execute().data
    return {"active": a}


@app.get("/sos/history", tags=["SOS"])
def sos_history(uid: str = Depends(current_user)):
    return db.table("sos_alerts").select("*").eq("user_id", uid) \
             .order("started_at", desc=True).limit(50).execute().data


@app.get("/sos/{alert_id}", tags=["SOS"])
def sos_detail(alert_id: str, uid: str = Depends(current_user)):
    """Alert plus the location trail - used by the in-app timeline and map."""
    a = get_own_alert(alert_id, uid)
    trail = db.table("location_history").select("lat,lng,ts").eq("alert_id", alert_id) \
              .order("ts", desc=True).limit(200).execute().data
    contacts = db.table("emergency_contacts").select("name,phone,relation") \
                 .eq("user_id", uid).execute().data
    a["track_link"] = f"{BASE_URL}/track/{a['track_token']}"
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
# OSM amenity/tag mapping (primary)
AMENITY = {
    "police": "police",
    "hospital": "hospital",
    "pharmacy": "pharmacy",
    "womens_help": "social_facility",  # best-effort; Nominatim fallback helps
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


def _overpass_places(place_type: str, lat: float, lng: float, radius: int):
    """Queries the OpenStreetMap Overpass mirrors (free, no key)."""
    am = AMENITY.get(place_type, place_type)
    # Special handling for women's help centers and safe public places (best-effort OSM tags)
    if place_type == "womens_help":
        q = (f'[out:json][timeout:20];('
             f'node["social_facility:for"~"woman|women"](around:{radius},{lat},{lng});'
             f'way["social_facility:for"~"woman|women"](around:{radius},{lat},{lng});'
             f'node["name"~"[Ww]omen"](around:{radius},{lat},{lng});'
             f'way["name"~"[Ww]omen"](around:{radius},{lat},{lng}););out center 25;')
    elif place_type == "safe_place":
        q = (f'[out:json][timeout:20];('
             f'node["amenity"~"library|community_centre|townhall|police"](around:{radius},{lat},{lng});'
             f'way["amenity"~"library|community_centre|townhall|police"](around:{radius},{lat},{lng});'
             f'node["shop"="mall"](around:{radius},{lat},{lng});'
             f'way["shop"="mall"](around:{radius},{lat},{lng}););out center 25;')
    else:
        q = (f'[out:json][timeout:20];('
             f'node["amenity"="{am}"](around:{radius},{lat},{lng});'
             f'way["amenity"="{am}"](around:{radius},{lat},{lng}););out center 20;')
    last_err = "unknown"
    for url in OVERPASS_URLS:
        try:
            r = httpx.post(url, data={"data": q}, headers=OVERPASS_HEADERS, timeout=12)
            if r.status_code != 200:
                last_err = f"{url} -> HTTP {r.status_code}"
                continue
            places = []
            for el in r.json().get("elements", []):
                plat = el.get("lat") or el.get("center", {}).get("lat")
                plng = el.get("lon") or el.get("center", {}).get("lon")
                if plat is None:
                    continue
                tags = el.get("tags", {})
                default_name = {
                    "police": "Police Station", "hospital": "Hospital",
                    "pharmacy": "Pharmacy", "womens_help": "Women's Help Center",
                    "safe_place": "Safe Public Place",
                }.get(place_type, place_type.title())
                places.append({
                    "name": tags.get("name", default_name),
                    "lat": plat, "lng": plng,
                    "address": tags.get("addr:full") or tags.get("addr:street"),
                    "phone": tags.get("phone") or tags.get("contact:phone"),
                    "distance_m": round(haversine_m(lat, lng, plat, plng)),
                })
            return places, None
        except Exception as e:  # noqa: BLE001
            last_err = f"{url} -> {type(e).__name__}: {str(e)[:80]}"
    return None, last_err


def _nominatim_places(place_type: str, lat: float, lng: float, radius: int):
    """Fallback: OpenStreetMap Nominatim search (also key-free)."""
    label = NOMINATIM_QUERY.get(place_type, place_type.replace("_", " "))
    delta = radius / 111320.0  # degrees for the requested radius
    try:
        r = httpx.get(
            NOMINATIM_URL,
            params={
                "format": "jsonv2", "q": label, "limit": 20,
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
            extra = item.get("extratags") or {}
            addr = item.get("address") or {}
            places.append({
                "name": item.get("name") or item.get("display_name", "").split(",")[0] or label.title(),
                "lat": plat, "lng": plng,
                "address": item.get("display_name"),
                "phone": extra.get("phone") or extra.get("contact:phone"),
                "distance_m": round(haversine_m(lat, lng, plat, plng)),
            })
        return places, None
    except Exception as e:  # noqa: BLE001
        return None, f"nominatim -> {type(e).__name__}: {str(e)[:80]}"


@app.get("/nearby", tags=["Nearby"])
def nearby(place_type: str = Query("police", alias="type"),
           lat: float = Query(..., ge=-90, le=90),
           lng: float = Query(..., ge=-180, le=180),
           radius: int = Query(3000, ge=200, le=10000)):
    # Normalize/validate type (backward compatible)
    allowed = {"police", "hospital", "pharmacy", "womens_help", "safe_place"}
    if place_type not in allowed:
        # allow common aliases
        aliases = {"women": "womens_help", "women_help": "womens_help", "womens": "womens_help",
                   "safe": "safe_place", "public": "safe_place"}
        place_type = aliases.get(place_type, "police")
    places = []
    if GOOGLE_KEY:
        gtype = GOOGLE_TYPE.get(place_type, "point_of_interest")
        params = {"location": f"{lat},{lng}", "radius": radius, "type": gtype, "key": GOOGLE_KEY}
        if place_type == "womens_help":
            params = {"location": f"{lat},{lng}", "radius": radius,
                      "keyword": "women help center shelter", "key": GOOGLE_KEY}
            params.pop("type", None)
        elif place_type == "safe_place":
            params = {"location": f"{lat},{lng}", "radius": radius,
                      "keyword": "public library shopping mall community center safe place", "key": GOOGLE_KEY}
            params.pop("type", None)
        r = httpx.get("https://maps.googleapis.com/maps/api/place/nearbysearch/json",
                      params=params, timeout=15)
        for p in r.json().get("results", []):
            loc = p["geometry"]["location"]
            places.append({"name": p.get("name"), "lat": loc["lat"], "lng": loc["lng"],
                           "address": p.get("vicinity"), "phone": None,
                           "distance_m": round(haversine_m(lat, lng, loc["lat"], loc["lng"]))})
    else:
        # Free, key-less lookup with a short cache so we never hammer the mirrors.
        cache_key = (place_type, round(lat, 3), round(lng, 3), radius)
        cached = _PLACE_CACHE.get(cache_key)
        if cached and time.time() - cached[0] < _PLACE_CACHE_TTL:
            places = cached[1]
        else:
            found, err = _overpass_places(place_type, lat, lng, radius)
            if found is None or (place_type in ("womens_help", "safe_place") and not found):
                found2, err2 = _nominatim_places(place_type, lat, lng, radius)
                if found2 is not None and (not found or len(found2) > len(found)):
                    found, err = found2, err2
                elif found is None:
                    found, err = found2, err2
            if found is None:
                raise HTTPException(
                    502,
                    "The nearby-places service is temporarily unreachable. "
                    "Try again in a minute or call a helpline. "
                    f"({err})"
                )
            places = found
            _PLACE_CACHE[cache_key] = (time.time(), places)

    places.sort(key=lambda x: x["distance_m"])
    return {"type": place_type, "count": len(places), "places": places[:20],
            "emergency_numbers": EMERGENCY_NUMBERS}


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
@app.get("/route/safe", tags=["AI"])
def safe_route(origin_lat: float, origin_lng: float, dest_lat: float, dest_lng: float,
               mode: Literal["walking", "driving", "bicycling", "transit"] = "walking"):
    if not GOOGLE_KEY:
        raise HTTPException(503, "GOOGLE_MAPS_KEY not configured")
    r = httpx.get("https://maps.googleapis.com/maps/api/directions/json", params={
        "origin": f"{origin_lat},{origin_lng}", "destination": f"{dest_lat},{dest_lng}",
        "alternatives": "true", "mode": mode, "key": GOOGLE_KEY}, timeout=20).json()
    if r.get("status") != "OK":
        raise HTTPException(502, f"Directions API: {r.get('status')}")
    now = datetime.now(LOCAL_TZ)
    out = []
    for rt in r["routes"]:
        enc = rt["overview_polyline"]["points"]
        pts = polyline.decode(enc)
        step = max(1, len(pts) // 8)
        sample = pts[::step][:10]
        lv = [risk_level(now.hour, now.weekday(), la, ln) for la, ln in sample]
        avg = sum(lv) / len(lv)
        leg = rt["legs"][0]
        out.append({
            "summary": rt.get("summary", ""),
            "distance": leg["distance"]["text"],
            "duration": leg["duration"]["text"],
            "duration_s": leg["duration"]["value"],
            "risk_score": round(avg, 2),
            "risk_label": RISK_LABELS[min(2, round(avg))],
            "polyline": enc,
        })
    out.sort(key=lambda x: (x["risk_score"], x["duration_s"]))
    for i, o in enumerate(out):
        o["safest"] = (i == 0)
    return {"routes": out}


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


@app.get("/health", tags=["Health"])
@app.get("/", tags=["Health"])
def health():
    return {"status": "ok", "service": "safety-app-api",
            "database": "local" if LOCAL_MODE else "supabase",
            "sms": bool(TWILIO_SID), "push": fcm_init(),
            "risk_model": _model_available(), "google_maps": bool(GOOGLE_KEY)}
