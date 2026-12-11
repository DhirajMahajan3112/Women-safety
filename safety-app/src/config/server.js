/**
 * Runtime server configuration.
 *
 * The backend URL can be changed from inside the app (Profile > Server), so
 * the same build works for a laptop, a LAN address or a deployed server.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

const STORAGE_KEY = "@suraksha/server_url";

/**
 * Fallback used until a stored value is loaded.
 *
 * Resolution order:
 *   1. EXPO_PUBLIC_API_URL  (safety-app/.env)
 *   2. extra.apiUrl         (app.json / app.config.js)
 *   3. the built-in default
 */
export const DEFAULT_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ||
  Constants.expoConfig?.extra?.apiUrl ||
  "http://10.125.63.179:8000"
).replace(/\/+$/, "");

let cachedBaseUrl = DEFAULT_BASE_URL;

/** Synchronous accessor used by the API client on every request. */
export const getBaseUrl = () => cachedBaseUrl;

/** Normalises user input: trims, strips trailing slashes, adds http:// when missing. */
export function normaliseBaseUrl(raw) {
  let url = String(raw || "").trim().replace(/\/+$/, "");
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  if (!/^https?:\/\/[\w.-]+(:\d+)?(\/.*)?$/i.test(url)) return "";
  return url;
}

/** Loads the persisted server URL into the in-memory cache. */
export async function loadBaseUrl() {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    const url = normaliseBaseUrl(stored || "") || DEFAULT_BASE_URL;
    cachedBaseUrl = url;
    return url;
  } catch (e) {
    cachedBaseUrl = DEFAULT_BASE_URL;
    return cachedBaseUrl;
  }
}

/** Persists a new server URL. Returns the normalised value. */
export async function saveBaseUrl(raw) {
  const url = normaliseBaseUrl(raw);
  if (!url) throw new Error("Enter a valid server address, e.g. http://192.168.1.7:8000");
  cachedBaseUrl = url;
  await AsyncStorage.setItem(STORAGE_KEY, url);
  return url;
}

/** Restores the default (build-time) server URL. */
export async function resetBaseUrl() {
  await AsyncStorage.removeItem(STORAGE_KEY);
  cachedBaseUrl = DEFAULT_BASE_URL;
  return cachedBaseUrl;
}
