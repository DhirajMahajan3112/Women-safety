/**
 * Location helpers built on expo-location.
 * All functions degrade gracefully when permission is denied or GPS is off.
 */
import { Linking, Platform } from "react-native";
import * as Location from "expo-location";

export const LOCATION_OPTIONS = {
  accuracy: Location.Accuracy.High,
  maximumAge: 0,
  timeout: 12000,
};

/** Requests foreground permission. Returns true when granted. */
export async function ensureLocationPermission() {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    return status === "granted";
  } catch (e) {
    return false;
  }
}

/** True for the bogus (0, 0) "Null Island" fix some devices report when GPS has no lock. */
function isValidCoordinate(lat, lng) {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01)
  );
}

/** Current position, or null when unavailable. Requests permission when needed. */
export async function getCurrentPosition(options = LOCATION_OPTIONS) {
  const granted = await ensureLocationPermission();
  if (granted) {
    try {
      const pos = await Location.getCurrentPositionAsync(options);
      if (isValidCoordinate(pos.coords.latitude, pos.coords.longitude)) {
        return {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        };
      }
    } catch (e) {
      // Try web fallback below, otherwise return null (never guess a location).
    }
  }
  // Web fallback: browser geolocation API
  const nav = typeof globalThis !== "undefined" ? globalThis.navigator : undefined;
  if (Platform.OS === "web" && nav && nav.geolocation) {
    try {
      const pos = await new Promise((resolve, reject) => {
        nav.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 10000 });
      });
      if (isValidCoordinate(pos.coords.latitude, pos.coords.longitude)) {
        return {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        };
      }
    } catch (e2) {
      return null;
    }
  }
  return null;
}

/** Reverse geocodes to a human readable area label. */
export async function getAreaName(lat, lng) {
  if (lat == null || lng == null) return null;
  try {
    const [place] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (!place) return null;
    return (
      place.district ||
      place.subregion ||
      place.city ||
      place.region ||
      place.name ||
      null
    );
  } catch (e) {
    return null;
  }
}

/**
 * Best-available exact GPS fix for nearby-help searches (#7).
 *
 * Unlike a cached/coarse network position, this asks the device for a fresh
 * satellite/GPS fix (maximumAge: 0) and never invents a fallback coordinate.
 * Returns { lat, lng, accuracy, timestamp } with `accuracy` in metres, or null.
 */
export async function getExactGpsPosition() {
  const granted = await ensureLocationPermission();
  if (!granted) return null;
  const accuracyLevels = [
    Location.Accuracy.BestForNavigation,
    Location.Accuracy.High,
    Location.Accuracy.Balanced,
  ];
  let best = null;
  for (const accuracy of accuracyLevels) {
    try {
      const pos = await Location.getCurrentPositionAsync({ accuracy, maximumAge: 0, timeout: 12000 });
      if (!isValidCoordinate(pos.coords.latitude, pos.coords.longitude)) continue;
      const next = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        timestamp: pos.timestamp,
      };
      if (
        !best ||
        (typeof next.accuracy === "number" &&
          (typeof best.accuracy !== "number" || next.accuracy < best.accuracy))
      ) {
        best = next;
      }
      // Sub-20 m accuracy is exact enough for street-level nearby help.
      if (typeof next.accuracy !== "number" || next.accuracy <= 20) break;
    } catch (e) {
      // Try the next accuracy level, then return the best valid fix (if any).
    }
  }
  return best;
}

/**
 * Subscribes to position updates.
 * Returns an unsubscribe function.
 */
export function watchPosition(onPosition, options = LOCATION_OPTIONS) {
  let subscription;
  try {
    subscription = Location.watchPositionAsync(options, (pos) => {
      onPosition({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        timestamp: pos.timestamp,
      });
    });
  } catch (e) {
    return () => {};
  }
  return () => {
    try {
      if (subscription && typeof subscription.remove === "function") subscription.remove();
    } catch (e) {
      /* ignore */
    }
  };
}

/** Straight line distance in metres between two coordinates. */
export function distanceBetween(a, b) {
  if (!a || !b) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** Opens a location in the native maps app. */
export function openInMaps(lat, lng, label) {
  const q = encodeURIComponent(`${lat},${lng}`);
  const l = label ? `&query_place_id=${encodeURIComponent(label)}` : "";
  const url = `https://www.google.com/maps/search/?api=1&query=${q}${l}`;
  return Linking.openURL(url).catch(() => false);
}
