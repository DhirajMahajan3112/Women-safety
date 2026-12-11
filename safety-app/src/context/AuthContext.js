/**
 * Auth context: owns the session token and the signed-in user.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { authApi } from "../api/endpoints";
import { setAuthToken, setUnauthorizedHandler } from "../api/client";
import { loadBaseUrl } from "../config/server";

const TOKEN_KEY = "@suraksha/token";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [booting, setBooting] = useState(true);

  const signOut = useCallback(async () => {
    await setAuthToken(null);
    await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
    setToken(null);
    setUser(null);
  }, []);

  // Boot: load the server URL, then restore the session.
  useEffect(() => {
    (async () => {
      await loadBaseUrl();
      try {
        const saved = await AsyncStorage.getItem(TOKEN_KEY);
        if (!saved) {
          setBooting(false);
          return;
        }
        await setAuthToken(saved);
        const me = await authApi.me();
        setToken(saved);
        setUser(me);
      } catch (e) {
        await setAuthToken(null);
        await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
      } finally {
        setBooting(false);
      }
    })();
  }, []);

  // A 401 from any request means the session is gone.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken(null);
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const persist = useCallback(async (newToken, profile) => {
    await setAuthToken(newToken);
    await AsyncStorage.setItem(TOKEN_KEY, newToken).catch(() => {});
    setToken(newToken);
    setUser(profile);
    return profile;
  }, []);

  const signIn = useCallback(
    async (phone, password) => {
      const data = await authApi.login({ phone, password });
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
    return me;
  }, []);

  const updateProfile = useCallback(async (payload) => {
    const me = await authApi.updateProfile(payload);
    setUser(me);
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
