/**
 * Typed wrappers around every backend endpoint.
 * Screens never build URLs by hand - they call these.
 */
import { http } from "./client";

export const authApi = {
  register: (payload) => http.post("/auth/register", payload),
  login: (payload) => http.post("/auth/login", payload),
  me: () => http.get("/auth/me"),
  updateProfile: (payload) => http.patch("/auth/profile", payload),
  uploadProfilePhoto: (file) => {
    const form = new FormData();
    form.append("file", { uri: file.uri, name: file.fileName || "profile.jpg", type: file.mimeType || "image/jpeg" });
    return http.upload("/auth/profile/photo", form);
  },
  saveFcmToken: (token, provider) => http.post("/auth/fcm-token", { token, provider }),
  changePassword: (currentPassword, newPassword) =>
    http.post("/auth/change-password", { current_password: currentPassword, new_password: newPassword }),
  forgotPassword: (payload) => {
    if (typeof payload === "string") {
      return http.post("/auth/forgot-password", payload.includes("@") ? { email: payload } : { phone: payload });
    }
    return http.post("/auth/forgot-password", payload);
  },
  resetPassword: (tokenOrPayload, newPassword) => {
    if (tokenOrPayload && typeof tokenOrPayload === "object") {
      const p = { ...tokenOrPayload };
      if (!p.new_password && p.newPassword) {
        p.new_password = p.newPassword;
        delete p.newPassword;
      }
      return http.post("/auth/reset-password", p);
    }
    return http.post("/auth/reset-password", { token: tokenOrPayload, new_password: newPassword });
  },
  verifyEmail: (token) => http.post("/auth/verify-email", { token }),
  resendVerification: () => http.post("/auth/resend-verification"),
  requestOtp: (phone, email) =>
    http.post("/auth/otp/request", email ? { phone, email } : { phone }),
  verifyOtp: (payload) => http.post("/auth/otp/verify", payload),
  googleSignIn: (idTokenOrPayload, name) => {
    if (idTokenOrPayload && typeof idTokenOrPayload === "object") {
      return http.post("/auth/google", idTokenOrPayload);
    }
    return http.post("/auth/google", { id_token: idTokenOrPayload, name });
  },
};

export const contactsApi = {
  list: () => http.get("/contacts"),
  add: (payload) => http.post("/contacts", payload),
  import: (contacts) => http.post("/contacts/import", { contacts }),
  update: (id, payload) => http.patch(`/contacts/${id}`, payload),
  remove: (id) => http.del(`/contacts/${id}`),
};

export const sosApi = {
  start: (lat, lng, triggerType = "button") =>
    http.post("/sos/start", { lat, lng, trigger_type: triggerType }),
  updateLocation: (alertId, lat, lng) =>
    http.post(`/sos/${alertId}/location`, { lat, lng }),
  resolve: (alertId) => http.post(`/sos/${alertId}/resolve`),
  active: () => http.get("/sos/active"),
  history: () => http.get("/sos/history"),
  detail: (alertId) => http.get(`/sos/${alertId}`),
};

export const incidentsApi = {
  list: () => http.get("/incidents"),
  create: (payload) => http.post("/incidents", payload),
  upload: ({ file, alertId, description, lat, lng, isAnonymous }) => {
    const form = new FormData();
    form.append("file", {
      uri: file.uri,
      name: file.fileName || "evidence.jpg",
      type: file.mimeType || "image/jpeg",
    });
    if (alertId) form.append("alert_id", alertId);
    form.append("description", description || "");
    if (lat != null) form.append("lat", String(lat));
    if (lng != null) form.append("lng", String(lng));
    if (isAnonymous) form.append("is_anonymous", "true");
    return http.upload("/media/upload", form);
  },
};

export const nearbyApi = {
  search: ({ type = "police", lat, lng, radius = 3000 }) => {
    const params = new URLSearchParams({
      type,
      lat: String(lat),
      lng: String(lng),
      radius: String(radius),
    });
    return http.get(`/nearby?${params.toString()}`);
  },
  helplines: () => http.get("/emergency/numbers"),
};

export const riskApi = {
  predict: (payload) => http.post("/risk/predict", payload),
  logCheckin: (payload) => http.post("/checkins", payload),
  listCheckins: () => http.get("/checkins"),
};

export const routeApi = {
  safe: ({ originLat, originLng, destLat, destLng, mode = "walking" }) => {
    const params = new URLSearchParams({
      origin_lat: String(originLat),
      origin_lng: String(originLng),
      dest_lat: String(destLat),
      dest_lng: String(destLng),
      mode,
    });
    return http.get(`/route/safe?${params.toString()}`);
  },
  geocode: (q, lat, lng) => {
    const params = new URLSearchParams({ q: String(q) });
    if (lat != null && lng != null) {
      params.set("lat", String(lat));
      params.set("lng", String(lng));
    }
    return http.get(`/geocode?${params.toString()}`);
  },
};

export const adminApi = {
  analytics: () => http.get("/admin/analytics"),
  users: () => http.get("/admin/users"),
  updateUser: (id, payload) => http.patch(`/admin/users/${id}`, payload),
  incidents: (status) => http.get(`/admin/incidents${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  updateIncident: (id, payload) => http.patch(`/admin/incidents/${id}`, payload),
};

export const systemApi = {
  health: () => http.get("/"),
};
