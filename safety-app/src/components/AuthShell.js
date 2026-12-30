import React, { useRef } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import AmbientBackground from "./AmbientBackground";
import BrandMark from "./BrandMark";
import { InputSurfaceProvider } from "./Input";
import { fonts, gradients, radii, spacing, typography, createThemedStyles } from "../theme";

const HIGHLIGHTS = [
  { icon: "radio-button-on", label: "Live SOS", tone: "#FF6B8B" },
  { icon: "navigate", label: "Safe routes", tone: "#5EEAD4" },
  { icon: "people", label: "Guardian circle", tone: "#A79DFF" },
];

/**
 * Shared cinematic backdrop for every authentication screen.
 * Brand hero + aurora glass card + trust markers.
 */
export default function AuthShell({
  children,
  navigation,
  backLabel,
  heroTitle,
  heroSubtitle,
  showHero = true,
  maxWidth = 460,
  compactHero = false,
}) {
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(maxWidth, width - spacing.lg * 2);
  const scrollRef = useRef(null);

  return (
    <LinearGradient colors={gradients.aurora} style={s.bg}>
      <AmbientBackground intensity={1.15} />
      <SafeAreaView style={s.safe}>
        <KeyboardAvoidingView
          // On Android let Expo Go's native windowSoftInputMode resize the screen;
          // behavior="height" there double-shrinks the form and hides inputs.
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={s.flex}
        >
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={s.scroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
            <View style={[s.content, { maxWidth: cardWidth }]}>
              {/* top bar */}
              <View style={s.topBar}>
                {navigation ? (
                  <Pressable
                    onPress={() => navigation.goBack()}
                    hitSlop={12}
                    style={({ pressed }) => [s.backBtn, pressed && { opacity: 0.7 }]}
                    accessibilityRole="button"
                    accessibilityLabel={backLabel || "Go back"}
                  >
                    <Ionicons name="arrow-back" size={17} color="#FFFFFF" />
                    <Text style={s.backText}>{backLabel || "Back"}</Text>
                  </Pressable>
                ) : (
                  <View style={s.brandRow}>
                    <BrandMark size={34} iconSize={18} glow={false} />
                    <Text style={s.brandSmall}>SURAKSHA</Text>
                  </View>
                )}
                <View style={s.securePill}>
                  <Ionicons name="lock-closed" size={11} color="#5EEAD4" />
                  <Text style={s.secureText}>ENCRYPTED</Text>
                </View>
              </View>

              {showHero ? (
                <View style={[s.hero, compactHero && { marginTop: spacing.md, marginBottom: spacing.lg }]}>
                  <View style={s.badgeRow}>
                    <View style={s.liveDot} />
                    <Text style={s.badgeText}>PERSONAL SAFETY OS · 2026</Text>
                  </View>
                  <Text style={[s.heroTitle, compactHero && { fontSize: 30 }]}>{heroTitle}</Text>
                  {heroSubtitle ? <Text style={s.heroSub}>{heroSubtitle}</Text> : null}
                  {!compactHero ? (
                    <View style={s.highlightRow}>
                      {HIGHLIGHTS.map((h) => (
                        <View key={h.label} style={s.highlight}>
                          <View style={[s.highlightDot, { backgroundColor: h.tone, shadowColor: h.tone }]} />
                          <Text style={s.highlightText}>{h.label}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View style={s.card}>
                <InputSurfaceProvider surface="dark">{children}</InputSurfaceProvider>
              </View>

              <View style={s.footRow}>
                <Ionicons name="shield-checkmark-outline" size={14} color="rgba(255,255,255,0.62)" />
                <Text style={s.footnote}>Location is shared only while an alert is active.</Text>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const s = createThemedStyles(() => ({
  bg: { flex: 1 },
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", paddingVertical: spacing.xl, paddingBottom: spacing.xxl || 48, paddingHorizontal: spacing.lg },
  content: { width: "100%", alignSelf: "center" },

  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.xl },
  brandRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  brandSmall: { color: "#FFFFFF", fontSize: typography.size.sm, fontFamily: fonts.displayBold, letterSpacing: 2.2 },
  backBtn: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingVertical: 7, paddingHorizontal: spacing.md,
    borderRadius: radii.pill, backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.14)",
  },
  backText: { color: "#FFFFFF", fontSize: typography.size.sm, fontFamily: fonts.bodySemiBold },
  securePill: {
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingVertical: 6, paddingHorizontal: spacing.sm + 2,
    borderRadius: radii.pill, backgroundColor: "rgba(94,234,212,0.08)",
    borderWidth: 1, borderColor: "rgba(94,234,212,0.22)",
  },
  secureText: { color: "#99F6E4", fontSize: 9, letterSpacing: 1.1, fontFamily: fonts.bodyBold },

  hero: { marginBottom: spacing.xl },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.md },
  liveDot: {
    width: 7, height: 7, borderRadius: 4, backgroundColor: "#5EEAD4",
    shadowColor: "#5EEAD4", shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 },
  },
  badgeText: { color: "rgba(153,246,228,0.92)", fontSize: 10, letterSpacing: 1.8, fontFamily: fonts.bodyBold },
  heroTitle: {
    color: "#FFFFFF", fontSize: 38, lineHeight: 44, fontFamily: fonts.display,
    letterSpacing: -1.2,
  },
  heroSub: {
    color: "rgba(226,232,255,0.74)", fontSize: typography.size.base, lineHeight: 23,
    marginTop: spacing.md, fontFamily: fonts.body, maxWidth: 420,
  },
  highlightRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.lg },
  highlight: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingVertical: 6, paddingHorizontal: spacing.md,
    borderRadius: radii.pill, backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1, borderColor: "rgba(255,255,255,0.10)",
  },
  highlightDot: { width: 6, height: 6, borderRadius: 3, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  highlightText: { color: "rgba(237,242,255,0.9)", fontSize: 11, fontFamily: fonts.bodySemiBold },

  card: {
    backgroundColor: "rgba(13, 21, 44, 0.86)",
    borderRadius: radii.xxl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 255, 0.2)",
    shadowColor: "#020617",
    shadowOpacity: 0.55,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 18 },
    elevation: 12,
    overflow: "hidden",
  },
  footRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: spacing.lg },
  footnote: { color: "rgba(226,232,255,0.58)", fontSize: typography.size.xs, fontFamily: fonts.body },
}));
