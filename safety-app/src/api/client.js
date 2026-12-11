/**
 * HTTP client for the Suraksha API.
 * - injects the auth token
 * - enforces a timeout
 * - normalises backend errors into a single ApiError shape
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getBaseUrl } from "../config/server";

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.name = "ApiError";
    this.status = status || 0;
    this.payload = payload || null;
    this.isNetworkError = status === 0;
  }
}

const DEFAULT_TIMEOUT = 20000;
let onUnauthorized = null;

/** Registered by the auth provider so an expired token logs the user out. */
export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

function buildErrorMessage(status, data) {
  const detail = data && data.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail
      .map((d) => (d && d.msg ? d.msg : JSON.stringify(d)))
      .join(", ");
  }
  if (data && data.message) return data.message;
  const map = {
    400: "That request was not valid.",
    401: "Your session expired. Please sign in again.",
    403: "You do not have access to that.",
    404: "We could not find what you were looking for.",
    409: "That conflicts with something that already exists.",
    413: "That file is too large.",
    500: "Something went wrong on the server.",
    502: "The service is temporarily unreachable.",
    503: "That feature is not configured yet.",
  };
  return map[status] || `Request failed (${status})`;
}

async function request(method, path, { body, headers, timeout, raw, form } = {}) {
  const url = `${getBaseUrl()}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout || DEFAULT_TIMEOUT);

  const finalHeaders = {
    "Content-Type": "application/json",
    // ngrok free plan shows an interstitial unless this header is sent
    "ngrok-skip-browser-warning": "1",
    Accept: "application/json",
    ...(headers || {}),
  };
  if (form) delete finalHeaders["Content-Type"];

  let token = null;
  try {
    token = await getToken();
  } catch (e) {
    /* ignore */
  }
  if (token) finalHeaders.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(url, {
      method,
      headers: finalHeaders,
      body: form ? body : body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    const offline = e && e.name === "AbortError";
    throw new ApiError(
      offline
        ? "The server took too long to respond. Check your connection and try again."
        : "Cannot reach the server. Check the server address in Profile > Server.",
      0
    );
  }
  clearTimeout(timer);

  if (res.status === 401 && onUnauthorized) {
    onUnauthorized();
  }

  if (raw) {
    if (!res.ok) {
      let data = null;
      try {
        data = await res.json();
      } catch (e) {
        /* ignore */
      }
      throw new ApiError(buildErrorMessage(res.status, data), res.status, data);
    }
    return res;
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = text;
    }
  }

  if (!res.ok) {
    throw new ApiError(buildErrorMessage(res.status, data), res.status, data);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Token storage (kept local to avoid a circular import with the auth context)
// ---------------------------------------------------------------------------
let tokenCache = null;

export async function getToken() {
  if (tokenCache !== null) return tokenCache;
  try {
    tokenCache = await AsyncStorage.getItem("@suraksha/token");
  } catch (e) {
    tokenCache = null;
  }
  return tokenCache;
}

export async function setAuthToken(token) {
  tokenCache = token;
  try {
    if (token) await AsyncStorage.setItem("@suraksha/token", token);
    else await AsyncStorage.removeItem("@suraksha/token");
  } catch (e) {
    /* ignore */
  }
}

export const http = {
  get: (path, opts) => request("GET", path, opts),
  post: (path, body, opts) => request("POST", path, { ...opts, body }),
  patch: (path, body, opts) => request("PATCH", path, { ...opts, body }),
  put: (path, body, opts) => request("PUT", path, { ...opts, body }),
  del: (path, opts) => request("DELETE", path, opts),
  upload: (path, formData, opts) => request("POST", path, { ...opts, body: formData, form: true }),
};
