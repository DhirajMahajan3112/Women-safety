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

  if (projectId) {
    expo.extra = {
      ...expo.extra,
      eas: { ...(expo.extra && expo.extra.eas), projectId },
    };
  }

  return expo;
};
