import React, { useEffect, useState } from "react";
import { Platform, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radii, spacing, typography, createThemedStyles } from "../theme";

let Network = null;
let Battery = null;
try { Network = require("expo-network"); } catch (e) {}
try { Battery = require("expo-battery"); } catch (e) {}

export default function DeviceStatusBar() {
  const [online, setOnline] = useState(true);
  const [battery, setBattery] = useState(null);

  useEffect(() => {
    let netSub;
    let batSub;
    (async () => {
      if (Network) {
        try {
          const state = await Network.getNetworkStateAsync();
          setOnline(state.isConnected !== false && state.isInternetReachable !== false);
          if (Network.addNetworkStateListener) {
            netSub = Network.addNetworkStateListener((s) => setOnline(s.isConnected !== false && s.isInternetReachable !== false));
          }
        } catch (e) {}
      } else if (Platform.OS === "web" && typeof globalThis !== "undefined") {
        const nav = globalThis.navigator;
        const win = globalThis.window;
        if (nav) setOnline(nav.onLine !== false);
        const on = () => setOnline(true), off = () => setOnline(false);
        if (win && win.addEventListener) {
          win.addEventListener("online", on); win.addEventListener("offline", off);
          netSub = { remove: () => { win.removeEventListener("online", on); win.removeEventListener("offline", off); } };
        }
      }
      if (Battery) {
        try {
          const level = await Battery.getBatteryLevelAsync();
          if (level >= 0) setBattery(Math.round(level * 100));
          batSub = Battery.addBatteryLevelListener(({ batteryLevel }) => setBattery(Math.round(batteryLevel * 100)));
        } catch (e) {}
      }
    })();
    return () => {
      try { netSub && netSub.remove && netSub.remove(); } catch (e) {}
      try { batSub && batSub.remove && batSub.remove(); } catch (e) {}
    };
  }, []);

  if (online && (battery == null || battery > 20)) return null;

  return (
    <View style={s.bar} accessibilityRole="alert">
      {!online ? (
        <View style={s.item}>
          <Ionicons name="cloud-offline-outline" size={14} color={colors.warningDark} />
          <Text style={s.text}>Offline - SOS SMS fallback and saved info still available</Text>
        </View>
      ) : null}
      {battery != null && battery <= 20 ? (
        <View style={s.item}>
          <Ionicons name="battery-dead-outline" size={14} color={battery <= 10 ? colors.dangerDark : colors.warningDark} />
          <Text style={s.text}>Battery {battery}% - keep your phone charged for emergencies</Text>
        </View>
      ) : null}
    </View>
  );
}

const s = createThemedStyles((colors) => ({
  bar: { backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: colors.warningBorder, borderRadius: radii.md, padding: spacing.sm, marginBottom: spacing.md, gap: 4 },
  item: { flexDirection: "row", alignItems: "center", gap: 6 },
  text: { flex: 1, fontSize: typography.size.xs, color: colors.warningDark, fontWeight: typography.weight.semiBold },
}));
