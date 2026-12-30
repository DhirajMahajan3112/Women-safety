import React from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { gradients } from "../theme";

/** Gradient shield emblem used on splash, auth and profile surfaces. */
export default function BrandMark({ size = 58, iconSize, glow = true }) {
  const radius = Math.round(size * 0.32);
  return (
    <View style={[s.wrap, { width: size, height: size }, glow && s.glow]}>
      <LinearGradient
        colors={gradients.primary}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[s.fill, { borderRadius: radius }]}
      >
        <LinearGradient
          colors={["rgba(255,255,255,0.38)", "rgba(255,255,255,0)"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.8, y: 0.9 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={[s.ring, { borderRadius: radius - 5 }]}>
          <Ionicons name="shield-checkmark" size={iconSize || Math.round(size * 0.5)} color="#FFFFFF" />
        </View>
      </LinearGradient>
      <View style={[s.spark, { width: size * 0.2, height: size * 0.2, borderRadius: size * 0.1 }]} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "relative" },
  glow: {
    shadowColor: "#7C6CFF",
    shadowOpacity: 0.55,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  fill: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  ring: {
    ...StyleSheet.absoluteFillObject,
    margin: 5,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  spark: {
    position: "absolute",
    top: -3,
    right: -3,
    backgroundColor: "#5EEAD4",
    borderWidth: 2,
    borderColor: "#070C1C",
    shadowColor: "#5EEAD4",
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
});
