import React from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, spacing } from "../theme";

/**
 * Page container with the app background and optional scroll.
 * Constrains content width on large screens for comfortable reading.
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
}) {
  const bg = background || colors.bg;
  const { width } = useWindowDimensions();
  const horizontal = padded ? Math.max(spacing.base, Math.min(spacing.xl, width * 0.05)) : 0;
  const innerStyle = [
    { width: "100%", maxWidth, alignSelf: "center", flexGrow: 1 },
    padded && { paddingHorizontal: horizontal, paddingBottom: spacing.xxl },
    contentContainerStyle,
  ];

  if (!scroll) {
    return (
      <SafeAreaView style={[s.safe, { backgroundColor: bg }, style]} edges={edges}>
        <View style={innerStyle}>{children}</View>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={[s.safe, { backgroundColor: bg }, style]} edges={edges}>
      <ScrollView
        contentContainerStyle={innerStyle}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1 },
});
