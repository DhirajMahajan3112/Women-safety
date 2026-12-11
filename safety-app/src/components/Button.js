import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, shadows, spacing, typography } from "../theme";

function getVariants() {
  return {
    primary: { bg: colors.primary, fg: colors.white, border: colors.primary, pressed: colors.primaryDark },
    danger: { bg: colors.danger, fg: colors.white, border: colors.danger, pressed: colors.dangerDark },
    success: { bg: colors.success, fg: colors.white, border: colors.success, pressed: colors.successDark },
    secondary: { bg: colors.surface, fg: colors.text, border: colors.borderStrong, pressed: colors.surfaceSunken },
    ghost: { bg: "transparent", fg: colors.primary, border: "transparent", pressed: colors.primarySoft },
    soft: { bg: colors.primarySoft, fg: colors.primaryDark, border: colors.primaryBorder, pressed: colors.primaryBorder },
  };
}

/**
 * Primary button with variants, loading state and optional icon.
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
  const height = size === "sm" ? 40 : size === "lg" ? 54 : 48;
  const fontSize = size === "sm" ? typography.size.sm : size === "lg" ? typography.size.md : typography.size.base;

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
          backgroundColor: pressed && !isDisabled ? v.pressed : v.bg,
          borderColor: v.border,
          opacity: isDisabled ? 0.5 : 1,
          alignSelf: fullWidth ? "stretch" : "flex-start",
          paddingHorizontal: size === "sm" ? spacing.base : spacing.lg,
        },
        (variant === "primary" || variant === "danger" || variant === "success") && shadows.card,
        style,
      ]}
    >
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
    borderRadius: radii.lg,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  inner: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  label: { fontWeight: typography.weight.semiBold, letterSpacing: 0.1 },
});
