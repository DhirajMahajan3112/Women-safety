/**
 * Auth context: owns the session token and the signed-in user.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { authApi } from "../api/endpoints";
import { setAuthToken, setUnauthorizedHandler } from "../api/client";
import { loadBaseUrl } from "../config/server";
import { stopSiren } from "../utils/safetyTools";

const TOKEN_KEY = "@suraksha/token";
const USER_KEY = "@suraksha/user";

const AuthContext = createContext(null);

async function cacheUser(profile) {
  try {
    if (profile) await AsyncStorage.setItem(USER_KEY, JSON.stringify(profile));
    else await AsyncStorage.removeItem(USER_KEY);
  } catch (e) {
    /* ignore storage errors */
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [booting, setBooting] = useState(true);

  const signOut = useCallback(async () => {
    void stopSiren();
    await setAuthToken(null);
    await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
    await AsyncStorage.removeItem(USER_KEY).catch(() => {});
    setToken(null);
    setUser(null);
  }, []);

  // Boot: load the server URL, then restore the session. Only a real 401 wipes
  // the session — a cold-starting backend or lost internet keeps you signed in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadBaseUrl();
      try {
        const saved = await AsyncStorage.getItem(TOKEN_KEY);
        if (!saved) return;
        let cached = null;
        try {
          const rawUser = await AsyncStorage.getItem(USER_KEY);
          cached = rawUser ? JSON.parse(rawUser) : null;
        } catch (e) {
          cached = null;
        }
        await setAuthToken(saved);
        try {
          const me = await authApi.me();
          if (cancelled) return;
          setToken(saved);
          setUser(me);
          await cacheUser(me);
        } catch (e) {
          if (cancelled) return;
          if (e?.status === 401) {
            await signOut();
          } else {
            // Network error / server waking up: keep token and last known profile.
            setToken(saved);
            setUser(cached || { id: null, name: "Suraksha User" });
          }
        }
      } catch (e) {
        /* storage unavailable */
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signOut]);

  // A 401 from a protected API request with an attached token means the session is gone.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void signOut();
    });
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const persist = useCallback(async (newToken, profile) => {
    await setAuthToken(newToken);
    await AsyncStorage.setItem(TOKEN_KEY, newToken).catch(() => {});
    await cacheUser(profile);
    setToken(newToken);
    setUser(profile || null);
    if (newToken) {
      // Refresh the full profile in the background (non-blocking).
      authApi.me()
        .then((me) => {
          if (me) {
            setUser(me);
            void cacheUser(me);
          }
        })
        .catch(() => {});
    }
    return profile;
  }, []);

  const signIn = useCallback(
    async (identifierOrPayload, password) => {
      let payload;
      if (identifierOrPayload && typeof identifierOrPayload === "object") {
        payload = { ...identifierOrPayload };
        const id = (payload.identifier || payload.phone || payload.email || "").trim();
        if (id.includes("@")) {
          payload.email = id;
          delete payload.phone;
        } else {
          payload.phone = id;
          delete payload.email;
        }
        delete payload.identifier;
      } else {
        const id = String(identifierOrPayload || "").trim();
        payload = id.includes("@") ? { email: id, password } : { phone: id, password };
      }
      const data = await authApi.login(payload);
      return persist(data.token, data.user);
    },
    [persist]
  );

  const signUp = useCallback(
    async ({ name, phone, email, password }) => {
      const data = await authApi.register({ name, phone, email, password });
      return persist(data.token, data.user);
    },
    [persist]
  );

  const refreshUser = useCallback(async () => {
    const me = await authApi.me();
    setUser(me);
    await cacheUser(me);
    return me;
  }, []);

  const updateProfile = useCallback(async (payload) => {
    const me = await authApi.updateProfile(payload);
    setUser(me);
    await cacheUser(me);
    return me;
  }, []);

  const persistSession = useCallback(async (newToken, profile) => persist(newToken, profile), [persist]);

  const value = useMemo(
    () => ({
      user,
      token,
      booting,
      isAuthenticated: !!token && !!user,
      signIn,
      signUp,
      signOut,
      refreshUser,
      updateProfile,
      persistSession,
    }),
    [user, token, booting, signIn, signUp, signOut, refreshUser, updateProfile, persistSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

export default AuthContext;
