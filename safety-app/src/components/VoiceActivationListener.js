/**
 * Global voice-SOS listener mounted inside the authenticated navigator.
 *
 * Listens for the user's customized wake phrase while voice activation is
 * enabled and triggers SOS via a short cancellable countdown. Pauses while an
 * SOS alert is active or its countdown is running (so the siren's own sound
 * never re-triggers voice SOS).
 */
import { useEffect } from "react";
import { AppState } from "react-native";
import { useSettings } from "../context/SettingsContext";
import { useAlert } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { createVoiceActivation, setVoiceRuntimeStatus } from "../utils/voiceActivation";

export default function VoiceActivationListener() {
  const { settings } = useSettings();
  const { activeAlert, countdown, beginCountdown } = useAlert();
  const { isAuthenticated } = useAuth();

  const enabled = !!settings?.voiceActivationEnabled;
  const phrase = (settings?.voiceWakePhrase || "help suraksha").trim();
  const sensitivity = settings?.voiceSensitivity ?? 0.6;
  const language = settings?.language || "en";
  const pausedForSOS = !!activeAlert || countdown !== null;
  const suspended = !enabled || !isAuthenticated || pausedForSOS;

  useEffect(() => {
    if (suspended) {
      setVoiceRuntimeStatus({
        state: "off",
        engine: null,
        exact: false,
        label: !isAuthenticated
          ? "Sign in to use voice SOS"
          : pausedForSOS
            ? "Paused during SOS"
            : "Voice SOS is turned off",
        message: "",
        lastHeard: "",
      });
      return undefined;
    }

    let disposed = false;
    const controller = createVoiceActivation({
      phrase: phrase || "help suraksha",
      sensitivity,
      language,
      onStatus: (st) => {
        if (!disposed) setVoiceRuntimeStatus({ ...st, message: st.detail || st.label || "" });
      },
      onError: (msg) => {
        if (!disposed) setVoiceRuntimeStatus({ state: "error", label: "Voice SOS needs attention", message: msg });
      },
      onTrigger: () => {
        if (disposed) return;
        // 5-second cancellable countdown so an accidental phrase can be stopped,
        // then SOS fires with contact alerts and live tracking.
        beginCountdown("voice");
      },
    });

    controller.start().catch((e) => {
      if (disposed) return;
      setVoiceRuntimeStatus({
        state: "error",
        label: "Voice SOS needs attention",
        message: e?.message || "Voice SOS could not start microphone",
      });
    });

    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active" && !disposed && !controller.isRunning()) {
        controller.start().catch(() => {});
      }
    });

    return () => {
      disposed = true;
      sub.remove();
      controller.stop();
    };
  }, [suspended, pausedForSOS, isAuthenticated, phrase, sensitivity, language, beginCountdown]);

  return null;
}
