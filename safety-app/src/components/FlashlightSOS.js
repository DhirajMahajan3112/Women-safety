import React, { useEffect, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SOS_FLASH_PATTERN } from "../utils/safetyTools";
import { colors, spacing, typography, createThemedStyles } from "../theme";

/**
 * Screen-flash SOS (works on all devices). Hardware torch control varies by
 * platform/build; this provides a reliable visual SOS fallback.
 */
export default function FlashlightSOS({ visible, onClose }) {
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!visible) { setOn(false); return undefined; }
    let i = 0;
    let mounted = true;
    const tick = () => {
      if (!mounted) return;
      setOn((v) => !v);
      const ms = SOS_FLASH_PATTERN[i % SOS_FLASH_PATTERN.length];
      i += 1;
      setTimeout(tick, ms);
    };
    tick();
    return () => { mounted = false; setOn(false); };
  }, [visible]);

  return (
    <Modal visible={visible} animationType="fade" transparent={false} onRequestClose={onClose}>
      <Pressable style={[s.root, on && s.on]} onPress={onClose} accessibilityLabel="Stop flashlight SOS">
        <View style={s.overlay}>
          <Ionicons name="flashlight" size={28} color={on ? "#111" : colors.white} />
          <Text style={[s.text, on && s.textOn]}>Flashlight SOS (screen)</Text>
          <Text style={[s.sub, on && s.textOn]}>Tap anywhere to stop</Text>
        </View>
      </Pressable>
    </Modal>
  );
}

const s = createThemedStyles((colors) => ({
  root: { flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  on: { backgroundColor: "#FFFFFF" },
  overlay: { alignItems: "center", gap: 8, padding: spacing.xl },
  text: { color: colors.white, fontSize: typography.size.lg, fontWeight: typography.weight.bold },
  sub: { color: "rgba(255,255,255,0.8)", fontSize: typography.size.base },
  textOn: { color: "#111" },
}));
