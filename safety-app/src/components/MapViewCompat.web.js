import React from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing, typography } from "../theme";

/**
 * Web fallback: react-native-maps is not supported on web in this setup.
 * Shows a helpful placeholder with a link to open the location in Google Maps.
 */
export default function MapViewCompat({ initialRegion, style, children }) {
  const lat = initialRegion?.latitude;
  const lng = initialRegion?.longitude;
  const url = lat != null && lng != null
    ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
    : "https://www.google.com/maps";

  return (
    <View style={[styles.wrap, style]}>
      <View style={styles.inner}>
        <Ionicons name="map-outline" size={28} color={colors.primary} />
        <Text style={styles.title}>Map view</Text>
        <Text style={styles.text}>
          Interactive native maps are available on Android/iOS. On web, use the places list below or open Maps.
        </Text>
        <Text style={styles.link} onPress={() => Linking.openURL(url)} accessibilityRole="link">
          Open in Google Maps
        </Text>
      </View>
      {/* Render children hidden for API compatibility (markers aren't shown on web fallback) */}
      <View style={{ display: "none" }}>{children}</View>
    </View>
  );
}

export function Marker() { return null; }
export function Polyline() { return null; }

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.surfaceSunken, alignItems: "center", justifyContent: "center", minHeight: 180 },
  inner: { alignItems: "center", padding: spacing.lg, gap: 6 },
  title: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  text: { fontSize: typography.size.sm, color: colors.textMuted, textAlign: "center", lineHeight: 18 },
  link: { color: colors.primary, fontWeight: typography.weight.bold, marginTop: 4 },
});
