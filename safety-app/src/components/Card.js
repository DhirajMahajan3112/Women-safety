import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { colors, radii, shadows, spacing } from "../theme";

/** Elevated surface used for grouped content. */
export default function Card({
  children,
  onPress,
  style,
  padded = true,
  variant = "surface", // surface | flat | danger | success
}) {
  const bg =
    variant === "danger"
      ? colors.dangerSoft
      : variant === "success"
      ? colors.successSoft
      : variant === "flat"
      ? colors.surfaceAlt
      : colors.surface;

  // A plain View cannot take a function style, so only Pressable gets the
  // pressed-state callback.
  const baseStyle = [
    s.card,
    { backgroundColor: bg, borderColor: colors.border }, // theme-aware
    variant !== "flat" && shadows.card,
    padded && s.padded,
  ];

  if (!onPress) {
    return <View style={[baseStyle, style]}>{children}</View>;
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        baseStyle,
        pressed ? { opacity: 0.85, transform: [{ scale: 0.995 }] } : null,
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    overflow: "hidden",
  },
  padded: { padding: spacing.lg },
});
