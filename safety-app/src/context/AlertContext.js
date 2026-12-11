/**
 * Alert context - the heart of the app.
 *
 * Owns the SOS lifecycle: countdown -> start -> live location streaming ->
 * resolve, plus the SMS fallback for when there is no data connection.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as SMS from "expo-sms";
import { Alert as RNAlert } from "react-native";
import { sosApi } from "../api/endpoints";
import { useAuth } from "./AuthContext";
import { getCurrentPosition, ensureLocationPermission } from "../utils/location";
import { startBackgroundLocation, stopBackgroundLocation } from "../utils/backgroundLocation";
import { haptic } from "../utils/haptics";
import { notifyLocal } from "../utils/push";

const AlertContext = createContext(null);

const COUNTDOWN_SECONDS = 5;
const LOCATION_INTERVAL_MS = 8000;

export function AlertProvider({ children }) {
  const { token, isAuthenticated } = useAuth();
  const [activeAlert, setActiveAlert] = useState(null);
  const [lastLocation, setLastLocation] = useState(null);
  const [countdown, setCountdown] = useState(null); // number | null
  const [starting, setStarting] = useState(false);

  const alertRef = useRef(null);
  const countdownRef = useRef(null);
  const timerRef = useRef(null);
  const triggerRef = useRef("button");

  // Keep the ref in sync in an effect - writing to a ref during render is not
  // safe with React 19 concurrent rendering.
  useEffect(() => {
    alertRef.current = activeAlert;
  }, [activeAlert]);

  // ---------------------------------------------------------------------
  // Live location streaming
  // ---------------------------------------------------------------------
  /** Stops the in-app timer (the background task keeps running on its own). */
  const stopStreaming = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /** Stops every location update, foreground and background. */
  const stopAllTracking = useCallback(async () => {
    stopStreaming();
    await stopBackgroundLocation();
  }, [stopStreaming]);

  const startStreaming = useCallback(
    async (alertId) => {
      stopStreaming();
      // Keeps streaming while the app is minimised or the screen is locked.
      await startBackgroundLocation(alertId, { intervalMs: LOCATION_INTERVAL_MS });
      const push = async () => {
        const pos = await getCurrentPosition();
        if (!pos) return;
        setLastLocation(pos);
        try {
          await sosApi.updateLocation(alertId, pos.lat, pos.lng);
        } catch (e) {
          /* keep streaming; the next tick retries */
        }
      };
      push();
      timerRef.current = setInterval(push, LOCATION_INTERVAL_MS);
    },
    [stopStreaming]
  );

  // ---------------------------------------------------------------------
  // Public actions
  // ---------------------------------------------------------------------
  const startSOS = useCallback(
    async (triggerType = "button") => {
      setStarting(true);
      try {
        const granted = await ensureLocationPermission();
        if (!granted) {
          RNAlert.alert(
            "Location permission needed",
            "Suraksha needs your location to tell your contacts where you are."
          );
          return null;
        }
        const pos = await getCurrentPosition();
        if (!pos) {
          RNAlert.alert("Location unavailable", "Could not read GPS. Try again in an open area.");
          return null;
        }
        setLastLocation(pos);

        const data = await sosApi.start(pos.lat, pos.lng, triggerType);
        const alert = {
          alert_id: data.alert_id,
          track_token: data.track_token,
          track_link: data.track_link,
          contacts: data.contacts || [],
          trigger_type: triggerType,
          started_at: new Date().toISOString(),
          lat: pos.lat,
          lng: pos.lng,
        };
        setActiveAlert(alert);
        await startStreaming(data.alert_id);
        haptic.heavy();
        notifyLocal("SOS alert active", "Your live location is being shared with your emergency contacts.", { type: "sos", alert_id: data.alert_id });

        // SMS fallback - works even when the data connection is down.
        const phones = (data.contacts || []).map((c) => c.phone).filter(Boolean);
        if (phones.length) {
          try {
            if (await SMS.isAvailableAsync()) {
              const body = `EMERGENCY! I need help. Track my live location: ${data.track_link}`;
              await SMS.sendSMSAsync(phones, body);
            }
          } catch (e) {
            /* the server already sent SMS/push notifications */
          }
        }
        return alert;
      } catch (e) {
        RNAlert.alert("Could not send the alert", e.message || "Please try again.");
        return null;
      } finally {
        setStarting(false);
      }
    },
    [startStreaming]
  );

  const resolveSOS = useCallback(async () => {
    const current = alertRef.current;
    if (!current) return false;
    try {
      await sosApi.resolve(current.alert_id);
      setActiveAlert(null);
      haptic.success();
      notifyLocal("You marked yourself safe", "Your emergency contacts have been notified.", { type: "sos_resolved" });
      return true;
    } catch (e) {
      RNAlert.alert("Could not close the alert", e.message || "Please try again.");
      return false;
    } finally {
      await stopAllTracking();
    }
  }, [stopAllTracking]);

  /** Starts the 5 second countdown that protects against accidental taps. */
  const beginCountdown = useCallback(
    (triggerType = "button") => {
      if (alertRef.current || countdownRef.current !== null) return;
      triggerRef.current = triggerType;
      countdownRef.current = COUNTDOWN_SECONDS;
      setCountdown(COUNTDOWN_SECONDS);
    },
    []
  );

  const cancelCountdown = useCallback(() => {
    countdownRef.current = null;
    setCountdown(null);
  }, []);

  // Countdown tick
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      countdownRef.current = null;
      setCountdown(null);
      startSOS(triggerRef.current);
      return;
    }
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown, startSOS]);

  // Restore an alert that was still running when the app was closed
  // (also re-checks after the user signs in).
  useEffect(() => {
    if (!isAuthenticated || !token) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const data = await sosApi.active();
        if (cancelled || !data || !data.active) return;
        const a = data.active;
        setActiveAlert({
          alert_id: a.id,
          track_token: a.track_token,
          track_link: a.track_link,
          contacts: a.contacts || [],
          trigger_type: a.trigger_type,
          started_at: a.started_at,
          lat: a.lat,
          lng: a.lng,
        });
        await startStreaming(a.id);
      } catch (e) {
        /* not signed in yet, or backend offline */
      }
    })();
    return () => {
      cancelled = true;
      stopStreaming();
    };
  }, [isAuthenticated, token, startStreaming, stopStreaming]);

  // Never keep sending the position once the user is signed out.
  useEffect(() => {
    if (!isAuthenticated) {
      stopAllTracking();
    }
  }, [isAuthenticated, stopAllTracking]);

  const value = useMemo(
    () => ({
      activeAlert,
      lastLocation,
      countdown,
      starting,
      startSOS,
      resolveSOS,
      beginCountdown,
      cancelCountdown,
      stopStreaming,
    }),
    [
      activeAlert,
      lastLocation,
      countdown,
      starting,
      startSOS,
      resolveSOS,
      beginCountdown,
      cancelCountdown,
      stopStreaming,
    ]
  );

  return <AlertContext.Provider value={value}>{children}</AlertContext.Provider>;
}

export function useAlert() {
  const ctx = useContext(AlertContext);
  if (!ctx) throw new Error("useAlert must be used inside <AlertProvider>");
  return ctx;
}

export default AlertContext;
