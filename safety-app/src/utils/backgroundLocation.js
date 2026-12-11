/**
 * Background location tracking.
 *
 * While an SOS alert is active the position has to keep streaming even when the
 * app is in the background or the screen is locked (native only). On web this
 * module becomes a safe no-op.
 */
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { DEFAULT_BASE_URL, normaliseBaseUrl } from "../config/server";

let TaskManager = null;
if (Platform.OS !== "web") {
  try {
    TaskManager = require("expo-task-manager");
  } catch (e) {
    TaskManager = null;
  }
}

export const LOCATION_TASK_NAME = "suraksha-background-location";

const TOKEN_KEY = "@suraksha/token";
const SERVER_KEY = "@suraksha/server_url";
const ALERT_KEY = "@suraksha/active_alert_id";

/** Reads the server URL the user configured in the app. */
async function currentBaseUrl() {
  try {
    const stored = await AsyncStorage.getItem(SERVER_KEY);
    return normaliseBaseUrl(stored || "") || DEFAULT_BASE_URL;
  } catch (e) {
    return DEFAULT_BASE_URL;
  }
}

/**
 * The background task itself (native). Registered at import time when supported.
 */
if (Platform.OS !== "web" && TaskManager && typeof TaskManager.defineTask === "function") {
  try {
    TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
      if (error) return;
      const locations = data?.locations;
      if (!locations || !locations.length) return;

      try {
        const [alertId, token] = await Promise.all([
          AsyncStorage.getItem(ALERT_KEY),
          AsyncStorage.getItem(TOKEN_KEY),
        ]);
        if (!alertId || !token) return;

        const base = await currentBaseUrl();
        const coords = locations[0].coords;
        await fetch(`${base}/sos/${alertId}/location`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ lat: coords.latitude, lng: coords.longitude }),
        });
      } catch (e) {
        /* the next location update retries */
      }
    });
  } catch (e) {
    /* background tasks unavailable (e.g. web) */
  }
}

/** True when the OS reports that background updates are already running. */
export async function isBackgroundLocationActive() {
  if (Platform.OS === "web") return false;
  try {
    return await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
  } catch (e) {
    return false;
  }
}

/**
 * Asks for the "always" / "allow all the time" location permission.
 * Returns "granted" | "denied" | "unavailable".
 */
export async function ensureBackgroundLocationPermission() {
  if (Platform.OS === "web") return "unavailable";
  try {
    const current = await Location.getBackgroundPermissionsAsync();
    if (current.status === "granted") return "granted";

    const requested = await Location.requestBackgroundPermissionsAsync();
    if (requested.status === "granted") return "granted";
    return requested.status === "denied" ? "denied" : "unavailable";
  } catch (e) {
    return "unavailable";
  }
}

/**
 * Starts streaming the position to the backend in the background.
 * Returns true when the updates are running.
 */
export async function startBackgroundLocation(alertId, { intervalMs = 8000 } = {}) {
  if (Platform.OS === "web") return false; // web: foreground/timer streaming only
  if (!alertId) return false;
  try {
    await AsyncStorage.setItem(ALERT_KEY, alertId);

    if (await isBackgroundLocationActive()) return true;

    const permission = await ensureBackgroundLocationPermission();
    if (permission !== "granted") {
      console.warn(
        "Background location permission not granted - the position is only shared while the app is open."
      );
      return false;
    }

    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: intervalMs,
      distanceInterval: 0,
      showsBackgroundLocationIndicator: true,
      deferredUpdatesDistance: 0,
      deferredUpdatesInterval: intervalMs,
      foregroundService: {
        notificationTitle: "Suraksha is sharing your location",
        notificationBody: "Your emergency contacts can see where you are.",
        notificationColor: "#4F46E5",
      },
    });
    return true;
  } catch (e) {
    console.warn("Background location could not be started:", e?.message || e);
    return false;
  }
}

/** Stops the background updates and forgets the alert id. */
export async function stopBackgroundLocation() {
  try {
    await AsyncStorage.removeItem(ALERT_KEY);
    if (Platform.OS !== "web" && (await isBackgroundLocationActive())) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
    }
    return true;
  } catch (e) {
    return false;
  }
}
