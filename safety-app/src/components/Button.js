import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors, gradients, radii, shadows, spacing, typography } from "../theme";

function getVariants() {
  return {
    primary: { gradient: gradients.primary, fg: colors.white, border: "transparent", glow: shadows.primary },
    danger: { gradient: gradients.danger, fg: colors.white, border: "transparent", glow: shadows.sos },
    success: { gradient: gradients.success, fg: colors.white, border: "transparent", glow: shadows.primary },
    secondary: { bg: colors.glass, fg: colors.text, border: colors.glassBorder },
    ghost: { bg: "transparent", fg: colors.primary, border: "transparent" },
    soft: { bg: colors.primarySoft, fg: colors.primaryDark, border: colors.primaryBorder },
  };
}

/**
 * Pill-shaped action button with gradient fills, clear loading state and
 * optional leading icon.
 */
export default function Button({
  label,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  icon = null,
  size = "md",
  style,
  textStyle,
  fullWidth = true,
}) {
  const variants = getVariants();
  const v = variants[variant] || variants.primary;
  const isDisabled = disabled || loading;
  const height = size === "sm" ? 42 : size === "lg" ? 58 : 52;
  const radius = size === "sm" ? radii.md : radii.lg;
  const fontSize = size === "sm" ? typography.size.sm : size === "lg" ? typography.size.md : typography.size.base;
  const isGradient = Array.isArray(v.gradient);

  return (
    <Pressable
      onPress={isDisabled ? undefined : onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        s.base,
        {
          height,
          borderRadius: radius,
          borderColor: v.border,
          opacity: isDisabled ? 0.55 : pressed ? 0.9 : 1,
          alignSelf: fullWidth ? "stretch" : "flex-start",
          paddingHorizontal: size === "sm" ? spacing.base : spacing.lg,
          transform: [{ scale: pressed && !isDisabled ? 0.985 : 1 }],
        },
        v.glow,
        isGradient ? null : { backgroundColor: v.bg },
        style,
      ]}
    >
      {isGradient ? (
        <LinearGradient
          colors={v.gradient}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
      ) : null}
      {isGradient && !isDisabled ? (
        <View pointerEvents="none" style={[s.topSheen, { borderRadius: radius }]} />
      ) : null}
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : (
        <View style={s.inner}>
          {icon}
          <Text style={[s.label, { color: v.fg, fontSize }, textStyle]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  base: {
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  topSheen: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: "48%",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  inner: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  label: { fontWeight: typography.weight.bold, letterSpacing: 0.2, fontFamily: typography.fonts.bodyBold },
});
