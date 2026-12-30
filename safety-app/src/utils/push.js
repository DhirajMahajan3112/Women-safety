/**
 * Push notification registration.
 *
 * Tokens are stored on the backend as "<provider>:<token>":
 *   Android dev/standalone build -> "expo:ExponentPushToken[...]" (preferred, works
 *                                  via Expo's push service without google-services.json)
 *                                  or "fcm:APA91b..." when no EAS project id is set
 *   iOS                          -> "expo:ExponentPushToken[...]"
 *
 * Note: Expo Go on Android cannot receive remote FCM notifications (Expo SDK 53+
 * restriction) — SMS + in-app alerts still work there.
 */
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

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

const CHANNEL_ID = "default";
// AndroidImportance.MAX = 7, AndroidNotificationVisibility.PUBLIC = 1
// (numeric literals avoid TS namespace re-export resolution quirks).
const IMPORTANCE_MAX = 7;
const VISIBILITY_PUBLIC = 1;

const PLACEHOLDER_PROJECT_IDS = new Set([
  "00000000-0000-0000-0000-000000000000",
]);

export function getProjectId() {
  const id =
    Constants.easConfig?.projectId ||
    Constants.expoConfig?.extra?.eas?.projectId ||
    Constants.expoConfig?.extra?.projectId ||
    "";
  if (!id || PLACEHOLDER_PROJECT_IDS.has(id)) return null;
  return id;
}

export function isExpoGo() {
  return Constants.appOwnership === "expo";
}

export const PUSH_REASONS = {
  "expo-go-android":
    "Expo Go on Android cannot receive remote push notifications (Google/Expo restriction). Emergency SMS and live tracking links still work — install a development build (eas build --profile development) for push alerts.",
  denied: "Notification permission was declined. Enable it in the system settings.",
  "no-project-id":
    "This project is not linked to an EAS project yet, so an Expo push token cannot be created. Set extra.eas.projectId in app config.",
  "no-token": "The device did not return a push token.",
  error: "Push registration failed on this device.",
  web: "Push notifications work in the Android and iOS apps. On web, emergency SMS and live links still protect you.",
};

async function ensureAndroidChannel() {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Safety alerts",
      importance: IMPORTANCE_MAX,
      sound: "default",
      vibrationPattern: [0, 250, 150, 250, 150, 250],
      lockscreenVisibility: VISIBILITY_PUBLIC,
      bypassDnd: true,
    });
  } catch (e) {
    /* older Android / emulator */
  }
}

export async function registerForPushNotifications() {
  try {
    if (Platform.OS === "web") {
      return { ok: false, reason: "web" };
    }
    await ensureAndroidChannel();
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

    const projectId = getProjectId();

    // Prefer Expo push tokens (backend relays via Expo push service for both platforms).
    if (projectId) {
      try {
        const expo = await Notifications.getExpoPushTokenAsync({ projectId });
        if (expo?.data) return { ok: true, token: expo.data, provider: "expo" };
      } catch (e) {
        /* fall through to native FCM token below */
      }
    }

    if (Platform.OS === "android") {
      const device = await Notifications.getDevicePushTokenAsync();
      const raw = typeof device?.data === "string" ? device.data : "";
      if (!raw) return { ok: false, reason: "no-token" };
      return { ok: true, token: raw.replace(/^fcm:/, ""), provider: "fcm" };
    }

    return { ok: false, reason: projectId ? "no-token" : "no-project-id" };
  } catch (e) {
    return { ok: false, reason: "error", error: e?.message || String(e) };
  }
}

/** Local in-app/system notification (SOS confirmations, status updates). */
export async function notifyLocal(title, body, data = {}) {
  try {
    if (Platform.OS === "web") return;
    await ensureAndroidChannel();
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: "default",
        priority: Notifications.AndroidNotificationPriority.MAX,
      },
      trigger: Platform.OS === "android" ? { channelId: CHANNEL_ID } : null,
    });
  } catch (e) {
    /* ignore */
  }
}

export default registerForPushNotifications;
