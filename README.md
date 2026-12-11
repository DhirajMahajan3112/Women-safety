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

Public (no auth): auth register/login/forgot/reset/verify, `/nearby`, `/emergency/numbers`,
`/risk/predict`, `/route/safe`, and `/track/*`. Everything else requires
`Authorization: Bearer <token>`. Admin endpoints require an admin user (`role=admin`,
`ADMIN_PHONES`, or `X-Admin-Token`).

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/register` | register (optional email verification trigger) |
| POST | `/auth/login` | phone + password -> token |
| GET | `/auth/me` | current user (incl. medical/emergency profile fields) |
| PATCH | `/auth/profile` | update profile (name/email/blood group/medical/emergency notes) |
| POST | `/auth/change-password` | current + new password |
| POST | `/auth/forgot-password` | request password reset (email/SMS when configured) |
| POST | `/auth/reset-password` | reset password with token |
| POST | `/auth/verify-email` | verify email token |
| POST | `/auth/resend-verification` | resend verification (auth) |
| POST | `/auth/fcm-token` | save device push token (`token` + `provider`) |
| GET/POST | `/contacts` | list / add (max 5) |
| PATCH/DELETE | `/contacts/{id}` | update / remove |
| POST | `/sos/start` | start SOS -> alert, track link, contacts notified |
| POST | `/sos/{id}/location` | stream live location |
| POST | `/sos/{id}/resolve` | mark safe (notifies contacts) |
| GET | `/sos/active` | restore active alert after restart |
| GET | `/sos/history` | past alerts |
| GET | `/sos/{id}` | alert details + trail |
| POST | `/media/upload` | upload evidence (supports `lat`,`lng`) |
| GET/POST | `/incidents` | incident reports (supports GPS coordinates) |
| GET | `/nearby?type=...&lat=&lng=` | `police`, `hospital`, `pharmacy`, `womens_help` |
| GET | `/emergency/numbers` | helpline numbers |
| POST | `/risk/predict` | area risk assessment |
| POST/GET | `/checkins` | safety journal |
| GET | `/route/safe?...` | routes ranked by risk (needs Google key) |
| GET | `/track/{token}` | public live tracking page |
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

### Automated smoke test

```bash
python tests/api_smoke_test.py http://127.0.0.1:8000
```

It registers a throw-away user and checks every endpoint the app uses
(25 checks). Run `schema.sql` first, otherwise the `checkins` checks are skipped.

### App contract test

```bash
python tests/app_contract_test.py http://127.0.0.1:8000
```

Checks that the API answers with exactly the field names the mobile app reads
(15 checks) - it catches a renamed field before it breaks a screen.

---

## 5. Optional services

- **SMS:** fill `TWILIO_SID/TOKEN/FROM`. Trial accounts only send to verified
  numbers (fine for a demo). Without Twilio the phone sends the SMS itself.
- **Push (FCM/Expo):** Firebase Console -> Project Settings -> Service accounts ->
  Generate key. Save as `firebase-service-account.json` (local) or paste the JSON
  into `FIREBASE_CREDENTIALS_JSON` (Render).
  The app registers the **native FCM token** on Android (`fcm:<token>`) and an
  **Expo push token** on iOS (`expo:<token>`); the backend picks the right
  delivery method from that prefix.
- **Google Maps:** set `GOOGLE_MAPS_KEY` to enable `/route/safe` and Google Places
  in `/nearby`. If empty, `/nearby` falls back to free OpenStreetMap data
  (Overpass, with Nominatim as a backup).
- **Email (password reset / verification):** set `SMTP_*` and `APP_URL`. Without SMTP,
  reset/verification links are logged to the server console for development.
- **Admin panel:** grant access via user `role=admin`, `ADMIN_PHONES`, or `ADMIN_TOKEN`.

---

## 6. Deploy on Render

1. Push this folder to GitHub (`.env` is git-ignored).
2. Render -> New -> Web Service -> connect repo.
3. Build command: `pip install -r requirements.txt`
4. Start command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
5. Environment: set `APP_ENV=production`, `SUPABASE_URL`, the server-only
   service-role `SUPABASE_KEY`, a unique `JWT_SECRET` (at least 32 characters),
   `BASE_URL` to your Render URL (e.g. `https://yourapp.onrender.com`), and
   `PYTHON_VERSION=3.11.9`. Run `schema.sql` in the Supabase SQL Editor, or set
   `DATABASE_URL` to let the backend apply it at startup.
6. Commit `risk_model.pkl` after training so it deploys with the code.
7. Set `EXPO_PUBLIC_API_URL` to your Render HTTPS URL when building the mobile
   app; this value is public and must never contain a Supabase key.

Free Render instances sleep after inactivity; open `/` once before your demo to
wake it up.

---

## 7. Notes, limitations & security

- The risk model is trained on **synthetic data** (`train_model.py`): real street
  level crime data is not publicly available, so it is a working prototype, not a crime forecast.
- "Avoid unsafe areas" in safe routing is based on the backend risk score (time/crowd/lighting/model)
  and route ranking when Google Directions data is available.
- **Voice activation:** foreground voice assist is provided in the app UI; continuous background
  voice triggering is limited by Android/iOS platform policies and permissions.
- **Shake detection:** works in the app foreground (global listener). Background motion triggers
  are platform-limited.
- **Flashlight SOS:** implemented as a screen-flash SOS pattern for universal support; hardware
  torch control can be added via `expo-camera`/native build configuration.
- Location is shared only while an alert is active; users can close alerts with "I'm safe".
- Keep `SUPABASE_KEY`, `JWT_SECRET`, SMTP/Twilio/Firebase credentials in environment variables.
  The backend uses the Supabase service role and should never be embedded in the mobile app.
