/**
 * Push notification registration.
 *
 * Two kinds of token exist and the backend understands both, so the token is
 * always stored as "<provider>:<token>":
 *
 *   Android -> native FCM token  -> "fcm:APA91b..."   (sent with firebase-admin)
 *   iOS     -> Expo push token   -> "expo:ExponentPushToken[...]"
 *
 * The notification handler is registered at module scope (Expo requires it to
 * be set as early as possible, otherwise foreground notifications are dropped).
 * Every failure is swallowed and reported as a reason instead of throwing, so a
 * missing Firebase / EAS setup can never crash the app.
 */
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

// Foreground notifications: show the banner and play the sound.
// Wrapped for web/unsupported environments.
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (e) {
  /* notifications handler not available */
}

/** Placeholder ids that ship in template app.json files - they are not usable. */
const PLACEHOLDER_PROJECT_IDS = new Set([
  "00000000-0000-0000-0000-000000000000",
]);

/** The EAS project id, or null when the project has not been linked yet. */
export function getProjectId() {
  const id =
    Constants.easConfig?.projectId ||
    Constants.expoConfig?.extra?.eas?.projectId ||
    Constants.expoConfig?.extra?.projectId ||
    "";
  if (!id || PLACEHOLDER_PROJECT_IDS.has(id)) return null;
  return id;
}

/** True when the app runs inside Expo Go (which cannot receive remote push on Android). */
export function isExpoGo() {
  return Constants.appOwnership === "expo";
}

/** Human readable explanation for every possible failure. */
export const PUSH_REASONS = {
  "expo-go-android":
    "Expo Go cannot receive remote push on Android. Use a development build to enable push alerts.",
  denied: "Notification permission was declined. Enable it in the system settings.",
  "no-project-id":
    "This project is not linked to an EAS project yet, so no push token can be created.",
  "no-token": "The device did not return a push token.",
  error: "Push registration failed on this device.",
};

/**
 * Registers for push notifications.
 * Returns `{ ok: true, token, provider }` or `{ ok: false, reason, error? }`.
 */
export async function registerForPushNotifications() {
  try {
    if (Platform.OS === "web") {
      return { ok: false, reason: "Push notifications on web require additional setup; use the mobile app for SOS push alerts." };
    }
    if (isExpoGo() && Platform.OS === "android") {
      return { ok: false, reason: "expo-go-android" };
    }

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== "granted") {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== "granted") {
      return { ok: false, reason: "denied" };
    }

    if (Platform.OS === "android") {
      // The native FCM registration token - this is what firebase-admin expects.
      const device = await Notifications.getDevicePushTokenAsync();
      const raw = typeof device?.data === "string" ? device.data : "";
      if (!raw) return { ok: false, reason: "no-token" };
      return { ok: true, token: raw.replace(/^fcm:/, ""), provider: "fcm" };
    }

    // iOS: an Expo push token is the one the backend can deliver.
    const projectId = getProjectId();
    if (!projectId) return { ok: false, reason: "no-project-id" };
    const expo = await Notifications.getExpoPushTokenAsync({ projectId });
    if (!expo?.data) return { ok: false, reason: "no-token" };
    return { ok: true, token: expo.data, provider: "expo" };
  } catch (e) {
    return { ok: false, reason: "error", error: e?.message || String(e) };
  }
}

/** Local in-app/system notification (SOS confirmations, status updates). */
export async function notifyLocal(title, body, data = {}) {
  try {
    if (Platform.OS === "web") return;
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data, sound: true },
      trigger: null, // immediate
    });
  } catch (e) {
    /* ignore */
  }
}

export default registerForPushNotifications;
