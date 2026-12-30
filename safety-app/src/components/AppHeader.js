import React from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, fonts, spacing, typography, createThemedStyles } from "../theme";

/**
 * Screen header: glass back control, Sora display title and optional right
 * action. Keeps stack screens visually connected to the tab experience.
 */
export default function AppHeader({
  title,
  subtitle,
  eyebrow,
  onBack,
  right,
  style,
  compact = false,
}) {
  return (
    <View style={[s.wrap, compact && s.compact, style]}>
      <View style={s.left}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={12}
            style={({ pressed }) => [s.back, pressed && { opacity: 0.7, transform: [{ scale: 0.95 }] }]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </Pressable>
        ) : null}
        <View style={s.titleWrap}>
          {eyebrow ? <Text style={s.eyebrow}>{eyebrow}</Text> : null}
          <Text style={[s.title, compact && { fontSize: typography.size.xl }]} numberOfLines={1}>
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

const s = createThemedStyles((colors) => ({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  compact: { paddingTop: spacing.md, paddingBottom: spacing.md },
  left: { flexDirection: "row", alignItems: "center", gap: spacing.md, flex: 1 },
  back: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  titleWrap: { flex: 1 },
  eyebrow: {
    color: colors.accent,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: "uppercase",
    fontFamily: fonts.bodyBold,
    marginBottom: 4,
  },
  title: {
    fontSize: typography.size.xxl,
    fontFamily: fonts.displayBold,
    color: colors.text,
    letterSpacing: -0.7,
  },
  subtitle: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 3, fontFamily: fonts.body },
  right: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
}));
