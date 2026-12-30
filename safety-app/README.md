# Suraksha - Mobile App

The Suraksha app is the mobile front end of the safety platform: one tap, custom
wake phrase or shake raises an alert, shares your live location with your emergency
contacts (SMS via backend gateways + push + manual phone SMS composer), gives a
public tracking link that works in any browser, and offers a manual loud siren.

Built with **Expo SDK 58 (React Native 0.88)** for **Android, iOS and Web**.

---

## 1. Run it

### Run in Expo Go on a physical phone (fixes "not opening in Expo Go")

```bash
cd safety-app
npm install
npm run start:go        # runs `expo start --go` - explicitly targets Expo Go
```

1. Open the URL shown by Metro in Expo Go (scan the QR code with the Expo Go app on
   Android, or the Camera app on iOS).
2. **If Expo Go cannot load the project over LAN** (different Wi-Fi, guest Wi-Fi AP
   isolation, Windows firewall prompt denied Node.js), run tunnel mode instead:
   ```bash
   npx expo start --go --tunnel -c
   ```
3. **Always clear Metro cache (`-c`) after pulling code or editing `.env`.**
   Metro caches `EXPO_PUBLIC_*` environment variables into the bundle; without `-c`
   your phone keeps running the old backend URL or old Google Client ID.
4. Make sure `safety-app/package.json` stays on Expo SDK 58 compatible native module
   versions (`npx expo install --check` verifies them). Do not add native modules
   that are not in Expo Go as static imports - voice recognition is loaded via
   `requireOptionalNativeModule` from `"expo"` so Expo Go never crashes on boot.

### Run with a development build (recommended for exact voice phrase + push + FCM)

Expo Go on Android lacks FCM push and the speech-recognition native binary. A
development build includes both (add `expo-speech-recognition` via
`npx expo install expo-speech-recognition` if you want native on-device speech-to-text
for the exact custom wake phrase):

```bash
npx expo run:android
# or: eas build --profile development -p android
```

### Backend server address

In Expo development, `src/config/server.js` auto-detects the computer running Metro
and uses `http://<PC-LAN-IP>:8000` for the backend when `EXPO_PUBLIC_API_URL` is unset.

- The bundled default API (from `.env` / `app.json`) is
  `https://women-safety-ncfz.onrender.com`.
- To override at build/Metro time, create `safety-app/.env`:
  ```bash
  EXPO_PUBLIC_API_URL=https://your-api.onrender.com
  ```
  then restart Metro with `npx expo start --go -c`.
- To override **at runtime without rebuilding**, use **Profile > Backend server >
  Change** -> `http://<server-LAN-IP>:8000` (or your Render HTTPS URL), or **Reset**
  to restore the default. Never use `localhost` from a physical phone - on the phone
  `localhost` means the phone itself.
- **Sign in** shows the active backend URL at the bottom so you can immediately see
  if you are pointing at the wrong server (a common cause of "password works on one
  device, fails on website"). **Profile** shows whether that backend uses Supabase
  or local JSON storage. Every device that must share accounts must point to the
  **same backend URL** backed by **Supabase** (not ephemeral Render local JSON).

### Checks and web build

```bash
npm run doctor     # expo-doctor compatibility checks
npm run lint       # eslint
npm run check      # undefined-reference + import/export checks + eslint

# Build static web bundle into safety-app/dist (includes bundled siren.wav)
npx expo export --platform web --output-dir dist --clear
```

Serve `dist/` with any static file server (for example `npx serve dist` or Python's
`http.server`) and open it on localhost or your LAN IP.

### What you need on the phone

| Permission | Why | Where it is asked |
|---|---|---|
| Location | Live position, nearby police/hospitals, safe route origin | First press of SOS, Nearby, Safe route |
| Location (background) | Keeps streaming position while the app is minimised during an SOS | Android: "Allow all the time" - iOS: "Always" |
| Microphone (`RECORD_AUDIO`) | Custom wake-phrase Voice SOS (native STT on dev builds; server Whisper STT in Expo Go) | Settings > Voice SOS enable |
| Speech recognition (iOS / dev build) | Exact custom wake-phrase matching where native STT exists | Settings > Voice SOS enable |
| Notifications (`POST_NOTIFICATIONS`) | Local SOS alerts and remote push on supported builds | Profile > Enable push alerts |
| Camera / Photos | Photo evidence on an incident report | Report screen |
| Contacts (optional) | Import trusted contacts from address book | Contacts screen (only when importing) |
| Vibrate | Siren vibration pattern | Manual: Home or Live tracking siren toggle |

**About SMS:** the app does **not** silently send background SMS. Backend SMS is
sent by your configured SMS gateway (Twilio / Fast2SMS / MSG91). The fallback button
**"Send emergency SMS from this phone"** opens the device's Messages composer
pre-filled via `expo-sms` - you (or the user in an emergency) **must tap Send** in
that screen. The OS does not allow an app to bypass that tap for user-initiated SMS.

### Maps

`MapViewCompat` bridges two implementations automatically:

- **Native (`MapViewCompat.native.js`):** `react-native-maps` via `forwardRef` +
  `initialRegion` + `animateToRegion` so the camera updates smoothly when live GPS
  moves instead of snapping or freezing. Works in Expo Go out of the box (Google
  Maps on Android Expo Go, Apple Maps on iOS). For **standalone Android builds**
  set `GOOGLE_MAPS_API_KEY` in `safety-app/.env` (or EAS env); `app.config.js`
  writes it to `android.config.googleMaps.apiKey`.
- **Web (`MapViewCompat.web.js`):** Leaflet 1.9.4 + OpenStreetMap tiles inside a
  memoized `srcDoc` iframe with `postMessage` updates for markers, polylines and
  camera region (no iframe remount flicker). **Works in the browser without a
  Google Maps JavaScript API key**, plus an "Open in Google Maps" button.

### Push notifications

The app registers push tokens from **Profile > Enable push alerts** (and token
refresh listeners). It prefers an Expo push token and falls back to native FCM:

| Platform / build | Token | Stored as | Delivered by |
|---|---|---|---|
| iOS (Expo Go or dev build) / Android dev build with EAS projectId | Expo push token | `expo:<token>` | Expo push service from backend |
| Android dev build with Firebase `google-services.json` | Native FCM token | `fcm:<token>` | `firebase-admin` on the backend |

Notes:

- **Android Expo Go cannot receive remote push notifications** (removed from Expo's
  Android Go binary since SDK 53). That is a platform limitation, not a bug. Local
  notifications and foreground SOS still work. Use `npm run start:go` knowing push
  won't arrive remotely there, or make a development build for push testing.
- Remote push also needs `EAS_PROJECT_ID` (or `expo.extra.eas.projectId`) for Expo
  tokens on standalone builds, and `FIREBASE_CREDENTIALS_JSON` / file on the backend
  to deliver `fcm:` tokens.
- Profile's "Enable push alerts" explains the exact reason if registration fails.

### Google Sign-In

Uses a Web OAuth 2.0 Client ID with `response_type=id_token` and `response_mode=form_post`
via `expo-web-browser` (no native Google SDK needed, so it never crashes Expo Go):

1. Create a **Web application** OAuth client in Google Cloud Console.
2. Open **Sign in > Google sign-in setup** in the app — it shows the exact Web Client ID
   field and the exact **Authorized redirect URI** for your current backend and lets you
   save them on the device without rebuilding.
   - Local `http://localhost:8000` backend: add `http://localhost:8000/auth/google/callback`
     (Google accepts loopback Web redirect URIs).
   - HTTPS / Render backend: add `https://<your-backend>/auth/google/callback`.
   - Local `http://192.168...` LAN backend: set an HTTPS redirect URI override (or use the
     default HTTPS bridge, which must run the updated `main.py`).
3. Set the **same** Web Client ID as `GOOGLE_CLIENT_ID` on the backend, and add the
   redirect URI to Google Cloud Console's **Authorized redirect URIs**.
4. The backend's `/auth/google/callback` replies with an HTTP 302 to
   `exp://.../--/oauthredirect#id_token=...` / `suraksha://oauthredirect#id_token=...`
   (or `https://<web-app>/#id_token=...` on web), which reliably returns to the app.

You can also configure `EXPO_PUBLIC_GOOGLE_CLIENT_ID` and
`EXPO_PUBLIC_GOOGLE_REDIRECT_URI` in `safety-app/.env` and restart Metro with
`npx expo start --go -c`. If no Client ID is configured, tapping Google shows the
in-app setup panel with actionable instructions instead of failing silently.

---

## 2. Screens & safety features

| Screen | What it does |
|---|---|
| **Sign in / Sign up** | Password sign-in with `identifier` (10-digit/+91 phone or mixed-case email), OTP sign-in (`OtpSignInScreen`), Google Sign-In, keyboard types matched to field (`phone-pad`, `email-address`, `number-pad` for OTP), show/hide password, active server hint |
| **Forgot / Reset password** | Sends 6-digit code by SMS (any gateway) and/or email. Shows honest delivery result; shows `dev_code` in non-prod when nothing could be delivered. Reset accepts the 6-digit code **or** a pasted reset URL. Also works on backend HTML pages `/reset-password`, `/login`, `/verify-email` |
| **Home** | SOS button with 5s cancel countdown (navigates to Home so Cancel is visible from anywhere), shake-to-SOS (foreground), siren toggle, risk, quick actions, safety tools (siren, screen flash SOS, voice SOS status), helplines |
| **Live tracking** | Live map/trail (smooth camera updates), share/copy link, honest SMS/push delivery banner ("Delivered SMS to X of Y contacts" vs "SMS not sent - tap below"), **Send emergency SMS from this phone** button, siren toggle, per-contact Call/SMS buttons, one-tap Call 112, "I'm safe" (stops siren and reports safety SMS count) |
| **Nearby help** | Categories: police, hospital, pharmacy, women's help, safe place; radius chips; map markers + list; source badge (`Google` / `OpenStreetMap`) + verified label; strict backend matching prevents false suggestions; Call button only shown when a real phone number exists; Directions opens Google Maps directions URL; **112 / 1091 / 100 / 108 / 101 helplines always visible** even on network error or empty results, and app distinguishes "service unreachable" from "0 places found" |
| **Safety check** | Risk assessment (crowd, lighting, time) with advice |
| **Safe route** | Search destination by place name (via `/geocode` Nominatim + suggestions), "Nearest police/hospital" shortcuts, or typed `lat,lng`; draws selectable route polylines on the map; provider label (`Google` / `OpenStreetMap OSRM` / `Direct estimate`) and clear badge when a route is a straight-line estimate. **No Google key required** (OSRM fallback -> fast-fail direct estimate) |
| **Fake call** | Schedule a simulated incoming call (custom caller/timer) |
| **History** | Past alerts and incident reports |
| **Report** | Incident report with photo evidence and GPS coordinates |
| **Profile** | Account, medical/emergency info, contacts, settings, push, backend server URL + DB mode |
| **Settings** | Dark/light mode, language, notifications/privacy, **Voice SOS card**: enable/disable switch, custom wake phrase input (auto-saves on blur/debounce), sensitivity chips (Low/Medium/High), live capability & status box (engine, listening state, `Last heard` transcript, errors), and **"Test SOS countdown now"** button |
| **Admin** (role-based) | Analytics, user list, incident review (backend-protected) |
| **Help** | Helplines and safety tips |

### Voice SOS (custom wake phrase)

- Enable **Settings > Voice SOS** and type any phrase you like (default `"help suraksha"`).
- **Web (Chrome/Edge)** uses the browser `SpeechRecognition` API with fuzzy phrase
  matching against your custom phrase.
- **Native dev builds** use `expo-speech-recognition` *if installed in that build*
  (resolved dynamically with `requireOptionalNativeModule` - never statically
  imported, so Expo Go cannot crash on missing native code).
- **Expo Go (Android/iOS)** uses **server-side Whisper recognition** (`serverstt`)
  because Expo Go does not bundle the native `ExpoSpeechRecognition` binary. The app
  captures live PCM via `expo-audio` `AudioStream`, segments speech with energy-VAD
  (sensitivity = voice detection sensitivity), encodes a 16 kHz mono WAV in JS and
  POSTs base64 audio + your custom phrase to the backend's authenticated
  `POST /voice/transcribe` endpoint (`faster-whisper`, or Groq/OpenAI Whisper when
  keys are set). Only a real match of **your customized phrase** triggers SOS — not
  general noise or shouting. Watch **Settings > Voice SOS > Last heard** to see the
  live transcript of what the recognizer heard.
  - **Important:** the backend URL on your phone must point to the updated backend.
    If `EXPO_PUBLIC_API_URL` points to an older Render deployment you will get a clear
    404 message. Either redeploy Render with this repo's `requirements.txt` (and
    optionally `GROQ_API_KEY` for fast cloud Whisper, or `VOICE_STT_MODEL=tiny`) or run
    locally on your PC (`venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000`)
    and set **Profile > Backend server** to `http://<PC-LAN-IP>:8000` on the same Wi-Fi.
- Any trigger calls `beginCountdown("voice")` -> 5-second on-screen countdown with
  Cancel -> `startSOS("voice")`. Mic permission and foreground activity are required;
  there is a 20s cooldown and voice listening pauses during an active SOS.

### Siren

`src/utils/safetyTools.js` plays the bundled `assets/siren.wav` on loop at full
volume using `expo-audio` (`playsInSilentMode: true`, `shouldPlayInBackground: false`,
`interruptionMode: "doNotMix"`) plus vibration, with a WebAudio oscillator fallback
on web. The siren is manual and foreground-only: it starts only when the user taps
Siren on Home or Sound siren on Live tracking while the app/tab is in the foreground.
It never auto-starts with SOS and never plays in the background — leaving the
foreground (`AppState` background/inactive or web `visibilitychange`/`pagehide`)
stops it immediately, and `app.config.js` disables `expo-audio` background playback
(`enableBackgroundPlayback: false`). Stopping pauses, clears lock-screen controls,
and removes/releases the player so nothing can resume it later. Subscribers
(`subscribeSiren`) receive the current state immediately and on every change, keeping
Home and Live Tracking toggles in sync. Also stops on "I'm safe", siren toggle off,
sign-out, or Fast Refresh.

---

## 3. Project layout

```
safety-app/
├── App.js                     # entry point
├── app.json                   # Expo config (permissions, plugins, scheme suraksha)
├── app.config.js              # dynamic config (Google Maps key, Google OAuth client/redirect, EAS project id)
├── eslint.config.js           # ESLint 9 flat config
├── index.js                   # root registration
├── assets/                    # icon, splash, fonts, bundled siren.wav
└── src/
    ├── api/
    │   ├── client.js          # fetch wrapper: token, 30s timeout, scoped 401 handling (never logs you out on public/endpoint errors)
    │   └── endpoints.js       # one function per backend endpoint
    ├── components/
    │   ├── MapViewCompat.*    # native react-native-maps bridge + web Leaflet iframe
    │   ├── VoiceActivationListener.js  # global voice trigger listener
    │   └── GlobalSafetyListener.js     # shake-to-SOS foreground listener
    ├── config/server.js       # runtime backend URL (changeable in-app)
    ├── context/
    │   ├── AuthContext.js     # session + user cache (only wipes cache on real 401)
    │   ├── AlertContext.js    # SOS countdown/lifecycle, GPS fallback, siren, notify summary, manual SMS composer
    │   ├── SettingsContext.js # settings incl. voiceActivationEnabled, voiceWakePhrase, voiceSensitivity
    │   └── ToastContext.js    # in-app notifications
    ├── navigation/            # RootNavigator (deep-link linking + navigationRef), AppNavigator
    ├── screens/               # one folder per feature
    ├── theme/                 # colours, type, spacing, radii, shadows
    └── utils/                 # location, backgroundLocation, formatting, push, safetyTools, voiceActivation, googleAuth
```

### How an SOS travels

1. The user taps **SOS**, shakes the phone, or says the custom wake phrase (5-second
   cancellable countdown first; countdown navigates to Home so Cancel is visible).
2. `AlertContext` reads GPS best-effort. If GPS is slow/denied it falls back to the
   last known position, and if none exists uses `(0, 0)` **with an honest
   `location_warning`** so SOS never silently fails to start.
3. `POST /sos/start` creates (or reuses an already-active) alert on the server and
   calls `notify_contacts`:
   - Server-side SMS via Twilio -> Fast2SMS -> MSG91 to all valid contact numbers
     (skipping internal `+g...` Google placeholder phones).
   - Push notifications to contacts who also use Suraksha (`expo:` / `fcm:` tokens).
   - Tracking link and Maps link included when real coordinates exist; `(0,0)` omits
     the map pin and appends `(GPS locating...)`. Later live location updates stream to
     `POST /sos/{id}/location` and appear on `/track/{token}`.
4. The app returns to the user the **real `notify` counts** and navigates to
   **Live tracking** once per alert. The siren does **not** start automatically;
   it can be turned on manually from Live tracking or Home.
5. If `notify.sms_sent` is less than the contact count, Live Tracking explains why
   (from `notify.detail`) and shows **"Send emergency SMS from this phone"** so the
   user can send via their own carrier Messages app (tapping Send in Messages).
6. Position streams every few seconds in foreground (plus background location task
   `suraksha-background-location` when allowed).
7. "I'm safe" stops the siren, resolves the alert, notifies contacts (`notify_safe`),
   and reports how many safety SMS/push messages went out.

---

## 4. Build a release

```bash
npx expo prebuild          # generates the android/ and ios/ folders
npx expo run:android       # local debug build
eas build -p android --profile production
```

Before building, set the production server address in `safety-app/.env`
(`EXPO_PUBLIC_API_URL=https://your-api.onrender.com`) or `app.json`
(`extra.apiUrl`), and `GOOGLE_MAPS_API_KEY` for standalone Android map tiles.
You can also change the server address later from **Profile > Backend server > Change**.
