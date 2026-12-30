import React from "react";
import { Pressable, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors, radii, shadows, spacing, createThemedStyles } from "../theme";

/**
 * Glass surface used for grouped content.
 * variant: surface (glass) | flat | danger | success
 */
export default function Card({
  children,
  onPress,
  style,
  padded = true,
  variant = "surface",
  glow = false,
}) {
  const isTinted = variant === "danger" || variant === "success";

  const baseStyle = [
    s.card,
    variant === "danger"
      ? { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder }
      : variant === "success"
      ? { backgroundColor: colors.successSoft, borderColor: colors.successBorder }
      : variant === "flat"
      ? { backgroundColor: colors.surfaceAlt, borderColor: colors.border }
      : { backgroundColor: colors.glass, borderColor: colors.glassBorder },
    variant !== "flat" && shadows.card,
    glow && (variant === "danger" ? shadows.sos : variant === "success" ? shadows.primary : shadows.card),
    padded && s.padded,
  ];

  const inner = (
    <>
      {!isTinted && variant !== "flat" ? (
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(255,255,255,0.075)", "rgba(255,255,255,0.02)", "rgba(255,255,255,0)"]}
          locations={[0, 0.5, 1]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={s.sheen}
        />
      ) : null}
      {children}
    </>
  );

  if (!onPress) {
    return <View style={[baseStyle, style]}>{inner}</View>;
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        baseStyle,
        pressed ? { opacity: 0.92, transform: [{ scale: 0.992 }] } : null,
        style,
      ]}
    >
      {inner}
    </Pressable>
  );
}

const s = createThemedStyles(() => ({
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    overflow: "hidden",
  },
  padded: { padding: spacing.lg },
  sheen: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: "58%",
  },
}));
