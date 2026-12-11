import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography } from "../theme";

/**
 * Screen header with an optional back affordance and right-hand action.
 */
export default function AppHeader({
  title,
  subtitle,
  onBack,
  right,
  style,
  compact = false,
}) {
  return (
    <View style={[s.wrap, compact && s.compact, style]}>
      <View style={s.left}>
        {onBack ? (
          <Pressable onPress={onBack} hitSlop={12} style={s.back} accessibilityRole="button">
            <Text style={s.backText}>Back</Text>
          </Pressable>
        ) : null}
        <View style={s.titleWrap}>
          <Text style={s.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={s.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {right ? <View style={s.right}>{right}</View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  compact: { paddingVertical: spacing.sm },
  left: { flexDirection: "row", alignItems: "center", gap: spacing.md, flex: 1 },
  back: {
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  backText: { color: colors.primary, fontWeight: typography.weight.semiBold, fontSize: typography.size.sm },
  titleWrap: { flex: 1 },
  title: {
    fontSize: typography.size.xxl,
    fontWeight: typography.weight.extraBold,
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },
  right: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
