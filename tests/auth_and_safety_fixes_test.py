"""
Regression tests for the 11 reported Suraksha issues.

Hermetic by construction:
- Disables `load_dotenv` BEFORE importing `main` so `.env` never overrides the
  test environment.
- Forces LOCAL_MODE (`LOCAL_DB=1`) with a throwaway `LOCAL_DB_PATH` /
  `LOCAL_STORAGE_PATH` in a temp folder — never touches `.local_db.json` or
  Supabase.
- Clears SMS / SMTP / Google keys and mocks external HTTP where needed, so tests
  never send real SMS/emails or make paid API calls.

Run:  venv\\Scripts\\python.exe tests\\auth_and_safety_fixes_test.py
"""
import base64
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

_TMP = tempfile.mkdtemp(prefix="suraksha_test_db_")

import dotenv  # noqa: E402

dotenv.load_dotenv = lambda *args, **kwargs: False  # noqa: E731

for k in (
    "TWILIO_SID", "TWILIO_TOKEN", "TWILIO_FROM", "FAST2SMS_API_KEY", "MSG91_API_KEY",
    "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "GOOGLE_MAPS_KEY",
    "GOOGLE_CLIENT_ID", "GOOGLE_WEB_CLIENT_ID", "GOOGLE_ANDROID_CLIENT_ID",
    "GOOGLE_IOS_CLIENT_ID", "EXPO_PUBLIC_GOOGLE_CLIENT_ID", "ALLOWED_GOOGLE_RETURN_URLS",
    "RENDER_EXTERNAL_URL", "APP_URL", "DATABASE_URL", "GROQ_API_KEY", "OPENAI_API_KEY",
):
    os.environ.pop(k, None)

# Never download/load a Whisper model in hermetic tests.
os.environ["VOICE_STT_WARMUP"] = "0"

os.environ["APP_ENV"] = "development"
os.environ["JWT_SECRET"] = "test-only-secret-key-0123456789abcdef-very-long"
os.environ["LOCAL_DB"] = "1"
os.environ["LOCAL_DB_PATH"] = os.path.join(_TMP, "test_db.json")
os.environ["LOCAL_STORAGE_PATH"] = os.path.join(_TMP, "storage")
os.environ["SUPABASE_URL"] = ""
os.environ["SUPABASE_KEY"] = ""
os.environ["BASE_URL"] = "http://testserver"

import httpx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402

main.APP_ENV = "development"
main.GOOGLE_KEY = ""

client = TestClient(main.app)
PASS_COUNT = 0


def ok(cond, label):
    global PASS_COUNT
    assert cond, f"FAIL: {label}"
    PASS_COUNT += 1
    print(f"  [pass] {label}")


def clear_rate_limits():
    main._RATE_BUCKETS.clear()


def state_for(url: str) -> str:
    raw = json.dumps({"r": url}).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


print("\n=== 0. Health & HTML pages ===")
r = client.get("/health")
ok(r.status_code == 200 and r.json()["status"] == "ok", "GET /health 200")
h = r.json()
ok("sms_providers" in h and "google_client_id" in h and "email_smtp" in h and h["database"] == "local", "/health exposes SMS/Google/email/db status")
ok(h["sms"] is False and h["sms_providers"] == {"twilio": False, "fast2sms": False, "msg91": False}, "SMS reported honestly as off when no gateway configured")

for page in ("/reset-password", "/verify-email", "/login"):
    rp = client.get(page)
    ok(rp.status_code == 200 and "<html" in rp.text.lower(), f"HTML page {page} renders")
ok("new_password" in client.get("/reset-password").text and "dev_code" in client.get("/reset-password").text, "HTML reset page submits new_password and supports dev_code")
ok("/auth/login" in client.get("/login").text and "/health" in client.get("/login").text, "HTML login page calls /auth/login and shows backend database mode")

print("\n=== 1. Issue #11: login with phone/email/identifier, cross-format ===")
clear_rate_limits()
r = client.post("/auth/register", json={
    "name": "Asha", "phone": "+91 98765 11111", "email": "Asha.User@Example.com", "password": "OldPass123!",
})
ok(r.status_code == 200 and r.json().get("token"), f"register succeeds ({r.status_code})")
uid_asha = r.json()["user"]["id"]
normed_phone = r.json()["user"]["phone"]

for label, payload in [
    ("identifier 10-digit", {"identifier": "9876511111", "password": "OldPass123!"}),
    ("identifier +91", {"identifier": "+919876511111", "password": "OldPass123!"}),
    ("identifier spaced +91", {"identifier": "+91 98765 11111", "password": "OldPass123!"}),
    ("phone key", {"phone": "9876511111", "password": "OldPass123!"}),
    ("email key mixed case", {"email": "asha.user@example.COM", "password": "OldPass123!"}),
    ("identifier mixed-case email", {"identifier": "ASHA.user@EXAMPLE.com", "password": "OldPass123!"}),
]:
    clear_rate_limits()
    rl = client.post("/auth/login", json=payload)
    ok(rl.status_code == 200 and rl.json().get("user", {}).get("id") == uid_asha and "password_hash" not in json.dumps(rl.json()), f"login works: {label}")
    ok(rl.json()["user"]["phone"] == normed_phone, f"canonical phone returned for {label}")

clear_rate_limits()
rbad = client.post("/auth/login", json={"identifier": "9876511111", "password": "wrongpass"})
ok(rbad.status_code == 401 and "password_hash" not in rbad.text, "wrong password returns 401")

# Email non-unique: two accounts can share an email address without breaking sign-up.
r = client.post("/auth/register", json={
    "name": "Shared Email User", "phone": "9876522222", "email": "asha.user@example.com", "password": "Shared123!",
})
ok(r.status_code == 200, "email is not forced unique on registration")

print("\n=== 2. Issue #3: forgot / reset password flow ===")
clear_rate_limits()
ru = client.post("/auth/forgot-password", json={"phone": "9999999998"})
j = ru.json()
ok(ru.status_code == 200 and j.get("ok") is True and "found" not in j, "forgot for unknown phone returns ok without enumeration or found flag")
ok("dev_code" not in j, "unknown phone does not receive a dev_code")

clear_rate_limits()
rf = client.post("/auth/forgot-password", json={"identifier": "asha.user@example.com"})
jf = rf.json()
ok(rf.status_code == 200 and jf.get("sms_sent") is False and jf.get("email_sent") is False, "forgot reports sms_sent/email_sent honestly")
ok(jf.get("sms_configured") is False and isinstance(jf.get("delivery"), str) and jf.get("expires_in_minutes") == 15, "forgot reports gateway status + expiry")
code = jf.get("dev_code")
ok(bool(code) and len(code) == 6 and code.isdigit(), "dev_code returned only in dev with no delivery channel")

# Wrong identifier bound to the code is rejected.
clear_rate_limits()
bad_ident = client.post("/auth/reset-password", json={"token": code, "new_password": "NewPass999!", "phone": "9876522222"})
ok(bad_ident.status_code == 400, "reset code cannot be applied to another account's phone")

# Reset via pasted full URL containing ?token=...
clear_rate_limits()
pasted_url = f"http://localhost:8000/reset-password?token={code}"
rreset = client.post("/auth/reset-password", json={"token": pasted_url, "new_password": "NewPass999!", "phone": "9876511111"})
ok(rreset.status_code == 200 and rreset.json().get("ok"), "reset accepts pasted URL token and updates password")

clear_rate_limits()
ok(client.post("/auth/login", json={"identifier": "9876511111", "password": "OldPass123!"}).status_code == 401, "old password rejected after reset")
clear_rate_limits()
ok(client.post("/auth/login", json={"identifier": "ASHA.USER@example.com", "password": "NewPass999!"}).status_code == 200, "new password works immediately")

# Code is single-use and wrong codes fail.
clear_rate_limits()
reuse = client.post("/auth/reset-password", json={"token": code, "new_password": "Another1234"})
ok(reuse.status_code == 400, "consumed reset code cannot be reused")
clear_rate_limits()
wrong_code = client.post("/auth/reset-password", json={"token": "000000", "new_password": "Another1234"})
ok(wrong_code.status_code == 400, "random wrong reset code rejected")

# Production never leaks dev_code.
orig_env = main.APP_ENV
main.APP_ENV = "production"
try:
    clear_rate_limits()
    rp_prod = client.post("/auth/forgot-password", json={"identifier": "9876511111"})
    ok("dev_code" not in rp_prod.json() and rp_prod.json().get("sms_sent") is False, "APP_ENV=production suppresses dev_code")
finally:
    main.APP_ENV = orig_env

print("\n=== 3. Issue #1: mobile OTP request + verify ===")
clear_rate_limits()
ro = client.post("/auth/otp/request", json={"phone": "9876500011"})
jo = ro.json()
ok(ro.status_code == 200 and jo["sms_sent"] is False and "dev_code" in jo, "OTP request returns honest sms_sent + dev_code in dev without gateway")
otp_code = jo["dev_code"]

clear_rate_limits()
obad = client.post("/auth/otp/verify", json={"phone": "9876500011", "code": "111111" if otp_code != "111111" else "222222"})
ok(obad.status_code == 400, "wrong OTP rejected with 400")
clear_rate_limits()
oed = client.post("/auth/otp/verify", json={"phone": "+91 9876500011", "code": otp_code, "name": "OTP User"})
ok(oed.status_code == 200 and oed.json().get("token") and oed.json()["user"].get("phone_verified") is True, "correct OTP verifies phone and logs in")

# With a working gateway, sms_sent=True and dev_code hidden.
orig_sms_result = main.send_sms_result
orig_providers_status = main.sms_providers_status
try:
    main.send_sms_result = lambda to, body: {"ok": True, "provider": "twilio", "detail": "sent via Twilio"}
    main.sms_providers_status = lambda: {"twilio": True, "fast2sms": False, "msg91": False}
    clear_rate_limits()
    r_sg = client.post("/auth/otp/request", json={"phone": "9876500022"})
    jsg = r_sg.json()
    ok(jsg["sms_sent"] is True and jsg.get("sms_provider") == "twilio" and "dev_code" not in jsg, "when gateway delivers, sms_sent=True and no dev_code")
finally:
    main.send_sms_result = orig_sms_result
    main.sms_providers_status = orig_providers_status

# Email fallback when SMS fails: existing account uses the email on file only,
# and an arbitrary caller-supplied address is ignored (no account takeover).
orig_sms_result = main.send_sms_result
orig_send_email = main.send_account_email
emails_sent = []
try:
    main.send_sms_result = lambda to, body: {"ok": False, "provider": None, "detail": "No SMS gateway configured"}
    main.send_account_email = lambda to, subject, body: (emails_sent.append((to, subject, body)) or True)

    clear_rate_limits()
    r_exist = client.post("/auth/otp/request", json={
        "phone": "9876511111", "email": "attacker@example.com",
    })
    j_exist = r_exist.json()
    ok(
        r_exist.status_code == 200 and j_exist["sms_sent"] is False and j_exist["email_sent"] is True
        and "dev_code" not in j_exist and "attacker@example.com" not in json.dumps(j_exist),
        "OTP email fallback reports email_sent=True and hides dev_code",
    )
    ok(
        len(emails_sent) == 1 and emails_sent[0][0] == "asha.user@example.com",
        "existing account OTP email goes only to the email on file (ignores caller-supplied email)",
    )

    clear_rate_limits()
    r_new = client.post("/auth/otp/request", json={
        "phone": "9876500033", "email": "New.User@Example.com",
    })
    j_new = r_new.json()
    ok(
        r_new.status_code == 200 and j_new["sms_sent"] is False and j_new["email_sent"] is True
        and "dev_code" not in j_new,
        "new account can receive OTP at the email entered on the form",
    )
    ok(
        len(emails_sent) == 2 and emails_sent[1][0] == "new.user@example.com",
        "new account OTP email normalized to lowercase",
    )
    import re as _re
    code_match = _re.search(r"\b(\d{6})\b", emails_sent[1][2])
    ok(bool(code_match), "OTP email body contains the 6-digit code")
    clear_rate_limits()
    r_verify = client.post("/auth/otp/verify", json={
        "phone": "9876500033", "code": code_match.group(1), "name": "Email OTP User",
    })
    ok(r_verify.status_code == 200 and bool(r_verify.json().get("token")), "code delivered by email verifies and signs in")

    clear_rate_limits()
    r_bad_email = client.post("/auth/otp/request", json={"phone": "9876500044", "email": "not-an-email"})
    ok(r_bad_email.status_code == 400, "invalid email on OTP request rejected with 400")

    # Production hides dev_code when both channels fail.
    orig_env = main.APP_ENV
    main.APP_ENV = "production"
    try:
        main.send_account_email = lambda to, subject, body: False
        clear_rate_limits()
        r_prod_otp = client.post("/auth/otp/request", json={"phone": "9876500055", "email": "prod@example.com"})
        jp = r_prod_otp.json()
        ok(
            r_prod_otp.status_code == 200 and jp["sms_sent"] is False and jp["email_sent"] is False
            and "dev_code" not in jp and "email_configured" in jp,
            "APP_ENV=production suppresses OTP dev_code when SMS and email both fail",
        )
    finally:
        main.APP_ENV = orig_env
finally:
    main.send_sms_result = orig_sms_result
    main.send_account_email = orig_send_email

print("\n=== 4. Issue #2: Google sign-in bridge & token verification ===")
# Open redirect protection.
default_dest = main.public_base_url(None) if False else None
from starlette.requests import Request  # noqa: E402
fake_scope = {"type": "http", "headers": [(b"host", b"testserver")], "server": ("testserver", 80), "scheme": "http", "method": "GET", "path": "/", "query_string": b""}
req_obj = Request(fake_scope)
dest_evil = main._safe_return_to(state_for("https://evil.com/steal"), req_obj)
ok("evil.com" not in dest_evil, "_safe_return_to blocks arbitrary https://evil.com")
for safe_u in ("suraksha://oauthredirect", "exp://192.168.1.50:8081/--/oauthredirect", "http://localhost:8081/", "http://192.168.1.20:8081/"):
    ok(main._safe_return_to(state_for(safe_u), req_obj) == safe_u, f"_safe_return_to allows {safe_u}")

orig_app_url = main.APP_URL
try:
    main.APP_URL = "https://suraksha-web.example.com"
    ok(main._safe_return_to(state_for("https://suraksha-web.example.com/"), req_obj) == "https://suraksha-web.example.com/", "_safe_return_to allows configured APP_URL web origin")
finally:
    main.APP_URL = orig_app_url

# Setup diagnostics endpoint (public, no secrets).
rcfg = client.get("/auth/google/config")
ok(rcfg.status_code == 200 and rcfg.json().get("callback_url") == "http://testserver/auth/google/callback" and "client_id_configured" in rcfg.json(), "GET /auth/google/config exposes callback URL and client-id status")

# Callback bridge posts form_post and replies with an HTTP 302 to returnUrl#id_token=...
# (a real redirect is needed for Chrome Custom Tabs / ASWebAuthenticationSession).
rcb = client.post("/auth/google/callback", data={"id_token": "abc.def.ghi", "state": state_for("https://evil.com")}, follow_redirects=False)
ok(rcb.status_code == 302 and "evil.com" not in rcb.headers.get("location", "") and "id_token" in rcb.headers.get("location", ""), "google callback 302 never leaks token to evil.com")
rcb_ok = client.post("/auth/google/callback", data={"id_token": "abc.def.ghi", "state": state_for("suraksha://oauthredirect")}, follow_redirects=False)
ok(rcb_ok.status_code == 302 and "suraksha://oauthredirect#id_token=abc.def.ghi" in rcb_ok.headers.get("location", ""), "google callback 302 returns suraksha:// deep link with #id_token fragment")
rcb_err = client.post("/auth/google/callback", data={"error": "access_denied", "state": state_for("exp://192.168.1.5:8081/--/oauthredirect")}, follow_redirects=False)
ok(rcb_err.status_code == 302 and "google_error=access_denied" in rcb_err.headers.get("location", ""), "google callback 302 hands cancellation error back to Expo Go")
ok(rcb_ok.headers.get("cache-control") == "no-store" and rcb_ok.headers.get("referrer-policy") == "no-referrer", "google callback 302 sets no-store / no-referrer headers")

# Token verification: Google rejects -> 401; network down -> 502; valid -> session.
orig_httpx_get = main.httpx.get
try:
    class FakeResp:
        def __init__(self, status, body=None):
            self.status_code = status
            self._body = body or {}
            self.text = json.dumps(self._body)
        def json(self):
            return self._body

    main.httpx.get = lambda *a, **k: FakeResp(400, {"error_description": "Invalid Value"})
    rg_bad = client.post("/auth/google", json={"id_token": "invalid.jwt.value"})
    ok(rg_bad.status_code == 401, "Google invalid token returns 401 (not 500 or false success)")

    def raise_conn(*a, **k):
        raise httpx.ConnectError("offline")
    main.httpx.get = raise_conn
    rg_net = client.post("/auth/google", json={"id_token": "abc.def.ghi"})
    ok(rg_net.status_code == 502, "Google unreachable returns 502 (not 500)")

    main.httpx.get = lambda *a, **k: FakeResp(200, {
        "aud": "test-client.apps.googleusercontent.com", "sub": "g-sub-12345",
        "email": "google.person@gmail.com", "email_verified": True, "name": "Google Person",
    })
    rg_ok = client.post("/auth/google", json={"id_token": "valid.jwt"})
    ok(rg_ok.status_code == 200 and rg_ok.json().get("token") and rg_ok.json()["user"]["phone"].startswith("+g"), "valid Google token creates account with non-deliverable placeholder phone")
    g_token = rg_ok.json()["token"]
    rg_cred = client.post("/auth/google", json={"credential": "valid.jwt"})
    ok(rg_cred.status_code == 200 and rg_cred.json()["user"]["id"] == rg_ok.json()["user"]["id"], "Google Identity Services 'credential' alias signs into the same account")
    rg_iss = client.post("/auth/google", json={"id_token": "valid.jwt"})
    ok(rg_iss.status_code == 200, "repeat Google sign-in is idempotent")

    # Audience mismatch when backend has GOOGLE_CLIENT_ID set (clear 401, not silent accept).
    os.environ["GOOGLE_CLIENT_ID"] = "other-client.apps.googleusercontent.com"
    try:
        rg_mismatch = client.post("/auth/google", json={"id_token": "valid.jwt"})
        ok(rg_mismatch.status_code == 401, "backend GOOGLE_CLIENT_ID mismatch returns 401")
        ok(client.get("/auth/google/config").json()["client_id_configured"] is True, "/auth/google/config reports backend client-id status")
    finally:
        os.environ.pop("GOOGLE_CLIENT_ID", None)

    # Google user can set a password (no current password needed) and then log in with email+password (#11).
    g_headers = {"Authorization": f"Bearer {g_token}"}
    rcp = client.post("/auth/change-password", json={"new_password": "GoogleSetPass123!"}, headers=g_headers)
    ok(rcp.status_code == 200, "Google-only account sets a password with blank current_password")
    clear_rate_limits()
    gl = client.post("/auth/login", json={"identifier": "google.person@gmail.com", "password": "GoogleSetPass123!"})
    ok(gl.status_code == 200 and gl.json()["user"]["id"] == rg_ok.json()["user"]["id"], "Google account subsequently logs in with email + password")

    # Password change with wrong current password is 401 (never wipes session in app).
    rcp_bad = client.post("/auth/change-password", json={"current_password": "nope-wrong", "new_password": "Xyz123456!"}, headers=g_headers)
    ok(rcp_bad.status_code == 401, "wrong current password on change-password returns 401")
finally:
    main.httpx.get = orig_httpx_get

# Google phone is skipped by SMS sender.
ok(not main.is_deliverable_phone("+g123456789") and main.is_deliverable_phone("9876543210"), "is_deliverable_phone skips Google placeholder numbers and accepts real mobile numbers")

print("\n=== 5. Issue #7: Nearby strict matching & source metadata ===")
ok(main._osm_item_matches("womens_help", {"shop": "clothes", "name": "Women's Wear Boutique"}) is False, "OSM rejects clothing shop named Women's Wear for womens_help")
ok(main._osm_item_matches("womens_help", {"amenity": "restaurant", "name": "Mahila Family Restaurant"}) is False, "OSM rejects restaurant for womens_help")
ok(main._osm_item_matches("womens_help", {"amenity": "social_facility", "name": "Mahila Suraksha Help Centre"}) is True, "OSM accepts real women's help social facility")
ok(main._google_place_matches("womens_help", ["clothing_store", "store", "point_of_interest"], "Shakti Women Wear") is False, "Google rejects clothing_store even with women-related name")
ok(main._google_place_matches("police", ["police"], "City Police Station") is True, "Google accepts police for police")
ok(main._osm_item_matches("womens_help", {"amenity": "social_facility", "name": "Mahila College"}) is False, "OSM rejects college named Mahila for womens_help")
ok(main._google_place_matches("womens_help", ["point_of_interest"], "Women's College") is False, "Google rejects women's college for womens_help")
ok(main._osm_item_matches("safe_place", {"shop": "mall", "name": "Big Mall"}) is False, "OSM safe_place no longer suggests shopping malls")
ok(main._google_place_matches("safe_place", ["shopping_mall"], "Big Mall") is False, "Google safe_place rejects shopping malls")
ok(main._osm_item_matches("safe_place", {"amenity": "library", "name": "City Library"}) is True, "OSM safe_place accepts public library")
ok(main._google_place_matches("safe_place", ["library"], "City Library") is True, "Google safe_place accepts public library")
ok(len(main._merge_places(
    [{"name": "City Police Station", "lat": 28.6150, "lng": 77.2150, "distance_m": 600}],
    [{"name": "Police Station", "lat": 28.6151, "lng": 77.2151, "distance_m": 610}],
)) == 1, "merge deduplicates the same place returned by Google and OSM")
rn_null = client.get("/nearby", params={"type": "police", "lat": 0, "lng": 0, "radius": 3000})
ok(rn_null.status_code == 400, "nearby rejects bogus (0,0) GPS fix instead of inventing places")

orig_overpass = main._overpass_places
orig_nom = main._nominatim_places
orig_cache = dict(main._PLACE_CACHE)
try:
    main._PLACE_CACHE.clear()
    main._overpass_places = lambda t, la, ln, r: (None, "overpass down")
    main._nominatim_places = lambda t, la, ln, r: (None, "nominatim down")
    rn_down = client.get("/nearby", params={"type": "womens_help", "lat": 28.61, "lng": 77.21, "radius": 3000})
    ok(rn_down.status_code == 502 and "112" in rn_down.json().get("detail", ""), "nearby returns honest 502 mentioning 112 when all sources unreachable (never fake data)")

    main._PLACE_CACHE.clear()
    valid_place = {
        "name": "Women Help Centre", "lat": 28.615, "lng": 77.215, "address": "Test Road",
        "phone": None, "distance_m": 700, "category": "womens_help", "source": "openstreetmap",
    }
    main._overpass_places = lambda t, la, ln, r: ([valid_place] if t == "womens_help" else [], None)
    main._nominatim_places = lambda t, la, ln, r: (None, "optional skip")
    rn_ok = client.get("/nearby", params={"type": "womens_help", "lat": 28.61, "lng": 77.21, "radius": 3000})
    jn = rn_ok.json()
    ok(rn_ok.status_code == 200 and jn["count"] == 1 and jn["verified"] is True and jn["source"] == "openstreetmap", "nearby returns verified real places with source metadata")
    ok(jn["emergency_numbers"]["all_in_one"] == "112" and jn["emergency_numbers"]["women_helpline"] == "1091", "nearby always carries official helpline numbers")
finally:
    main._overpass_places = orig_overpass
    main._nominatim_places = orig_nom
    main._PLACE_CACHE.clear()
    main._PLACE_CACHE.update(orig_cache)

print("\n=== 6. Issue #10: Safe route OSRM fallback + direct estimate + geocode ===")
orig_key = main.GOOGLE_KEY
main.GOOGLE_KEY = ""
enc1 = main.polyline.encode([(28.61, 77.21), (28.615, 77.215), (28.62, 77.22)], 5)
enc2 = main.polyline.encode([(28.61, 77.21), (28.612, 77.219), (28.62, 77.22)], 5)
try:
    class OsrmResp:
        status_code = 200
        def json(self):
            return {
                "code": "Ok",
                "routes": [
                    {"geometry": enc1, "distance": 1800, "duration": 1400, "weight_name": "routability"},
                    {"geometry": enc2, "distance": 2100, "duration": 1250, "weight_name": "routability"},
                ],
            }
    main.httpx.get = lambda *a, **k: OsrmResp()
    rr = client.get("/route/safe", params={"origin_lat": 28.61, "origin_lng": 77.21, "dest_lat": 28.62, "dest_lng": 77.22, "mode": "walking"})
    jr = rr.json()
    ok(rr.status_code == 200 and jr["provider"] == "osrm" and len(jr["routes"]) == 2, "route/safe uses free OSRM without Google key")
    r0 = jr["routes"][0]
    ok(isinstance(r0["polyline"], str) and r0["polyline"] and isinstance(r0["points"], list) and len(r0["points"]) >= 2, "each route has encoded polyline and {latitude, longitude} points")
    ok("latitude" in r0["points"][0] and "longitude" in r0["points"][0] and r0["estimated"] is False, "route points shape matches map Polyline and estimated=False on OSRM")
    ok(jr["routes"][0]["safest"] is True and jr["routes"][1]["safest"] is False and r0["risk_label"] in ("Low", "Medium", "High"), "routes sorted by risk with safest flag and risk_label")
    ok(r0.get("maps_url", "").startswith("https://www.google.com/maps/dir/?api=1&origin=28.61,77.21&destination=28.62,77.22"), "each route carries an exact Google Maps directions link")
    rd_null = client.get("/route/safe", params={"origin_lat": 0, "origin_lng": 0, "dest_lat": 28.62, "dest_lng": 77.22})
    ok(rd_null.status_code == 400, "route/safe rejects bogus (0,0) GPS fix instead of inventing a route")

    def osrm_dead(*a, **k):
        raise httpx.ConnectError("no route service")
    main.httpx.get = osrm_dead
    rd = client.get("/route/safe", params={"origin_lat": 28.61, "origin_lng": 77.21, "dest_lat": 28.65, "dest_lng": 77.25, "mode": "driving"})
    jd = rd.json()
    ok(rd.status_code == 200 and jd["provider"] == "direct" and jd["routes"][0]["estimated"] is True and "Straight-line" in jd["routes"][0]["summary"], "when OSRM also fails, honest direct estimate is returned (not 503)")

    rg_latlng = client.get("/geocode", params={"q": "28.6100, 77.2300"})
    ok(rg_latlng.status_code == 200 and rg_latlng.json()["results"][0]["lat"] == 28.61, "geocode resolves typed 'lat, lng' directly")
finally:
    main.httpx.get = orig_httpx_get
    main.GOOGLE_KEY = orig_key

print("\n=== 7. Issues #8 & #9: SOS notify summaries, honest SMS counts & GPS fallback ===")
# Login as Asha (new password)
clear_rate_limits()
tok = client.post("/auth/login", json={"identifier": "9876511111", "password": "NewPass999!"}).json()["token"]
auth = {"Authorization": f"Bearer {tok}"}

c1 = client.post("/contacts", json={"name": "Mum", "phone": "9123450001", "relation": "Mother"}, headers=auth)
c2 = client.post("/contacts", json={"name": "Sister", "phone": "9123450002", "relation": "Sister"}, headers=auth)
ok(c1.status_code in (200, 201) and c2.status_code in (200, 201), "added two emergency contacts")

captured_sms = []


def fake_sms(to, body):
    captured_sms.append((to, body))
    digits = "".join(ch for ch in to if ch.isdigit())[-10:]
    if digits == "9123450001":
        return {"ok": True, "provider": "twilio", "detail": "sent via Twilio"}
    return {"ok": False, "provider": "twilio", "detail": "Twilio error: recipient not verified"}


orig_send_sms = main.send_sms_result
orig_send_push = main.send_push
orig_sms_status_2 = main.sms_providers_status
try:
    main.send_sms_result = fake_sms
    main.send_push = lambda *a, **k: False
    main.sms_providers_status = lambda: {"twilio": True, "fast2sms": False, "msg91": False}

    # Direct (0, 0) coordinate handling inside notify_contacts.
    captured_sms.clear()
    s_zero = main.notify_contacts("Asha", [{"name": "Mum", "phone": "9123450001"}], "http://testserver/track/abc", 0, 0, "test-alert")
    ok(s_zero["sms_sent"] == 1 and s_zero["sms_total"] == 1 and s_zero["sms_provider"] == "twilio", "notify_contacts reports partial/real SMS delivery counts and provider")
    sent_body_zero = captured_sms[-1][1]
    ok("maps.google.com" not in sent_body_zero and "GPS locating" in sent_body_zero, "GPS (0,0) omits fake (0,0) map pin and marks GPS locating")

    # Full SOS start over HTTP.
    captured_sms.clear()
    rs = client.post("/sos/start", json={"lat": 28.61, "lng": 77.21, "trigger_type": "voice"}, headers=auth)
    js = rs.json()
    ok(rs.status_code == 200 and js.get("notify") is not None, "POST /sos/start returns notify summary")
    ok(js["notify"]["sms_sent"] == 1 and js["notify"]["sms_total"] == 2 and js["sms_sent"] == 1, "SOS summary reports 1 of 2 SMS sent (not fake success)")
    ok("Twilio error" in (js["notify"]["detail"] or ""), "SOS summary includes actionable SMS failure detail")
    ok("maps.google.com/?q=28.61,77.21" in captured_sms[0][1] and js["track_link"] in captured_sms[0][1], "SOS SMS body includes real map link and live tracking link")

    # Duplicate start reuses alert without re-spamming contacts.
    captured_sms.clear()
    rs2 = client.post("/sos/start", json={"lat": 28.61, "lng": 77.21, "trigger_type": "button"}, headers=auth)
    js2 = rs2.json()
    ok(js2["already_active"] is True and js2["notify"] is None and js2["alert_id"] == js["alert_id"] and len(captured_sms) == 0, "duplicate SOS start reuses alert and does not double-text contacts")

    # GPS unavailable start (0, 0) still succeeds over HTTP.
    rres = client.post(f"/sos/{js['alert_id']}/resolve", headers=auth)
    jrres = rres.json()
    ok(rres.status_code == 200 and jrres.get("ok") is True and jrres.get("notify", {}).get("sms_sent") == 1, "resolve SOS returns safe-notification summary")
    rres2 = client.post(f"/sos/{js['alert_id']}/resolve", headers=auth)
    ok(rres2.status_code == 200 and rres2.json().get("ok") is True and "notify" not in rres2.json(), "re-resolving already-closed alert is idempotent")

    captured_sms.clear()
    rs_zero = client.post("/sos/start", json={"lat": 0, "lng": 0, "trigger_type": "shake"}, headers=auth)
    ok(rs_zero.status_code == 200 and rs_zero.json().get("alert_id"), "SOS with unavailable GPS (0,0) is still accepted by server")
    if rs_zero.status_code == 200:
        client.post(f"/sos/{rs_zero.json()['alert_id']}/resolve", headers=auth)
finally:
    main.send_sms_result = orig_send_sms
    main.send_push = orig_send_push
    main.sms_providers_status = orig_sms_status_2

# Without any gateway configured, notify reports sms_sent=0 and sms_configured=False honestly.
captured_sms.clear()
rs_no_gw = client.post("/sos/start", json={"lat": 28.61, "lng": 77.21, "trigger_type": "button"}, headers=auth)
# (gateway mocked back to real no-op now — real send_sms_result with no keys returns ok False)
j_ng = rs_no_gw.json()
ok(j_ng["notify"]["sms_sent"] == 0 and j_ng["notify"]["sms_configured"] is False, "without SMS gateway, SOS honestly reports sms_sent=0 and sms_configured=False so app prompts manual SMS")
client.post(f"/sos/{j_ng['alert_id']}/resolve", headers=auth)

print("\n=== 9. Voice SOS custom phrase recognition endpoint & matcher (#6) ===")
import base64  # noqa: E402
import io  # noqa: E402
import time  # noqa: E402
import wave  # noqa: E402
from unittest.mock import patch  # noqa: E402

import numpy as np  # noqa: E402
import voice_stt  # noqa: E402


def _make_wav(seconds=1.0, rate=16000, freq=440.0):
    t = np.arange(int(seconds * rate), dtype=np.float32) / rate
    samples = (np.sin(2 * np.pi * freq * t) * 12000).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(samples.tobytes())
    return buf.getvalue()


voice_uid = main.decode_token(auth["Authorization"].split(" ", 1)[1]) if hasattr(main, "decode_token") else None
if not voice_uid:
    r_me = client.get("/auth/me", headers=auth)
    voice_uid = (r_me.json().get("user") or r_me.json()).get("id") or (r_me.json().get("user") or r_me.json()).get("_id")

rv_unauth = client.post("/voice/transcribe", json={"audio_base64": base64.b64encode(_make_wav()).decode(), "phrase": "help suraksha"})
ok(rv_unauth.status_code == 401, "POST /voice/transcribe requires authentication (401 without token)")

wav_bytes = _make_wav()
b64_wav = base64.b64encode(wav_bytes).decode()

fake_result_match = {
    "transcript": "Help suraksha.", "normalized_transcript": "help suraksha",
    "engine": "faster-whisper", "model": "tiny.en", "matched": True,
    "match_score": 1.0, "match_reason": "contains",
}
with patch.object(main, "transcribe_audio_bytes", return_value=fake_result_match) as m_stt:
    rv_ok = client.post("/voice/transcribe", json={"audio_base64": b64_wav, "phrase": "help suraksha"}, headers=auth)
    ok(rv_ok.status_code == 200 and rv_ok.json().get("matched") is True and rv_ok.json().get("transcript") == "Help suraksha.", "POST /voice/transcribe (JSON base64) returns transcript and matched=True")
    ok(m_stt.call_count == 1 and m_stt.call_args.kwargs.get("phrase") == "help suraksha", "endpoint passes user's custom phrase to STT engine")

with patch.object(main, "transcribe_audio_bytes", return_value={**fake_result_match, "transcript": "Where is the shop?", "matched": False}):
    rv_no = client.post("/voice/transcribe", json={"audio_base64": f"data:audio/wav;base64,{b64_wav}", "phrase": "hey arjun"}, headers=auth)
    ok(rv_no.status_code == 200 and rv_no.json().get("matched") is False, "data-URL base64 accepted; non-matching phrase returns matched=False")

with patch.object(main, "transcribe_audio_bytes", return_value=fake_result_match) as m_stt_mp:
    rv_mp = client.post("/voice/transcribe", data={"phrase": "help suraksha"}, files={"audio": ("clip.wav", wav_bytes, "audio/wav")}, headers=auth)
    ok(rv_mp.status_code == 200 and rv_mp.json().get("matched") is True and m_stt_mp.call_args.kwargs.get("filename") == "clip.wav", "multipart audio upload works and preserves filename")

rv_bad_b64 = client.post("/voice/transcribe", json={"audio_base64": "a", "phrase": "help suraksha"}, headers=auth)
ok(rv_bad_b64.status_code == 400, "invalid base64 returns 400")
rv_empty = client.post("/voice/transcribe", json={"audio_base64": "", "phrase": "help suraksha"}, headers=auth)
ok(rv_empty.status_code in (400, 422), "empty audio_base64 rejected (400/422)")
rv_bad_ct = client.post("/voice/transcribe", content=b"rawbytes", headers={**auth, "Content-Type": "text/plain"})
ok(rv_bad_ct.status_code == 400, "unsupported content type returns 400")
rv_big = client.post("/voice/transcribe", json={"audio_base64": "A" * 2_000_004, "phrase": "help suraksha"}, headers=auth)
ok(rv_big.status_code == 413, "oversized audio payload returns 413")

_rl_key = f"voice-stt:{voice_uid}"
_saved_bucket = main._RATE_BUCKETS.get(_rl_key)
main._RATE_BUCKETS[_rl_key] = [time.time()] * 60
try:
    rv_429 = client.post("/voice/transcribe", json={"audio_base64": b64_wav, "phrase": "help suraksha"}, headers=auth)
    ok(rv_429.status_code == 429, "voice transcription rate limit returns 429")
finally:
    if _saved_bucket is None:
        main._RATE_BUCKETS.pop(_rl_key, None)
    else:
        main._RATE_BUCKETS[_rl_key] = _saved_bucket

rh_v = client.get("/health")
ok(rh_v.status_code == 200 and isinstance(rh_v.json().get("voice_stt"), dict) and rh_v.json()["voice_stt"]["engine"] == "faster-whisper", "/health exposes voice_stt status")

# Real matcher & decoder unit checks (no Whisper model download/load).
ok(voice_stt.phrase_matches("Help suraksha.", "help suraksha")["matched"] is True, "matcher: exact phrase case/punctuation tolerant")
ok(voice_stt.phrase_matches("help, suraksha", "help suraksha")["matched"] is True, "matcher: punctuation between words still matches")
ok(voice_stt.phrase_matches("Hey arjun, emergency", "hey arjun")["matched"] is True, "matcher: custom phrase 'hey arjun' matches inside sentence")
ok(voice_stt.phrase_matches("help sura ksha", "help suraksha")["matched"] is True, "matcher: split-word ASR artifact matches custom phrase")
ok(voice_stt.phrase_matches("बचाओ मदद", "बचाओ")["matched"] is True, "matcher: Devanagari phrase matches")
ok(not voice_stt.phrase_matches("Hello suraksha", "help suraksha")["matched"], "matcher: 'hello' does NOT false-trigger 'help'")
ok(not voice_stt.phrase_matches("Help me carry these bags please", "help suraksha")["matched"], "matcher: unrelated 'help me...' sentence does not trigger")
ok(not voice_stt.phrase_matches("help me wash clothes for suraksha", "help suraksha")["matched"], "matcher: widely separated words do not trigger multi-word phrase")
ok(not voice_stt.phrase_matches("", "help suraksha")["matched"], "matcher: empty transcript never matches")

dec_audio, dec_sr = voice_stt.decode_audio_bytes(_make_wav(seconds=0.5, rate=8000), filename="a.wav")
ok(dec_sr == 16000 and 7800 <= dec_audio.size <= 8200, "decode_audio_bytes decodes PCM WAV and resamples 8kHz -> 16kHz mono")
try:
    voice_stt.decode_audio_bytes(b"", filename="a.wav")
    ok(False, "decode_audio_bytes rejects empty bytes")
except ValueError:
    ok(True, "decode_audio_bytes rejects empty bytes")
ok(voice_stt._pick_model_name("help suraksha").endswith(".en") and not voice_stt._pick_model_name("बचाओ").endswith(".en"), "STT picks .en model for Latin phrases and multilingual model for Devanagari")

print(f"\nALL PASSED: {PASS_COUNT} checks passed.")
