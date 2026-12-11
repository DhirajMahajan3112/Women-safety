import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography } from "../theme";

/** Friendly empty state with an optional call to action. */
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
      {icon ? <View style={s.icon}>{icon}</View> : null}
      <Text style={s.title}>{title}</Text>
      {message ? <Text style={s.message}>{message}</Text> : null}
      {actionLabel ? (
        <Pressable onPress={onAction} style={s.action}>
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
        <Pressable onPress={onRetry} style={s.action}>
          <Text style={s.actionText}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: "center", paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg },
  icon: { marginBottom: spacing.md },
  title: {
    fontSize: typography.size.md,
    fontWeight: typography.weight.bold,
    color: colors.text,
    textAlign: "center",
  },
  message: {
    marginTop: spacing.xs,
    fontSize: typography.size.base,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 21,
  },
  action: {
    marginTop: spacing.base,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
  },
  actionText: { color: colors.primaryDark, fontWeight: typography.weight.bold },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl },
  loadingText: { marginTop: spacing.md, color: colors.textMuted, fontSize: typography.size.base },
  errorBox: {
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    alignItems: "center",
  },
  errorTitle: { fontWeight: typography.weight.bold, color: colors.dangerDark, fontSize: typography.size.md },
  errorMessage: {
    marginTop: spacing.xs,
    color: colors.dangerDark,
    textAlign: "center",
    fontSize: typography.size.base,
  },
});

export default EmptyState;
