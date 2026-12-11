/**
 * Global foreground safety listeners: shake-to-SOS across screens.
 * (True background shake is platform-limited; this covers foreground use.)
 */
import { useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { useAlert } from "../context/AlertContext";
import { haptic } from "../utils/haptics";

const SHAKE_KEY = "@suraksha/shake_enabled";

export default function GlobalSafetyListener() {
  const { activeAlert, beginCountdown, countdown } = useAlert();
  const shakeRef = useRef({ count: 0, last: 0, window: 0 });
  const enabledRef = useRef(true);

  useEffect(() => {
    AsyncStorage.getItem(SHAKE_KEY).then((v) => { enabledRef.current = v === null ? true : v === "1"; }).catch(() => {});
    // Poll occasionally so Settings/Home toggles take effect without restart
    const id = setInterval(() => {
      AsyncStorage.getItem(SHAKE_KEY).then((v) => { enabledRef.current = v === null ? true : v === "1"; }).catch(() => {});
    }, 5000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") return undefined; // Accelerometer/shake not reliable on web
    if (activeAlert || countdown !== null) return undefined;
    let sub;
    let Accelerometer;
    try {
      Accelerometer = require("expo-sensors").Accelerometer;
    } catch (e) {
      return undefined;
    }
    try {
      Accelerometer.setUpdateInterval(150);
      sub = Accelerometer.addListener(({ x, y, z }) => {
        if (!enabledRef.current) return;
        const g = Math.sqrt(x * x + y * y + z * z);
        if (g < 2.5) return;
        const now = Date.now();
        const state = shakeRef.current;
        if (now - state.window > 2500) { state.count = 0; state.window = now; }
        if (now - state.last < 350) return;
        state.last = now;
        state.count += 1;
        if (state.count >= 3) {
          state.count = 0;
          haptic.heavy();
          beginCountdown("shake");
        }
      });
    } catch (e) {
      return undefined;
    }
    return () => sub && sub.remove();
  }, [activeAlert, countdown, beginCountdown]);

  return null;
}
