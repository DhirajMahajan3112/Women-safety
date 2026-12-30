import React from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radii, typography, createThemedStyles } from "../theme";

/** Small rounded icon button used in headers and cards. */
export default function IconButton({
  icon,
  onPress,
  size = 40,
  background = colors.surface,
  color = colors.text,
  borderColor = colors.border,
  label,
  style,
}) {
  // The icon is an element, so its colour is applied here.
  const iconNode = React.isValidElement(icon)
    ? React.cloneElement(icon, { color })
    : icon;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        s.wrap,
        {
          width: size,
          height: size,
          borderRadius: Math.min(radii.pill, size / 2),
          backgroundColor: background,
          borderColor,
          opacity: pressed ? 0.7 : 1,
        },
        style,
      ]}
    >
      <View style={s.center}>{iconNode}</View>
    </Pressable>
  );
}

const s = createThemedStyles(() => ({
  wrap: { borderWidth: 1, alignItems: "center", justifyContent: "center" },
  center: { alignItems: "center", justifyContent: "center" },
}));

/** Convenience wrapper rendering an Ionicons glyph. */
export function Ionicon({ name, size = 20, color = colors.text }) {
  return <Ionicons name={name} size={size} color={color} />;
}

/** Text-only helper kept next to IconButton for quick icon usage. */
export function IconLabel({ icon, text, tone = colors.textMuted }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {icon}
      <Text style={{ color: tone, fontSize: typography.size.sm }}>{text}</Text>
    </View>
  );
}
