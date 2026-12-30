import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors, fonts, gradients, radii, spacing, typography, createThemedStyles } from "../theme";

/** Friendly empty state with an aurora icon halo and optional action. */
export function EmptyState({
  icon,
  title,
  message,
  actionLabel,
  onAction,
  style,
}) {
  return (
    <View style={[s.wrap, style]}>
      {icon ? (
        <View style={s.iconHalo}>
          <LinearGradient
            colors={["rgba(124,108,255,0.26)", "rgba(34,211,238,0.08)"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.icon}
          >
            {icon}
          </LinearGradient>
        </View>
      ) : null}
      <Text style={s.title}>{title}</Text>
      {message ? <Text style={s.message}>{message}</Text> : null}
      {actionLabel ? (
        <Pressable onPress={onAction} style={({ pressed }) => [s.action, pressed && { opacity: 0.85 }]}>
          <LinearGradient colors={gradients.primaryCompact} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[StyleSheet.absoluteFill, { borderRadius: radii.pill }]} />
          <Text style={s.actionText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Centred spinner for full-screen loading. */
export function LoadingView({ label = "Loading…" }) {
  return (
    <View style={s.loading}>
      <ActivityIndicator size="large" color={colors.primary} />
      {label ? <Text style={s.loadingText}>{label}</Text> : null}
    </View>
  );
}

/** Inline error with a retry affordance. */
export function ErrorState({ message, onRetry, title = "Something went wrong" }) {
  return (
    <View style={s.errorBox}>
      <Text style={s.errorTitle}>{title}</Text>
      <Text style={s.errorMessage}>{message}</Text>
      {onRetry ? (
        <Pressable onPress={onRetry} style={s.retry}>
          <Text style={s.retryText}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = createThemedStyles((colors) => ({
  wrap: { alignItems: "center", paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg },
  iconHalo: {
    width: 86, height: 86, borderRadius: 43, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder, marginBottom: spacing.base,
  },
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  title: {
    fontSize: typography.size.md + 1,
    fontFamily: fonts.heading,
    color: colors.text,
    textAlign: "center",
  },
  message: {
    marginTop: spacing.xs + 2,
    fontSize: typography.size.sm + 0.5,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 21,
    fontFamily: fonts.body,
    maxWidth: 340,
  },
  action: {
    marginTop: spacing.base + 2,
    paddingHorizontal: spacing.lg + 2,
    paddingVertical: spacing.sm + 3,
    borderRadius: radii.pill,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { color: "#FFFFFF", fontWeight: typography.weight.bold, fontFamily: fonts.bodyBold, fontSize: typography.size.sm + 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
  loadingText: { marginTop: spacing.md, color: colors.textMuted, fontSize: typography.size.base, fontFamily: fonts.body },
  errorBox: {
    padding: spacing.lg,
    borderRadius: radii.xl,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    alignItems: "center",
  },
  errorTitle: { fontWeight: typography.weight.bold, color: colors.dangerDark, fontSize: typography.size.md, fontFamily: fonts.heading },
  errorMessage: {
    marginTop: spacing.xs,
    color: colors.dangerDark,
    textAlign: "center",
    fontSize: typography.size.sm + 0.5,
    lineHeight: 20,
    fontFamily: fonts.body,
  },
  retry: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  retryText: { color: colors.dangerDark, fontFamily: fonts.bodyBold, fontSize: typography.size.sm },
}));

export default EmptyState;
