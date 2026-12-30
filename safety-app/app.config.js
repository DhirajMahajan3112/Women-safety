/**
 * Dynamic Expo config.
 *
 * `app.json` stays the single source of truth for everything that does not
 * depend on the environment.  This file only injects the values that change per
 * machine / per build, read from the environment:
 *
 *   GOOGLE_MAPS_API_KEY  -> android.config.googleMaps.apiKey
 *                            (react-native-maps needs it in a standalone
 *                             Android build; Expo Go ships its own key)
 *   GOOGLE_CLIENT_ID / EXPO_PUBLIC_GOOGLE_CLIENT_ID -> extra.googleClientId
 *                            (OAuth 2.0 client ID used for Google sign-in)
 *   EAS_PROJECT_ID       -> extra.eas.projectId
 *                            (needed to create an Expo push token on iOS)
 *
 * Both are optional - without them the app still runs in Expo Go, it only
 * loses the Google map tiles and the push registration.
 *
 * The `config` argument is the static `expo` object from app.json, so this
 * file must spread it instead of replacing it.
 */
module.exports = ({ config }) => {
  const expo = { ...config };

  const googleMapsKey =
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ||
    "";

  const googleClientId =
    process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ||
    process.env.GOOGLE_CLIENT_ID ||
    "";

  const projectId =
    process.env.EAS_PROJECT_ID ||
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID ||
    "";

  if (googleMapsKey) {
    expo.android = {
      ...expo.android,
      config: {
        ...(expo.android && expo.android.config),
        googleMaps: { apiKey: googleMapsKey },
      },
    };
  }

  expo.extra = {
    ...(expo.extra || {}),
    ...(googleMapsKey ? { googleMapsApiKey: googleMapsKey } : {}),
    ...(googleClientId ? { googleClientId } : {}),
    ...(projectId
      ? { eas: { ...((expo.extra && expo.extra.eas) || {}), projectId } }
      : {}),
  };

  const plugins = Array.isArray(expo.plugins) ? [...expo.plugins] : [];
  const hasPlugin = (name) =>
    plugins.some((entry) => (Array.isArray(entry) ? entry[0] : entry) === name);

  for (const p of ["expo-asset", "expo-web-browser"]) {
    if (!hasPlugin(p)) plugins.push(p);
  }
  if (!hasPlugin("expo-audio")) {
    // Audio is foreground-only (siren is manual and stops on backgrounding):
    // do not opt into iOS background audio mode or Android's mediaPlayback
    // foreground service / lock-screen playback controls.
    plugins.push([
      "expo-audio",
      {
        enableBackgroundPlayback: false,
        enableBackgroundRecording: false,
      },
    ]);
  }

  // Native speech-to-text powers exact custom wake-phrase matching in
  // development/production builds. Expo Go cannot load custom native modules,
  // so it uses server-side Whisper recognition via POST /voice/transcribe.
  if (!hasPlugin("expo-speech-recognition")) {
    plugins.push([
      "expo-speech-recognition",
      {
        microphonePermission:
          "Suraksha uses the microphone when you turn on Voice SOS to listen for your chosen wake phrase.",
        speechRecognitionPermission:
          "Suraksha uses speech recognition to detect your custom voice activation phrase for SOS.",
      },
    ]);
  }
  expo.plugins = plugins;

  const googleRedirectUri =
    process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_URI ||
    process.env.GOOGLE_REDIRECT_URI ||
    "";

  expo.extra = {
    ...expo.extra,
    ...(googleRedirectUri ? { googleRedirectUri } : {}),
  };

  // Record audio permission is needed for optional voice activation features.
  const androidPerms = Array.isArray(expo.android?.permissions) ? [...expo.android.permissions] : [];
  if (!androidPerms.includes("RECORD_AUDIO")) androidPerms.push("RECORD_AUDIO");
  expo.android = { ...(expo.android || {}), permissions: androidPerms };

  return expo;
};
