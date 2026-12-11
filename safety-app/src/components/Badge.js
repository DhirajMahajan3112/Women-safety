import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, radii, riskColors, spacing, typography } from "../theme";

/** Small pill badge. `tone` accepts a semantic name from the palette. */
export default function Badge({
  label,
  tone = "neutral",
  color,
  background,
  borderColor,
  style,
  uppercase = false,
}) {
  const palette = {
    neutral: { fg: colors.textMuted, bg: colors.surfaceSunken, border: colors.border },
    primary: { fg: colors.primaryDark, bg: colors.primarySoft, border: colors.primaryBorder },
    success: { fg: colors.successDark, bg: colors.successSoft, border: colors.successBorder },
    danger: { fg: colors.dangerDark, bg: colors.dangerSoft, border: colors.dangerBorder },
    warning: { fg: colors.warningDark, bg: colors.warningSoft, border: colors.warningBorder },
    info: { fg: colors.info, bg: colors.infoSoft, border: colors.infoBorder },
  }[tone] || {};

  return (
    <View
      style={[
        s.badge,
        {
          backgroundColor: background || palette.bg,
          borderColor: borderColor || palette.border,
        },
        style,
      ]}
    >
      <Text
        style={[
          s.text,
          {
            color: color || palette.fg,
            textTransform: uppercase ? "uppercase" : "none",
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

/** Risk badge with the Low / Medium / High colour language. */
export function RiskBadge({ level, label, style }) {
  const key = ["Low", "Medium", "High"].includes(level) ? level : "Medium";
  const c = riskColors[key];
  return (
    <View style={[s.badge, { backgroundColor: c.bg, borderColor: c.border }, style]}>
      <View style={[s.dot, { backgroundColor: c.fg }]} />
      <Text style={[s.text, { color: c.fg }]}>{label || `${key} risk`}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignSelf: "flex-start",
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  text: { fontSize: typography.size.sm, fontWeight: typography.weight.bold },
});
