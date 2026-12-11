import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography } from "../theme";

/** Section title with an optional "see all" action. */
export function SectionHeader({ title, action, onAction, style }) {
  return (
    <View style={[s.header, style]}>
      <Text style={s.title}>{title}</Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10}>
          <Text style={s.action}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Generic tappable row used across lists. */
export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  danger = false,
  style,
}) {
  const baseStyle = [s.row];

  if (!onPress) {
    return (
      <View style={[baseStyle, style]}>
        {icon ? <View style={s.icon}>{icon}</View> : null}
        <View style={s.rowText}>
          <Text style={[s.rowTitle, danger && { color: colors.danger }]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={s.rowSubtitle} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right ? <View style={s.right}>{right}</View> : null}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        baseStyle,
        pressed ? { backgroundColor: colors.surfaceAlt } : null,
        style,
      ]}
    >
      {icon ? <View style={s.icon}>{icon}</View> : null}
      <View style={s.rowText}>
        <Text style={[s.rowTitle, danger && { color: colors.danger }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={s.rowSubtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={s.right}>{right}</View> : null}
    </Pressable>
  );
}

/** Compact metric card. */
export function StatCard({ icon, label, value, tone = "primary", style }) {
  const toneColor = {
    primary: colors.primary,
    success: colors.success,
    danger: colors.danger,
    warning: colors.warning,
    neutral: colors.textMuted,
  }[tone];

  return (
    <View style={[s.stat, style]}>
      {icon ? <View style={[s.statIcon, { backgroundColor: `${toneColor}18` }]}>{icon}</View> : null}
      <Text style={s.statValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={s.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Square quick action tile. */
export function QuickAction({ icon, label, onPress, tone = "primary", style }) {
  const toneColor = {
    primary: colors.primary,
    danger: colors.danger,
    success: colors.success,
    warning: colors.warning,
    neutral: colors.text,
  }[tone];

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.tile, pressed && { opacity: 0.75 }, style]}
      accessibilityRole="button"
    >
      <View style={[s.tileIcon, { backgroundColor: `${toneColor}14` }]}>{icon}</View>
      <Text style={s.tileLabel} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Segmented control for small choices (crowd level, light, trigger type). */
export function SegmentedControl({ options, value, onChange, style }) {
  return (
    <View style={[s.segment, style]}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={String(opt.value)}
            onPress={() => onChange(opt.value)}
            style={[s.segmentItem, active && s.segmentItemActive]}
          >
            <Text style={[s.segmentText, active && s.segmentTextActive]}>{opt.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Thin divider. */
export function Divider({ style }) {
  return <View style={[s.divider, style]} />;
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  title: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  action: { color: colors.primary, fontSize: typography.size.sm, fontWeight: typography.weight.bold },

  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.base,
  },
  icon: { width: 38, height: 38, borderRadius: radii.md, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1 },
  rowTitle: { fontSize: typography.size.base, fontWeight: typography.weight.semiBold, color: colors.text },
  rowSubtitle: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },
  right: { alignItems: "flex-end", gap: spacing.xs },

  stat: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 2,
  },
  statIcon: { width: 32, height: 32, borderRadius: radii.sm, alignItems: "center", justifyContent: "center", marginBottom: spacing.xs },
  statValue: { fontSize: typography.size.xl, fontWeight: typography.weight.extraBold, color: colors.text },
  statLabel: { fontSize: typography.size.sm, color: colors.textMuted },

  tile: {
    flexGrow: 1,
    flexBasis: "30%",
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    minHeight: 96,
  },
  tileIcon: { width: 38, height: 38, borderRadius: radii.md, alignItems: "center", justifyContent: "center" },
  tileLabel: { fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, color: colors.text, lineHeight: 18 },

  segment: {
    flexDirection: "row",
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.md,
    padding: 3,
    gap: 3,
  },
  segmentItem: { flex: 1, paddingVertical: spacing.sm, borderRadius: radii.sm, alignItems: "center" },
  segmentItemActive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  segmentText: { fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, color: colors.textMuted },
  segmentTextActive: { color: colors.text },

  divider: { height: 1, backgroundColor: colors.border },
});
