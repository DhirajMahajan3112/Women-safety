import React from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, spacing, createThemedStyles } from "../theme";
import AmbientBackground from "./AmbientBackground";

/**
 * Page container: aurora backdrop, safe area and scroll handling.
 * Content is constrained on tablets/desktop for comfortable reading.
 */
export default function Screen({
  children,
  scroll = true,
  padded = true,
  background,
  contentContainerStyle,
  refreshControl,
  style,
  edges = ["top"],
  maxWidth = 720,
  ambient = true,
}) {
  const { width } = useWindowDimensions();
  const horizontal = padded ? Math.max(spacing.base, Math.min(spacing.xl, width * 0.055)) : 0;
  const innerStyle = [
    { width: "100%", maxWidth, alignSelf: "center", flexGrow: 1 },
    padded && { paddingHorizontal: horizontal, paddingBottom: 118 },
    contentContainerStyle,
  ];

  return (
    <View style={[s.root, { backgroundColor: background || colors.bg }, style]}>
      {ambient ? <AmbientBackground /> : null}
      <SafeAreaView style={s.safe} edges={edges}>
        {scroll ? (
          <KeyboardAvoidingView
            style={s.safe}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <ScrollView
              contentContainerStyle={innerStyle}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              refreshControl={refreshControl}
            >
              {children}
            </ScrollView>
          </KeyboardAvoidingView>
        ) : (
          <View style={innerStyle}>{children}</View>
        )}
      </SafeAreaView>
    </View>
  );
}

const s = createThemedStyles(() => ({
  root: { flex: 1 },
  safe: { flex: 1 },
}));
