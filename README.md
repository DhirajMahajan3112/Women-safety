# Suraksha - Women / Personal Safety Platform

A safety platform in two parts:

| Folder | What it is |
|---|---|
| `main.py`, `schema.sql`, `train_model.py` | **Backend** - FastAPI + Supabase (Postgres, Storage, Auth) |
| `safety-app/` | **Mobile app** - Expo / React Native (Android + iOS) |

Raise one SOS and the platform contacts your emergency contacts by SMS and push,
streams your live location to them, and gives you a public tracking link that
works in any browser - no app or login needed for the person receiving it.

---

## 1. Setup

### 1.1 Backend

```bash
cd "C:\Woman safety"
python -m venv venv
venv\Scripts\activate            # Windows
pip install -r requirements.txt
copy .env.example .env           # then fill in the values
```

1. Supabase -> **SQL Editor** -> paste and run `schema.sql`
   (creates the tables, the `safety_checkins` journal table and the private
   `evidence` storage bucket). Re-running it is safe.
   *Shortcut:* put the Postgres connection string in `.env`
   (`DATABASE_URL=postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres`)
   and run `python tools/setup_db.py` - the script applies `schema.sql` for
   you, and the server then keeps it up to date on every start.
2. Supabase -> **Project Settings -> API** -> copy the **Project URL** and the
   **service_role** key into `.env`.
3. Set `JWT_SECRET` to a long random string.
4. (Optional) `python train_model.py` to rebuild `risk_model.pkl`.
   Without it a rule-based fallback is used.

For development, leaving the Supabase placeholders in `.env` keeps data in
`.local_db.json` on this computer. To share accounts across devices, connect
the backend to your Supabase project and deploy one shared API:

1. Run `schema.sql` in the Supabase SQL Editor.
2. Set `SUPABASE_URL`, the server-only `SUPABASE_KEY` service-role key, and a
   strong `JWT_SECRET` in the backend environment. Never put the service-role
   key in the mobile app or commit it.
3. Set `APP_ENV=production` when deploying. The backend refuses to start in
   production if it would otherwise fall back to the local JSON database.
4. Deploy the API (the Render steps below are configured for this repository)
   and set the mobile app's `EXPO_PUBLIC_API_URL` to that HTTPS API URL.
5. New registrations will be stored in the shared Supabase `users` table and
   can sign in from any device pointed at that API. Existing local accounts
   are not copied automatically; see the migration command below.

To preview local account candidates, run `python tools/migrate_local_users_to_supabase.py`.
After configuring the backend `.env`, add `--apply` to select and copy chosen
account rows (including their existing password hashes) to Supabase. The script
does not migrate contacts, alerts, or media.

### 1.2 Mobile app

```bash
cd safety-app
npm install
npm start            # press "a" for Android, "i" for iOS
```

The app talks to the backend over the network. Point it at your machine from
**Profile > Backend server > Change**, or set `EXPO_PUBLIC_API_URL` in
`safety-app/.env`. See `safety-app/README.md` for the full guide.

---

## 2. Run

```bash
uvicorn main:app --host 0.0.0.0 --port 8000
```

- API docs: <http://localhost:8000/docs>
- Health check: <http://localhost:8000/health> (also available at <http://localhost:8000/>)

To test from a real phone on the same Wi-Fi, run `ngrok http 8000` and use the
ngrok URL as the server address in the app.

---

## 3. Endpoints

Public (no auth): auth register/login/otp/google/forgot/reset/verify, `/nearby`, `/geocode`,
`/emergency/numbers`, `/risk/predict`, `/route/safe`, `/health`, and `/track/*`.
Everything else requires `Authorization: Bearer <token>`. Admin endpoints require an
admin user (`role=admin`, `ADMIN_PHONES`, or `X-Admin-Token`).

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/register` | register (phone unique; email optional & not forced unique) |
| POST | `/auth/login` | `identifier` (or `phone` or `email`) + `password` -> token. Handles 10-digit, `+91`, spaced phone formats and case-insensitive email |
| POST | `/auth/otp/request` | send 6-digit mobile OTP (`phone`, optional `email` for new-account delivery); tries SMS then email (existing accounts only use the email already on file); returns `sms_sent`, `email_sent`, `delivery`, and `dev_code` only in non-prod when neither SMS nor email delivered |
| POST | `/auth/otp/verify` | verify OTP -> logs in or creates account (`phone`, `code`, optional `name`) |
| POST | `/auth/google` | verify Google `id_token` (`aud`/`azp` checked against `GOOGLE_CLIENT_ID`) and create session in this backend's DB |
| GET/POST | `/auth/google/callback` | OAuth `form_post` bridge: receives Google `id_token` and 302-redirects to the app's `returnUrl` with `#id_token=...` (open-redirect protected) |
| GET | `/auth/google/config` | public Google Sign-In setup diagnostics: `client_id_configured`, `callback_url`, `allowed_return_urls` |
| GET | `/auth/me` | current user (incl. medical/emergency profile fields) |
| PATCH | `/auth/profile` | update profile (name/email/blood group/medical/emergency notes) |
| POST | `/auth/change-password` | current + new password (Google-only accounts with `+g` phone may omit current password) |
| POST | `/auth/forgot-password` | `phone` / `email` / `identifier` -> 6-digit code (15 min). Always returns `ok: true` (no user enumeration) plus `sms_sent`, `email_sent`, `sms_configured`, `delivery`, and `dev_code` only outside prod when nothing was delivered |
| POST | `/auth/reset-password` | `token` (6-digit code, or a pasted reset URL containing `?token=`) + `new_password` (+ optional `phone`/`email`). Single-use, SHA-256 hashed at rest |
| POST | `/auth/verify-email` | verify email token |
| POST | `/auth/resend-verification` | resend verification (auth) |
| POST | `/auth/fcm-token` | save device push token (`token` + `provider`: `expo` or `fcm`) |
| GET/POST | `/contacts` | list / add (max 5) |
| PATCH/DELETE | `/contacts/{id}` | update / remove |
| POST | `/sos/start` | start SOS -> alert, track link, `contacts`, `already_active`, and `notify` (`sms_sent`, `sms_total`, `push_sent`, `push_total`, `sms_configured`, `detail`). Reused alerts return `notify: null` so contacts are not spammed. Accepts `(0,0)` when GPS is unavailable (message says `GPS locating...` instead of a fake `(0,0)` pin) |
| POST | `/sos/{id}/location` | stream live location |
| POST | `/sos/{id}/resolve` | mark safe -> notifies contacts and returns `{ok, notify: {sms_sent, sms_total, push_sent, push_total}}` |
| GET | `/sos/active` | restore active alert after restart (includes `contacts` and `track_link`) |
| GET | `/sos/history` | past alerts |
| GET | `/sos/{id}` | alert details + trail |
| POST | `/media/upload` | upload evidence (supports `lat`,`lng`) |
| GET/POST | `/incidents` | incident reports (supports GPS coordinates) |
| GET | `/nearby?type=...&lat=&lng=&radius=` | `police`, `hospital`, `pharmacy`, `womens_help`, `safe_place`. Strict tag/type matching (rejects "Women's Wear" clothing shops etc.), returns `source`, `sources`, `verified`, `distance_m` sorted `places`, and `emergency_numbers`. Returns honest `502` with 112/1091 numbers only when every upstream source fails (never fake data, never disguises an outage as "0 places") |
| GET | `/geocode?q=&lat=&lng=` | place/address search via OpenStreetMap Nominatim (throttled + cached), also accepts `"lat,lng"` typed directly; returns `results` with `name`, `display_name`, `lat`, `lng` |
| GET | `/emergency/numbers` | helpline numbers (`112`, `100`, `108`, `1091`, `101`) |
| POST | `/risk/predict` | area risk assessment |
| POST/GET | `/checkins` | safety journal |
| GET | `/route/safe?origin_lat=&origin_lng=&dest_lat=&dest_lng=&mode=` | routes ranked by risk via Google Directions (if `GOOGLE_MAPS_KEY`) -> free OSRM (no key needed, fast-fail timeouts) -> honest `direct` straight-line estimate (`estimated: true`). Never 503s just because Google key is missing |
| GET | `/track/{token}` | public live tracking page |
| GET | `/reset-password`, `/verify-email`, `/login` | built-in HTML web pages (work even without the JS web bundle) |
| GET | `/health` | status + `database` (`supabase`/`local`), `sms`, `sms_providers`, `google_client_id`, `google_maps`, `email_smtp`, and `database_warning` on Render ephemeral local DB |
| GET | `/admin/analytics` | admin analytics (protected) |
| GET/PATCH | `/admin/users` | manage/list users (protected) |
| GET/PATCH | `/admin/incidents` | view/update incident reports (protected) |

> **Schema migration:** re-run `schema.sql` (or `python tools/setup_db.py`) after updates.
> Migrations are additive and safe for existing data.

---

## 4. Quick curl test

```bash
# register
curl -X POST localhost:8000/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Test","phone":"9876543210","password":"secret123"}'

# add contact (use token from above)
curl -X POST localhost:8000/contacts -H "Authorization: Bearer TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Mom","phone":"9123456780","relation":"Mother"}'

# trigger SOS
curl -X POST localhost:8000/sos/start -H "Authorization: Bearer TOKEN" \
  -H "Content-Type: application/json" -d '{"lat":28.61,"lng":77.21,"trigger_type":"button"}'
```

Open the `track_link` from the response in a browser; send a few
`/sos/{id}/location` calls and watch the marker move.

### Hermetic regression test (no server or SMS credits needed)

```bash
venv\Scripts\python.exe tests\auth_and_safety_fixes_test.py
```

Runs 77 checks against FastAPI `TestClient` using a throwaway temp `LOCAL_DB_PATH`
(never touches your real `.local_db.json` or Supabase) and mocks external HTTP/SMS.
Covers phone/email login formats, OTP + dev_code, forgot/reset (pasted URL token,
wrong identifier, single-use, prod hiding `dev_code`), Google callback open-redirect
protection & token verification, strict `/nearby` filtering + outage honesty,
`/route/safe` OSRM/direct fallbacks, `/geocode`, and SOS `notify` summaries.

### Automated smoke test (against a running server)

```bash
python tests/api_smoke_test.py http://127.0.0.1:8000
```

It registers a throw-away user and checks every endpoint the app uses
(27 checks). Run `schema.sql` first on Supabase, otherwise the `checkins` checks are skipped.

### App contract test (against a running server)

```bash
python tests/app_contract_test.py http://127.0.0.1:8000
```

Checks that the API answers with exactly the field names the mobile app reads
(23 checks, including `notify` delivery summaries, `source`/`verified` on nearby,
`provider`/`estimated`/`points` on safe routes, and `identifier` login) - it catches
a renamed field before it breaks a screen.

---

## 5. Optional services

### SMS gateways (OTP, password reset, SOS contacts)

Configure **any one** (or several - tried in order: Twilio -> Fast2SMS -> MSG91) in
the backend `.env` / host environment:

| Gateway | Variables | Notes |
|---|---|---|
| Twilio | `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` | Trial accounts can **only** text verified numbers (`+...`). Unverified numbers fail honestly and show up in `notify.detail`. |
| Fast2SMS | `FAST2SMS_API_KEY` | Popular for Indian 10-digit numbers. For transactional SMS, DLT template rules on your Fast2SMS account still apply. |
| MSG91 | `MSG91_API_KEY` (+ optional `MSG91_SENDER_ID`, `MSG91_TEMPLATE_ID`, `MSG91_ROUTE`) | India SMS gateway; sender ID / template must be approved on MSG91. |

**Honest delivery, never fake "sent":**
- OTP and password-reset SMS are sent **synchronously** so `sms_sent` is real.
- OTP also has an **email fallback** via `SMTP_*`: existing accounts receive the code
  at the email already on file (never an arbitrary address typed into the form), and
  new accounts may enter an email on the OTP screen. `email_sent` reports the real
  result.
- If no SMS gateway and no SMTP email are configured (or all channels fail) and
  `APP_ENV` is not `prod`/`production`, `/auth/otp/request` and `/auth/forgot-password`
  return `dev_code` so local testing still works, and the app displays the code on
  screen. In production `dev_code` is never returned - connect a real SMS gateway
  and/or SMTP email.
- **OTP not arriving?** Check which backend the app is using (Sign in -> Backend
  server). An older deployed backend returns only `{ok, message}` without sending or
  exposing a code - update/redeploy it. For local dev leave `EXPO_PUBLIC_API_URL`
  unset so the app uses `http://<Metro host>:8000`, where the updated backend shows
  the `dev_code` on screen when no gateway is configured.
- For SOS: `/sos/start` returns `notify` with actual `sms_sent` out of `sms_total`.
  If `sms_sent` is less than the contact count, the app says so plainly and shows a
  **"Send emergency SMS from this phone"** button. That button opens the phone's
  Messages app pre-filled via `expo-sms` (`SMS.sendSMSAsync`) - **iOS/Android do not
  allow apps to silently send SMS without the user tapping Send** (Android `SEND_SMS`
  is not used for silent background sending).
- Google sign-in accounts get an internal `+g...` placeholder phone so their Google
  ID can fit the schema; `is_deliverable_phone` never tries to text those.

### Push notifications (Expo / FCM)

- The app prefers an **Expo push token** (`expo:...`) (iOS + Android development
  builds) and falls back to native FCM (`fcm:...`) where available; the backend
  routes by prefix (`expo` tokens via the Expo push service, `fcm` via `firebase-admin`).
- **Android Expo Go cannot receive remote push notifications** (Expo SDK 53+ removed
  FCM from Expo Go's Android binary). Use a development build (`npx expo run:android`
  or EAS) or iOS Expo Go / dev build for remote push. Local notifications and
  foreground SOS still work in Expo Go.
- For `fcm:` delivery, set Firebase service-account credentials on the backend via
  `FIREBASE_CREDENTIALS_FILE` or `FIREBASE_CREDENTIALS_JSON` (never in the app).

### Google Sign-In (`/auth/google` + `/auth/google/callback`)

1. Google Cloud Console -> **APIs & Services -> Credentials -> Create Credentials ->
   OAuth client ID -> Web application** (it must be **Web application**, not Android/iOS).
2. Under **Authorized redirect URIs**, add the exact callback URL shown by the app
   (`Sign in > Google sign-in setup`) or returned by `GET /auth/google/config`:
   - Production / Render: `https://<your-backend>.onrender.com/auth/google/callback`
   - Local development on `http://localhost:8000`: Google accepts loopback Web
     redirect URIs, so add `http://localhost:8000/auth/google/callback` and the app
     posts `id_token` straight to your local backend — no third-party bridge.
   - Local development on a `http://192.168...` LAN IP: Google requires HTTPS (or
     loopback), so set `EXPO_PUBLIC_GOOGLE_REDIRECT_URI` to an HTTPS deployment of
     this backend (or leave the default fallback bridge, which must run this `main.py`).
     The app still verifies the token with **your own** configured backend at
     `/auth/google`.
3. Set the Web Client ID on the app either at runtime in **Sign in > Google sign-in
   setup** (saved on the device, no rebuild needed) or in `safety-app/.env`:
   `EXPO_PUBLIC_GOOGLE_CLIENT_ID=<that-web-client-id>.apps.googleusercontent.com`
   then restart Metro with `-c` to clear cache.
4. Set on the backend (or accept any of `GOOGLE_CLIENT_ID`, `GOOGLE_WEB_CLIENT_ID`,
   `EXPO_PUBLIC_GOOGLE_CLIENT_ID`):
   `GOOGLE_CLIENT_ID=<same-web-client-id>.apps.googleusercontent.com`
   (The backend rejects tokens whose `aud`/`azp` is not in this allowlist when set.)
5. `/auth/google/callback` now replies with an HTTP **302** to `returnUrl#id_token=...`
   so Chrome Custom Tabs / ASWebAuthenticationSession return to `exp://` or
   `suraksha://` reliably, instead of a JS `window.location` redirect.
6. Optional extra redirect allowlist (comma-separated) for custom web domains:
   `ALLOWED_GOOGLE_RETURN_URLS=https://safety.example.com`.
   `suraksha://`, `exp://`, `http://localhost`, `http://127.0.0.1`, `http://192.168.*`,
   `http://10.*`, `APP_URL`, `BASE_URL` and `RENDER_EXTERNAL_URL` are allowed by default;
   arbitrary domains like `https://evil.com` are blocked so `id_token` can never leak.

### Google Maps, nearby help & safe routes

- **Native maps:** `react-native-maps` (`MapViewCompat.native.js`). Expo Go bundles
  Google Maps on Android / Apple Maps on iOS. Standalone Android builds use
  `GOOGLE_MAPS_API_KEY` from `safety-app/.env` (injected by `app.config.js`).
- **Web maps:** Leaflet + OpenStreetMap tiles inside a sandboxed iframe
  (`MapViewCompat.web.js`) - work in any browser with no Google Maps JavaScript API
  key needed. A floating "Open in Google Maps" button hands off navigation.
- **`GOOGLE_MAPS_KEY`** (backend) is optional: enables Google Places results and
  Google Directions routing ("safest route" ranked by area/time risk along the
  Google route). Every route also includes a `maps_url` that opens that exact origin
  and destination in Google Maps for turn-by-turn navigation. `/nearby` always
  cross-checks with OpenStreetMap (Overpass + Nominatim) and strictly validates tags
  so shops, restaurants, colleges and malls never appear as "Women's help centres"
  or "safe places". Both endpoints reject bogus `(0, 0)` GPS fixes instead of
  inventing places or routes. `/route/safe` falls back to free OSRM and then an
  explicit `estimated: true` straight-line route.

### Email (password reset / verification) & Admin

- Set `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` and `APP_URL`
  / `BASE_URL` for reset/verification emails. Without SMTP, dev mode logs the message
  and (for reset/OTP) surfaces `dev_code` outside production.
- **Admin panel:** grant access via user `role=admin`, `ADMIN_PHONES`, or `ADMIN_TOKEN`.

---

## 6. Deploy on Render (and fixing "logged in on app, website says wrong password")

If you can log in on your phone but the website / another phone rejects the same
password (issue #11), the code is rarely wrong - **the two clients are talking to
different databases or different servers**, or Render is running on a temporary
local JSON file:

- `LOCAL_MODE` stores accounts in `.local_db.json` on that server's filesystem.
  On Render's default ephemeral filesystem that file is **wiped on every deploy or
  restart**, and it is a **different database from your PC's `.local_db.json`**. An
  account created on your PC does not exist on Render, and an account created on
  Render disappears on redeploy.
- Different `JWT_SECRET` values on different backends also invalidate tokens from
  each other.

The code fixes login to accept `identifier`/`phone`/`email` with flexible formats,
but **for cross-device and website logins to work you must point every client at one
backend URL backed by one persistent database**:

1. Push this folder to GitHub (`.env` is git-ignored). **Redeploy Render with this
   updated `main.py`** so it has `/auth/google/callback`, `/geocode`, `identifier`
   login, 6-digit reset codes and `notify` summaries.
2. Render -> New -> Web Service -> connect repo.
3. Build command: `pip install -r requirements.txt`
4. Start command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
5. Environment (production):
   - `APP_ENV=production`
   - `SUPABASE_URL`, server-only service-role `SUPABASE_KEY` (and `DATABASE_URL` so
     the server can auto-apply `schema.sql` at startup)
   - `JWT_SECRET` (at least 32 random characters, identical on all instances)
   - `BASE_URL` = `https://<your-service>.onrender.com`
   - `PYTHON_VERSION=3.11.9` (or newer supported)
   - SMS gateway (`TWILIO_*` / `FAST2SMS_API_KEY` / `MSG91_API_KEY`) and optionally
     `SMTP_*`, `GOOGLE_CLIENT_ID`, `GOOGLE_MAPS_KEY`.
   The backend **refuses to start with `APP_ENV=production` if it would fall back
   to local JSON mode**.
6. Commit `risk_model.pkl` after training so it deploys with the code.
7. Set `EXPO_PUBLIC_API_URL` in `safety-app/.env` to that exact Render HTTPS URL
   and restart Metro with cache clear (`npx expo start --go -c`). In a browser you
   can also open the app from `safety-app/dist` (rebuild with
   `npx expo export --platform web --output-dir dist --clear`) served over HTTP, and
   confirm on **Sign in** (shows active backend URL) and **Profile** (shows backend
   URL and whether DB is Supabase or local JSON).

**Dev/staging alternative (not for real production):** you can keep local JSON mode
by mounting a Render **Persistent Disk** (e.g. at `/var/data`), setting
`LOCAL_DB_PATH=/var/data/local_db.json` and a fixed `JWT_SECRET`, keeping
`APP_ENV=development` (or leaving `APP_ENV` non-production). `/health` reports
`database: "local"` and a `database_warning` while Render is on ephemeral local mode.

Free Render instances sleep after inactivity; open `/health` once before your demo to
wake it up. Outbound SMS on Render still requires one of the SMS gateways above;
real OTP delivery also works over SMTP email once `SMTP_*` is configured. If OTP
sign-in produces no code, confirm Render is running this updated `main.py` (the
current live instance still returns the legacy `{ok, message}` OTP response and sends
nothing without a gateway).

---

## 7. Notes, limitations & security

- The risk model is trained on **synthetic data** (`train_model.py`): real street
  level crime data is not publicly available, so it is a working prototype, not a crime forecast.
- "Avoid unsafe areas" in safe routing is based on the backend risk score
  (time/crowd/lighting/model) and route ranking. Routes come from Google Directions,
  OSRM, or a clearly labelled straight-line `estimated` fallback.
- **Voice activation (custom wake phrase):** configured in **Settings -> Voice SOS**
  (enable switch, custom phrase such as "help suraksha", sensitivity Low/Medium/High,
  and a "Test SOS countdown now" button). Saying the phrase starts a **5-second
  cancellable SOS countdown**.
  - **Web (Chrome/Edge)** and **native dev builds with `expo-speech-recognition`**
    (optional native module, loaded dynamically via `requireOptionalNativeModule`
    so Expo Go never crashes) match your spoken phrase against your custom wake phrase.
  - **Expo Go on Android/iOS** does not include the speech-recognition native binary,
    so it uses **server-side Whisper speech recognition** (`POST /voice/transcribe`,
    `voice_stt.py`, powered by `faster-whisper`). The app streams live microphone PCM
    via `expo-audio`'s `AudioStream`, segments speech with voice-activity detection
    (sensitivity controls the VAD gate, not phrase matching), encodes a 16 kHz mono WAV
    and uploads it with your custom phrase to the backend. Whisper transcribes the
    clip and the backend phrase matcher checks it against **your exact custom phrase**
    (with hallucination/noise filters). Matching phrases trigger `beginCountdown("voice")`
    (5-second cancellable countdown -> full SOS).
    - **Backend URL requirement:** the phone must point to a running backend that has
      `/voice/transcribe`. Default `EXPO_PUBLIC_API_URL` may point at a Render deployment
      running older code (returns `404`) — set **Profile -> Backend server** to your PC's
      LAN URL (for example `http://192.168.1.10:8000`, backend started with
      `uvicorn main:app --host 0.0.0.0 --port 8000` on the same Wi-Fi) or redeploy Render
      with the updated `requirements.txt`.
    - **Model & speed:** default `VOICE_STT_MODEL=tiny` uses `tiny.en` (English/Latin
      phrases) or multilingual `tiny` (Hindi/other scripts). First model load downloads
      ~75 MB from HuggingFace once, then loads from local cache. Set `VOICE_STT_WARMUP=0`
      to disable background warmup, or set `GROQ_API_KEY` (or `OPENAI_API_KEY`) for fast
      cloud Whisper transcription without local CPU/model RAM use. Settings shows live
      `Last heard: "..."` transcripts and any backend/mic error so testing is easy.
    - Microphone listening works while the app is in the foreground (and stops when
      the app is fully killed or Voice SOS is turned off). There is a 20s trigger
      cooldown and listening pauses during an active SOS/countdown.
- **Siren:** bundled `assets/siren.wav` loops via `expo-audio` at full volume (plays
  even on silent switch on iOS) with vibration and a WebAudio fallback on web. It is
  manual only: toggle it on Home or Live Tracking; it does not auto-start with SOS
  and never plays in the background (`shouldPlayInBackground: false`). It stops
  automatically when the app or browser tab leaves the foreground, and also stops
  on "I'm safe", toggle off, or sign-out (the audio player is fully released on stop).
- **Shake detection:** works in the app foreground (global listener). Background motion triggers
  are platform-limited.
- **Flashlight SOS:** implemented as a screen-flash SOS pattern for universal support.
- Location is shared only while an alert is active; users can close alerts with "I'm safe".
- Keep `SUPABASE_KEY`, `JWT_SECRET`, SMTP/Twilio/Fast2SMS/MSG91/Firebase credentials in
  environment variables. The backend uses the Supabase service role and should never
  be embedded in the mobile app.
