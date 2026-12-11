/**
 * Runtime server configuration.
 *
 * The backend URL can be changed from inside the app (Profile > Server), so
 * the same build works for a laptop, a LAN address or a deployed server.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

const STORAGE_KEY = "@suraksha/server_url";

/** Normalises user input: trims, strips trailing slashes, adds http:// when missing. */
export function normaliseBaseUrl(raw) {
  let url = String(raw || "").trim().replace(/\/+$/, "");
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  if (!/^https?:\/\/[\w.-]+(:\d+)?(\/.*)?$/i.test(url)) return "";
  return url;
}

function urlHost(url) {
  const value = String(url || "").trim();
  if (!value) return "";
  try {
    const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `http://${value}`;
    return new URL(withScheme).hostname.toLowerCase();
  } catch (e) {
    return "";
  }
}

/** True for a plain-http LAN/localhost URL (as opposed to a deployed https API). */
function isPrivateHttpUrl(url) {
  if (!url || /^https:\/\//i.test(url)) return false;
  const host = urlHost(url);
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

/**
 * Host of the machine serving Metro/Expo (e.g. "192.168.1.7:8081" -> "192.168.1.7").
 * In dev the backend normally runs on that same machine, so this tracks the PC's
 * current LAN IP automatically - unlike a hardcoded IP, which goes stale whenever
 * DHCP reassigns it and then every request hangs until the client timeout fires
 * ("The server took too long to respond") on sign-in.
 */
function devServerHost() {
  const candidates = [
    Constants.expoConfig?.hostUri,
    Constants.expoGoConfig?.debuggerHost,
    Constants.manifest2?.extra?.expoGo?.debuggerHost,
    Constants.manifest2?.extra?.expoClient?.hostUri,
    Constants.manifest?.hostUri,
    Constants.manifest?.debuggerHost,
    Constants.manifest?.developer?.href,
  ];
  for (const c of candidates) {
    const host = urlHost(c);
    if (host) return host;
  }
  return "";
}

/**
 * Default backend URL, used until/unless the user overrides it at runtime
 * (Profile > Backend server, persisted in AsyncStorage - that always wins).
 *
 * Resolution order:
 *   1. EXPO_PUBLIC_API_URL  (safety-app/.env) - unless it is a plain-http LAN
 *      address that no longer matches the machine running Metro, in which case
 *      it is almost certainly a stale IP from an earlier DHCP lease...
 *   2. ...so fall back to http://<Metro host>:8000 (auto-detected, see above)
 *   3. extra.apiUrl         (app.json / app.config.js)
 *   4. http://localhost:8000 (iOS simulator / web on the same machine)
 * A deployed https:// EXPO_PUBLIC_API_URL is always honoured as-is.
 */
function resolveDefaultBaseUrl() {
  const envUrl = normaliseBaseUrl(process.env.EXPO_PUBLIC_API_URL || "");
  const devHost = devServerHost();
  const devUrl = devHost ? `http://${devHost}:8000` : "";
  const extraUrl = normaliseBaseUrl(Constants.expoConfig?.extra?.apiUrl || "");

  if (envUrl && !(devUrl && isPrivateHttpUrl(envUrl) && urlHost(envUrl) !== devHost)) {
    return envUrl;
  }
  return devUrl || envUrl || extraUrl || "http://localhost:8000";
}

export const DEFAULT_BASE_URL = resolveDefaultBaseUrl();

let cachedBaseUrl = DEFAULT_BASE_URL;

/** Synchronous accessor used by the API client on every request. */
export const getBaseUrl = () => cachedBaseUrl;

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
