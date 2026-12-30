import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors, fonts, gradients, radii, shadows, spacing, typography, createThemedStyles } from "../theme";

/** Section title with optional "see all" action and aurora marker. */
export function SectionHeader({ title, action, onAction, style }) {
  return (
    <View style={[s.header, style]}>
      <View style={s.headerLeft}>
        <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={s.headerMark} />
        <Text style={s.title}>{title}</Text>
      </View>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10} style={({ pressed }) => pressed && { opacity: 0.65 }}>
          <Text style={s.action}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Generic tappable row used across lists and settings. */
export function ListRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  danger = false,
  style,
}) {
  const content = (
    <>
      {icon ? <View style={[s.icon, danger && { backgroundColor: colors.dangerSoft, borderColor: colors.dangerBorder }]}>{icon}</View> : null}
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
    </>
  );

  if (!onPress) {
    return <View style={[s.row, style]}>{content}</View>;
  }

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed ? { backgroundColor: colors.surfaceAlt } : null, style]}
    >
      {content}
    </Pressable>
  );
}

/** Compact glass metric card. */
export function StatCard({ icon, label, value, tone = "primary", style }) {
  const toneColor = {
    primary: colors.primary,
    success: colors.success,
    danger: colors.danger,
    warning: colors.warning,
    neutral: colors.textMuted,
    accent: colors.accent,
  }[tone] || colors.primary;

  return (
    <View style={[s.stat, style]}>
      <View style={s.statTop}>
        {icon ? <View style={[s.statIcon, { backgroundColor: `${toneColor}1F`, borderColor: `${toneColor}40` }]}>{icon}</View> : null}
        <View style={[s.liveDot, { backgroundColor: toneColor, shadowColor: toneColor }]} />
      </View>
      <Text style={s.statValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={s.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Glass quick-action tile with gradient icon well. */
export function QuickAction({ icon, label, onPress, tone = "primary", style, hint }) {
  const toneColor = {
    primary: colors.primary,
    danger: colors.danger,
    success: colors.success,
    warning: colors.warning,
    info: colors.info,
    neutral: colors.text,
  }[tone] || colors.primary;
  const tileGradient = {
    danger: gradients.danger,
    success: gradients.success,
    warning: gradients.warning,
    info: gradients.info,
    primary: gradients.primary,
    neutral: gradients.primary,
  }[tone] || gradients.primary;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.tile, pressed && { opacity: 0.88, transform: [{ scale: 0.97 }] }, style]}
      accessibilityRole="button"
    >
      <LinearGradient
        pointerEvents="none"
        colors={[`${toneColor}24`, "rgba(255,255,255,0)"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={s.tileGlow}
      />
      <LinearGradient colors={tileGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.tileIcon}>
        {icon}
      </LinearGradient>
      <Text style={s.tileLabel} numberOfLines={2}>
        {label}
      </Text>
      {hint ? (
        <Text style={s.tileHint} numberOfLines={1}>
          {hint}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Segmented control for small choices (crowd level, light, travel mode). */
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
            {active ? (
              <LinearGradient
                pointerEvents="none"
                colors={gradients.primaryCompact}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={[StyleSheet.absoluteFill, { borderRadius: radii.md }]}
              />
            ) : null}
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

const s = createThemedStyles((colors) => ({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  headerMark: { width: 4, height: 16, borderRadius: 2 },
  title: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.bold,
    color: colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 1.4,
    fontFamily: fonts.bodyBold,
  },
  action: { color: colors.primary, fontSize: typography.size.sm, fontWeight: typography.weight.bold, fontFamily: fonts.bodyBold },

  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md + 2,
    paddingHorizontal: spacing.base,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1 },
  rowTitle: { fontSize: typography.size.base, fontWeight: typography.weight.semiBold, color: colors.text, fontFamily: fonts.bodySemiBold },
  rowSubtitle: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2, lineHeight: 18, fontFamily: fonts.body },
  right: { alignItems: "flex-end", gap: spacing.xs },

  stat: {
    flex: 1,
    backgroundColor: colors.glass,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    padding: spacing.base,
    overflow: "hidden",
    ...shadows.card,
  },
  statTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm },
  statIcon: { width: 34, height: 34, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  liveDot: { width: 7, height: 7, borderRadius: 4, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  statValue: { fontSize: typography.size.xxl, fontFamily: fonts.displayBold, color: colors.text, letterSpacing: -0.6 },
  statLabel: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2, fontFamily: fonts.body },

  tile: {
    flexGrow: 1,
    flexBasis: "30%",
    backgroundColor: colors.glass,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    padding: spacing.md + 2,
    gap: spacing.sm,
    minHeight: 112,
    overflow: "hidden",
    ...shadows.card,
  },
  tileGlow: { ...StyleSheet.absoluteFillObject },
  tileIcon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  tileLabel: { fontSize: typography.size.sm + 0.5, fontWeight: typography.weight.semiBold, color: colors.text, lineHeight: 19, fontFamily: fonts.bodySemiBold },
  tileHint: { fontSize: 10, color: colors.textSubtle, marginTop: -4, fontFamily: fonts.body },

  segment: {
    flexDirection: "row",
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.md + 2,
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segmentItem: { flex: 1, paddingVertical: spacing.sm + 1, borderRadius: radii.md, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  segmentItemActive: {},
  segmentText: { fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, color: colors.textMuted, fontFamily: fonts.bodySemiBold },
  segmentTextActive: { color: colors.white, fontFamily: fonts.bodyBold },

  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
}));
