/**
 * App settings: theme mode, language, notification/privacy preferences.
 * Persisted locally; safe defaults preserve existing behavior.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { setThemeMode } from "../theme";

const KEY = "@suraksha/settings";
const DEFAULTS = {
  themeMode: "dark", // dark | light
  language: "en",
  notificationsEnabled: true,
  sosAlertsEnabled: true,
  shareLocationWithContacts: true,
  privacyMode: false,
  voiceActivationEnabled: false,
  voiceWakePhrase: "help suraksha",
  voiceSensitivity: 0.6, // 0.35 low | 0.6 medium | 0.8 high
};

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULTS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          setSettings((s) => ({ ...s, ...parsed }));
          setThemeMode(parsed.themeMode === "light" ? "light" : "dark");
        } else {
          setThemeMode("dark");
        }
      } catch (e) {
        /* ignore */
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const updateSettings = useCallback(async (patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (patch.themeMode) setThemeMode(patch.themeMode === "light" ? "light" : "dark");
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ settings, updateSettings, ready }),
    [settings, updateSettings, ready]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside <SettingsProvider>");
  return ctx;
}
