/**
 * Alert context - the heart of the app.
 *
 * Owns the SOS lifecycle: countdown -> start -> live location streaming ->
 * resolve, plus manual siren control and manual SMS fallback.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as SMS from "expo-sms";
import { Alert as RNAlert } from "react-native";
import { sosApi } from "../api/endpoints";
import { useAuth } from "./AuthContext";
import { getCurrentPosition, ensureLocationPermission } from "../utils/location";
import { startBackgroundLocation, stopBackgroundLocation } from "../utils/backgroundLocation";
import { stopSiren } from "../utils/safetyTools";
import { haptic } from "../utils/haptics";
import { notifyLocal } from "../utils/push";
import { navigationRef } from "../navigation/navigationRef";

const AlertContext = createContext(null);

const COUNTDOWN_SECONDS = 5;
const LOCATION_INTERVAL_MS = 8000;

export function buildEmergencyMessage(trackLink, lat, lng) {
  const maps = lat || lng ? ` Map: https://maps.google.com/?q=${lat},${lng}` : "";
  return `EMERGENCY! I need help right now.${maps} Live location: ${trackLink || ""}`.trim();
}

export function AlertProvider({ children }) {
  const { token, isAuthenticated } = useAuth();
  const [activeAlert, setActiveAlert] = useState(null);
  const [lastLocation, setLastLocation] = useState(null);
  const [countdown, setCountdown] = useState(null); // number | null
  const [starting, setStarting] = useState(false);

  const alertRef = useRef(null);
  const lastLocRef = useRef(null);
  const countdownRef = useRef(null);
  const timerRef = useRef(null);
  const triggerRef = useRef("button");
  const openedAlertIdRef = useRef(null);

  useEffect(() => {
    alertRef.current = activeAlert;
  }, [activeAlert]);

  useEffect(() => {
    lastLocRef.current = lastLocation;
  }, [lastLocation]);

  // ---------------------------------------------------------------------
  // Live location streaming
  // ---------------------------------------------------------------------
  const stopStreaming = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopAllTracking = useCallback(async () => {
    stopStreaming();
    await stopBackgroundLocation();
  }, [stopStreaming]);

  const startStreaming = useCallback(
    async (alertId) => {
      stopStreaming();
      try {
        await startBackgroundLocation(alertId, { intervalMs: LOCATION_INTERVAL_MS });
      } catch (e) {
        /* background permission may be denied — foreground streaming still works */
      }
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
      const safeTrigger = ["button", "shake", "voice"].includes(triggerType) ? triggerType : "button";
      setStarting(true);
      try {
        // Location is best-effort: SOS MUST still go out if permission is denied or GPS is slow.
        let pos = null;
        try {
          const granted = await ensureLocationPermission();
          if (granted) pos = await getCurrentPosition();
        } catch (e) {
          pos = null;
        }

        let locationWarning = "";
        if (!pos && lastLocRef.current) {
          pos = lastLocRef.current;
          locationWarning = "Using your last known location — live GPS updates will follow as soon as signal improves.";
        }
        if (!pos) {
          pos = { lat: 0, lng: 0 };
          locationWarning = "GPS was unavailable, so contacts got your live tracking link without a map pin yet. Keep the app open to update it.";
        }
        if (pos.lat || pos.lng) setLastLocation(pos);

        const data = await sosApi.start(pos.lat, pos.lng, safeTrigger);
        const notify = data.notify || null;
        const contactCount = (data.contacts || []).length;
        const smsSent = notify && typeof notify.sms_sent === "number" ? notify.sms_sent : (data.sms_sent || 0);

        const alert = {
          alert_id: data.alert_id,
          track_token: data.track_token,
          track_link: data.track_link,
          contacts: data.contacts || [],
          notify,
          already_active: !!data.already_active,
          sms_needs_manual: contactCount > smsSent,
          location_warning: locationWarning,
          trigger_type: safeTrigger,
          started_at: new Date().toISOString(),
          lat: pos.lat,
          lng: pos.lng,
        };
        alertRef.current = alert;
        setActiveAlert(alert);

        // The siren is manual only: users can start it from Home or Live
        // tracking if they want a loud alarm, and it never starts on its own.
        try {
          await startStreaming(data.alert_id);
        } catch (e) {
          /* SOS is already registered on the server */
        }
        haptic.heavy();

        const summaryBody = smsSent > 0
          ? `SOS started. Emergency SMS sent to ${smsSent} contact(s).`
          : "SOS started. Tap 'Send SMS from phone' if contacts have not received an SMS.";
        notifyLocal("SOS alert active", summaryBody, { type: "sos", alert_id: data.alert_id });

        // Open the live-tracking screen once per alert so the user immediately sees
        // real delivery status and the one-tap "Send SMS from phone" fallback.
        if (openedAlertIdRef.current !== data.alert_id) {
          openedAlertIdRef.current = data.alert_id;
          setTimeout(() => {
            try {
              if (navigationRef.isReady()) {
                navigationRef.navigate("App", { screen: "ActiveAlert" });
              }
            } catch (e) {
              /* navigation not mounted yet */
            }
          }, 200);
        }
        return alert;
      } catch (e) {
        RNAlert.alert("Could not send the alert", e.message || "Please try again. Call 112 if you are in immediate danger.");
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
      const data = await sosApi.resolve(current.alert_id);
      setActiveAlert(null);
      alertRef.current = null;
      openedAlertIdRef.current = null;
      await stopSiren();
      haptic.success();
      const smsSent = data?.notify?.sms_sent;
      notifyLocal(
        "You marked yourself safe",
        typeof smsSent === "number"
          ? `Alert closed. Safety SMS sent to ${smsSent} contact(s).`
          : "Alert closed. Your emergency contacts were notified.",
        { type: "sos_resolved" }
      );
      return { ok: true, notify: data?.notify || null };
    } catch (e) {
      RNAlert.alert("Could not close the alert", e.message || "Please try again.");
      return false;
    } finally {
      await stopAllTracking();
    }
  }, [stopAllTracking]);

  /** Opens the device's SMS composer pre-filled with the SOS message.
   *  IMPORTANT: the OS never auto-sends — the user must tap Send. */
  const sendManualSms = useCallback(async () => {
    const current = alertRef.current;
    const phones = (current?.contacts || []).map((c) => c.phone).filter(Boolean);
    if (!phones.length) {
      RNAlert.alert("No emergency contacts", "Add emergency contacts first so you can text them.");
      return false;
    }
    try {
      const available = await SMS.isAvailableAsync();
      if (!available) {
        RNAlert.alert("SMS not available", "SMS messaging is not available on this device. Use 'Share tracking link' instead.");
        return false;
      }
      const body = buildEmergencyMessage(current?.track_link, current?.lat, current?.lng);
      await SMS.sendSMSAsync(phones, body);
      // We cannot know whether the user tapped Send inside the OS composer.
      return true;
    } catch (e) {
      RNAlert.alert("Could not open SMS", e.message || "Use Share tracking link instead.");
      return false;
    }
  }, []);

  const beginCountdown = useCallback(
    (triggerType = "button") => {
      if (alertRef.current || countdownRef.current !== null) return;
      triggerRef.current = triggerType;
      countdownRef.current = COUNTDOWN_SECONDS;
      setCountdown(COUNTDOWN_SECONDS);
      haptic.heavy();
      // Surface the countdown + Cancel button on Home from whichever screen fired it.
      try {
        if (navigationRef.isReady()) {
          navigationRef.navigate("App", { screen: "Tabs", params: { screen: "Home" } });
        }
      } catch (e) {
        /* navigator not ready — SOS countdown still runs */
      }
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
        const alert = {
          alert_id: a.id,
          track_token: a.track_token,
          track_link: a.track_link,
          contacts: a.contacts || [],
          notify: null,
          sms_needs_manual: (a.contacts || []).length > 0,
          trigger_type: a.trigger_type,
          started_at: a.started_at,
          lat: a.lat,
          lng: a.lng,
        };
        alertRef.current = alert;
        setActiveAlert(alert);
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

  // Never keep sending the position or siren once the user is signed out.
  useEffect(() => {
    if (!isAuthenticated) {
      setActiveAlert(null);
      alertRef.current = null;
      openedAlertIdRef.current = null;
      countdownRef.current = null;
      setCountdown(null);
      void stopAllTracking();
      void stopSiren();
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
      sendManualSms,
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
      sendManualSms,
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
