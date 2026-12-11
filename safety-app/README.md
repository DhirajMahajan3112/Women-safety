# Suraksha - Mobile App

The Suraksha app is the mobile front end of the safety platform: one tap raises an
alert, shares your live location with your emergency contacts and gives a public
tracking link that works in any browser.

Built with **Expo SDK 58 (React Native 0.88)** for **Android and iOS**.

---

## 1. Run it

```bash
cd safety-app
npm install
npm start          # then press "a" for Android or "i" for iOS
```

In Expo development, the app detects the computer running Metro and uses its
LAN address for the backend automatically. For a different backend, set the
address from **Profile > Backend server > Change** -> `http://<server-LAN-IP>:8000`.
Use **Reset** there to restore the detected/default address. Never use
`localhost` from a physical phone - the phone cannot reach your computer that way.

Prefer a build-time default? Create `safety-app/.env`:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.7:8000
```

For a deployed app, set this to the shared backend's HTTPS URL (for example
`https://yourapp.onrender.com`) before building. All devices must use the same
backend URL; the backend then reads and writes users in the shared Supabase
database. Do not put Supabase credentials in this file.

`app.json` also has a fallback (`expo.extra.apiUrl`) which `app.config.js` keeps
in sync, so you can change the default in one place.

### Checks

```bash
npm run doctor     # expo-doctor: 20/20 checks
npm run lint       # eslint
npm run check      # static checks + lint
```

### What you need on the phone

| Permission | Why | Where it is asked |
|---|---|---|
| Location | Live position, nearby police/hospitals, safe route | First press of SOS, or on app start |
| Location (background) | Keeps streaming the position while the app is minimised | Android: "Allow all the time" - iOS: "Always" |
| SMS | Fallback message when there is no data connection | When an alert is raised |
| Phone/Call | One-tap emergency calling (user-initiated) | SOS/live alert/helplines |
| Notifications | Warn contacts who also use the app | Profile > Enable push alerts |
| Camera / Photos | Photo evidence on an incident report | Report screen |
| Microphone* | Optional voice command support (platform-dependent) | Voice SOS prompt (foreground) |

\* Voice activation works as a foreground assist; continuous background voice triggering is limited by OS/platform policies.

### Maps

`react-native-maps` works out of the box in Expo Go. For a standalone Android
build add your Google Maps key - `app.config.js` picks it up from the
environment, so nothing else has to change:

```bash
# .env in safety-app/ or in the shell that runs `eas build`
GOOGLE_MAPS_API_KEY=your_key
```

It is then written to `android.config.googleMaps.apiKey`.

### Push notifications

The app registers the push token from **Profile > Enable push alerts**:

| Platform | Token | Stored as | Delivered by |
|---|---|---|---|
| Android | native FCM token | `fcm:<token>` | `firebase-admin` on the backend |
| iOS | Expo push token | `expo:<token>` | the Expo push service |

The backend picks the delivery method from that prefix, so one database column
is enough.

Requirements:

- **Android** needs a development build with a Firebase project
  (`google-services.json` + `firebase-admin` credentials on the server).
  `Profile > Enable push alerts` explains the exact reason if it cannot work.
- **iOS** needs an EAS project id. Put it in the environment and `app.config.js`
  writes it to `expo.extra.eas.projectId`:

  ```bash
  EAS_PROJECT_ID=your-eas-project-uuid
  ```

- Expo Go cannot receive remote push on Android - that is expected, not a bug.

---

## 2. Screens

| Screen | What it does |
|---|---|
| **Sign in / Sign up** | Phone + password authentication, stored securely on the device |
| **Forgot / Reset password** | Secure token-based reset flow (email/SMS when configured) |
| **Home** | SOS button with 5s cancel countdown, shake-to-SOS (foreground), risk, quick actions, safety tools (siren, screen flash SOS, voice prompt), helplines |
| **Live tracking** | Live map/trail, share/copy link, one-tap call to 112, "I'm safe" |
| **Nearby** | Police stations, hospitals, women's help centers, pharmacies with call/directions |
| **Safety check** | Risk assessment (crowd, lighting, time) with advice |
| **Safe route** | Routes ranked by risk (needs `GOOGLE_MAPS_KEY`; avoids higher-risk routes when data available) |
| **Fake call** | Schedule a simulated incoming call (custom caller/timer) |
| **History** | Past alerts and incident reports |
| **Report** | Incident report with photo evidence and GPS coordinates |
| **Profile** | Account, medical/emergency info, contacts, settings, push, server |
| **Settings** | Dark/light mode, language preference, notification and privacy settings |
| **Admin** (role-based) | Analytics, user list, incident review (backend-protected) |
| **Help** | Helplines and safety tips |

---

## 3. Project layout

```
safety-app/
├── App.js                     # entry point
├── app.json                   # Expo config (permissions, plugins, bundle ids)
├── app.config.js              # dynamic config (Google Maps key, EAS project id)
├── eslint.config.js           # ESLint 9 flat config
├── index.js                   # root registration
├── assets/                    # icon, splash, adaptive icon
└── src/
    ├── api/
    │   ├── client.js          # fetch wrapper: token, timeout, error normalisation
    │   └── endpoints.js       # one function per backend endpoint
    ├── components/            # Button, Card, Input, Badge, SosButton, Toast, ...
    ├── config/server.js       # runtime backend URL (changeable in-app)
    ├── context/
    │   ├── AuthContext.js     # session + user
    │   ├── AlertContext.js    # SOS lifecycle, live location streaming, SMS fallback
    │   └── ToastContext.js    # in-app notifications
    ├── hooks/                 # useApi, useTicker
    ├── navigation/            # Root (auth) -> App (tabs + stack)
    ├── screens/               # one folder per feature
    ├── theme/                 # colours, type, spacing, radii, shadows
    └── utils/                 # location, backgroundLocation, formatting, push, ...
```

### How an SOS travels

1. The user taps **SOS** (or shakes the phone three times).
2. A 5 second countdown starts so an accidental tap cannot send an alert.
3. `AlertContext` reads the GPS position and calls `POST /sos/start`.
4. The backend stores the alert, creates a public tracking token and notifies the
   contacts by SMS and push.
5. The app streams the position every 8 seconds to `POST /sos/{id}/location`.
   Foreground updates use a timer, and `expo-location`'s background task
   (`suraksha-background-location`) keeps the stream alive when the app is
   minimised or the screen is locked.
6. The phone also sends a plain SMS with the tracking link, so the alert still
   reaches people when the data connection is down.
7. "I'm safe" resolves the alert and tells the contacts the situation is over.

---

## 4. Build a release

```bash
npx expo prebuild          # generates the android/ and ios/ folders
npx expo run:android       # local debug build
eas build -p android --profile production
```

Before building, set the production server address in `app.json`:

```json
"extra": { "apiUrl": "https://your-api.onrender.com" }
```

or simply change it once from the app after installing.
