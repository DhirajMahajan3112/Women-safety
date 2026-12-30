/**
 * Google Sign-In helper that works in Expo Go, standalone builds and web.
 *
 * How it works without native Google SDKs (so Expo Go never crashes):
 *  1. We open Google's OAuth 2.0 authorize endpoint with response_type=id_token
 *     and response_mode=form_post in the system auth browser.
 *  2. Google POSTs id_token to the HTTPS/loopback bridge <BACKEND>/auth/google/callback.
 *  3. The bridge replies with an HTTP 302 to our app's `returnUrl` with
 *     #id_token=<jwt> in the URL fragment (never in query or server logs).
 *     A real 302 (not JS window.location) lets Chrome Custom Tabs and
 *     ASWebAuthenticationSession return to exp:// or suraksha:// deep links.
 *  4. The app receives that URL (openAuthSessionAsync, deep link, or web hash),
 *     extracts id_token, and POSTs it to the app's configured backend `/auth/google`
 *     so THAT backend creates its own session JWT in its own database.
 *
 * The Google Web Client ID and redirect URI can be set at build time via
 * EXPO_PUBLIC_* env vars OR at runtime from Sign in > Google sign-in setup
 * (saved in AsyncStorage), so no rebuild is needed.
 */
import { Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as WebBrowser from "expo-web-browser";
import Constants from "expo-constants";
import { DEFAULT_BASE_URL, getBaseUrl } from "../config/server";
import { http } from "../api/client";

try {
  WebBrowser.maybeCompleteAuthSession();
} catch (e) {
  /* web / unsupported environment */
}

const CLIENT_ID_KEY = "@suraksha/google_client_id";
const REDIRECT_URI_KEY = "@suraksha/google_redirect_uri";
// Google requires an HTTPS (or loopback) form_post redirect URI. A plain-http
// LAN backend cannot be one; set EXPO_PUBLIC_GOOGLE_REDIRECT_URI or enter your
// own deployed backend callback URL in Sign in > Google sign-in setup.
const FALLBACK_HTTPS_BRIDGE = "";
const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

let runtimeClientId = "";
let runtimeRedirectUri = "";
let configLoaded = false;

function base64UrlEncode(input) {
  // Pure-JS UTF-8 safe base64url encoder (no btoa dependency in RN Hermes).
  const bytes = [];
  const str = encodeURIComponent(input);
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === "%") {
      bytes.push(parseInt(str.substr(i + 1, 2), 16));
      i += 2;
    } else {
      bytes.push(ch.charCodeAt(0));
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += B64_CHARS[(triplet >> 18) & 63];
    out += B64_CHARS[(triplet >> 12) & 63];
    out += i + 1 < bytes.length ? B64_CHARS[(triplet >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? B64_CHARS[triplet & 63] : "=";
  }
  return out.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function isLoopbackHttp(url) {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(String(url || "").trim());
}

/** Loads runtime overrides saved from the in-app Google setup panel. */
export async function loadGoogleConfig() {
  try {
    const [cid, uri] = await Promise.all([
      AsyncStorage.getItem(CLIENT_ID_KEY),
      AsyncStorage.getItem(REDIRECT_URI_KEY),
    ]);
    runtimeClientId = (cid || "").trim();
    runtimeRedirectUri = (uri || "").trim();
  } catch (e) {
    /* storage unavailable */
  }
  configLoaded = true;
  return { clientId: getGoogleClientId(), redirectUri: getGoogleRedirectUri() };
}

export async function saveGoogleClientId(value) {
  const clientId = String(value || "").trim();
  runtimeClientId = clientId;
  configLoaded = true;
  try {
    if (clientId) await AsyncStorage.setItem(CLIENT_ID_KEY, clientId);
    else await AsyncStorage.removeItem(CLIENT_ID_KEY);
  } catch (e) {
    /* storage unavailable */
  }
  return clientId;
}

export async function saveGoogleRedirectUri(value) {
  const redirectUri = String(value || "").trim();
  runtimeRedirectUri = redirectUri;
  configLoaded = true;
  try {
    if (redirectUri) await AsyncStorage.setItem(REDIRECT_URI_KEY, redirectUri);
    else await AsyncStorage.removeItem(REDIRECT_URI_KEY);
  } catch (e) {
    /* storage unavailable */
  }
  return redirectUri || getGoogleRedirectUri();
}

export async function clearGoogleConfig() {
  runtimeClientId = "";
  runtimeRedirectUri = "";
  configLoaded = true;
  try {
    await AsyncStorage.multiRemove([CLIENT_ID_KEY, REDIRECT_URI_KEY]);
  } catch (e) {
    /* storage unavailable */
  }
}

export function getGoogleClientId() {
  return (
    runtimeClientId ||
    process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ||
    Constants.expoConfig?.extra?.googleClientId ||
    ""
  ).trim();
}

export function getGoogleReturnUrl() {
  if (Platform.OS === "web") {
    const loc = globalThis.location;
    return loc ? `${loc.origin}${loc.pathname}` : "http://localhost:8081/";
  }
  // In Expo Go this is exp://<metro-host>:8081/--/oauthredirect (handled by Expo Go);
  // in standalone builds it is suraksha://oauthredirect.
  try {
    return Linking.createURL("oauthredirect");
  } catch (e) {
    return "suraksha://oauthredirect";
  }
}

export function getGoogleRedirectUri() {
  const explicit = (
    runtimeRedirectUri ||
    process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_URI ||
    Constants.expoConfig?.extra?.googleRedirectUri ||
    ""
  ).trim();
  if (explicit) return explicit;

  const base = getBaseUrl();
  // Google accepts an HTTPS backend callback or a loopback http://localhost callback
  // for Web OAuth clients — use the app's own backend whenever possible so the
  // bridge and /auth/google are guaranteed to be the same server.
  if ((base && base.startsWith("https://")) || isLoopbackHttp(base)) {
    return `${base}/auth/google/callback`;
  }
  if (DEFAULT_BASE_URL && (DEFAULT_BASE_URL.startsWith("https://") || isLoopbackHttp(DEFAULT_BASE_URL))) {
    return `${DEFAULT_BASE_URL}/auth/google/callback`;
  }
  // Local http://LAN backends cannot be a Google form_post redirect URI (needs
  // HTTPS or loopback). Use a deployed HTTPS bridge just to hand id_token back to
  // our app; the app still signs in against its own configured backend.
  return FALLBACK_HTTPS_BRIDGE;
}

export function buildGoogleAuthUrl(nonce) {
  const clientId = getGoogleClientId();
  const redirectUri = getGoogleRedirectUri();
  const returnUrl = getGoogleReturnUrl();
  const state = base64UrlEncode(JSON.stringify({ r: returnUrl, n: nonce || String(Date.now()) }));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "id_token",
    response_mode: "form_post",
    scope: "openid email profile",
    state,
    nonce: nonce || String(Date.now()),
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/** Pulls id_token / google_error out of a redirect URL fragment or query. */
export function extractGoogleResult(rawUrl) {
  const s = String(rawUrl || "");
  if (!s) return null;
  const hashIdx = s.indexOf("#");
  const hash = hashIdx >= 0 ? s.slice(hashIdx + 1) : "";
  const qIdx = s.indexOf("?");
  const query = qIdx >= 0 ? s.slice(qIdx + 1, hashIdx >= 0 ? hashIdx : undefined) : "";

  const readParam = (source, key) => {
    if (!source) return "";
    const re = new RegExp(`(?:^|&)${key}=([^&]*)`);
    const m = source.match(re);
    if (!m) return "";
    try {
      return decodeURIComponent(m[1].replace(/\+/g, " "));
    } catch (e) {
      return m[1];
    }
  };

  const idToken = readParam(hash, "id_token") || readParam(query, "id_token");
  const googleError = readParam(hash, "google_error") || readParam(query, "error");
  if (!idToken && !googleError) return null;
  return { idToken: idToken || null, error: googleError || null };
}

/** Reads and clears #id_token=... from the current browser URL (web flow). */
export function consumeWebHashToken() {
  if (Platform.OS !== "web") return null;
  try {
    const loc = globalThis.location;
    if (!loc || !loc.hash) return null;
    const found = extractGoogleResult(`x://${loc.hash}`);
    if (found && loc.href && globalThis.history?.replaceState) {
      const clean = `${loc.origin}${loc.pathname}${loc.search || ""}`;
      globalThis.history.replaceState({}, "", clean);
    }
    return found;
  } catch (e) {
    return null;
  }
}

/** Setup diagnostics shown in the in-app Google sign-in panel. */
export async function getGoogleSetupInfo() {
  await loadGoogleConfig();
  let server = null;
  try {
    server = await http.get("/auth/google/config");
  } catch (e) {
    server = null;
  }
  return {
    clientId: getGoogleClientId(),
    redirectUri: getGoogleRedirectUri(),
    returnUrl: getGoogleReturnUrl(),
    server,
  };
}

/**
 * Opens Google sign-in and resolves with:
 *   { ok: true, idToken } | { ok: false, reason: "cancelled" } | { ok: false, reason, message }
 */
export async function openGoogleSignIn() {
  if (!configLoaded) await loadGoogleConfig();
  const clientId = getGoogleClientId();
  if (!clientId) {
    return {
      ok: false,
      reason: "no-client-id",
      message:
        "Google Sign-In needs a Google OAuth Web Client ID. Tap 'Google sign-in setup' below to paste it (no rebuild needed), or set EXPO_PUBLIC_GOOGLE_CLIENT_ID in safety-app/.env and GOOGLE_CLIENT_ID on the backend, then restart Expo.",
    };
  }

  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const url = buildGoogleAuthUrl(nonce);
  const returnUrl = getGoogleReturnUrl();
  const redirectUri = getGoogleRedirectUri();

  if (Platform.OS === "web") {
    // Full-page redirect avoids cross-origin popup polling blocks; SignInScreen
    // picks up #id_token=... via consumeWebHashToken() when Google returns.
    globalThis.location.href = url;
    return { ok: true, pendingRedirect: true };
  }

  try {
    const result = await WebBrowser.openAuthSessionAsync(url, returnUrl);
    if (result?.type === "success" && result.url) {
      const parsed = extractGoogleResult(result.url);
      if (parsed?.idToken) return { ok: true, idToken: parsed.idToken };
      if (parsed?.error) {
        return { ok: false, reason: "google-error", message: `Google sign-in error: ${parsed.error}` };
      }
    }
    if (result?.type === "cancel" || result?.type === "dismiss") {
      return { ok: false, reason: "cancelled" };
    }
    return {
      ok: false,
      reason: "no-token",
      message: `Google sign-in did not return a token. Add ${redirectUri} to your Google OAuth client's Authorized redirect URIs, and make sure that URL is running this backend.`,
    };
  } catch (e) {
    return { ok: false, reason: "exception", message: e?.message || "Could not open Google sign-in." };
  }
}
