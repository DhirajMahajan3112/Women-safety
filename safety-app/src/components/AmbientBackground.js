import React, { useEffect, useState } from "react";
import { Animated, Dimensions, Easing, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { colors } from "../theme";

function withAlpha(hex, alpha) {
  const clean = String(hex || "").replace("#", "");
  if (clean.length !== 6) return hex;
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${clean}${a}`;
}

function Orb({ size, color, style, driftX, driftY, duration, delay = 0, opacity = 0.55 }) {
  const [anim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let loop;
    const start = () => {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(anim, {
            toValue: 1,
            duration,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
    };
    const timer = setTimeout(start, delay);
    return () => {
      clearTimeout(timer);
      if (loop) loop.stop();
    };
  }, [anim, duration, delay]);

  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [0, driftX] });
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, driftY] });
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        s.orb,
        { width: size, height: size, borderRadius: size / 2, opacity, transform: [{ translateX }, { translateY }, { scale }] },
        style,
      ]}
    >
      <LinearGradient
        colors={[withAlpha(color, 0.95), withAlpha(color, 0.28), withAlpha(color, 0)]}
        start={{ x: 0.25, y: 0.2 }}
        end={{ x: 0.85, y: 0.9 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

/**
 * Fixed aurora layer behind every screen: drifting light orbs and a faint
 * precision grid that gives the UI its 2026 "safety intelligence" feel.
 */
export default function AmbientBackground({ intensity = 1 }) {
  const { width, height } = Dimensions.get("window");
  const big = Math.max(width, 420);
  const orbSize = Math.min(Math.max(big * 0.95, 360), 560);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={[colors.bg, colors.bgDeep, colors.bg]}
        locations={[0, 0.55, 1]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {/* precision grid */}
      <View style={StyleSheet.absoluteFill}>
        {Array.from({ length: 9 }).map((_, i) => (
          <View key={`v${i}`} style={[s.vLine, { left: `${(i + 1) * 10}%`, backgroundColor: colors.gridLine }]} />
        ))}
        {Array.from({ length: Math.max(8, Math.ceil(height / 110)) }).map((_, i) => (
          <View key={`h${i}`} style={[s.hLine, { top: i * 110 + 40, backgroundColor: colors.gridLine }]} />
        ))}
      </View>

      {/* aurora orbs */}
      <Orb
        size={orbSize}
        color={colors.orbA}
        opacity={0.42 * intensity}
        style={{ top: -orbSize * 0.48, right: -orbSize * 0.42 }}
        driftX={-28}
        driftY={22}
        duration={9000}
      />
      <Orb
        size={orbSize * 0.82}
        color={colors.orbB}
        opacity={0.25 * intensity}
        style={{ top: height * 0.24, left: -orbSize * 0.5 }}
        driftX={34}
        driftY={-26}
        duration={11000}
        delay={700}
      />
      <Orb
        size={orbSize * 0.72}
        color={colors.orbC}
        opacity={0.2 * intensity}
        style={{ bottom: -orbSize * 0.32, right: -orbSize * 0.3 }}
        driftX={-22}
        driftY={-30}
        duration={12500}
        delay={1200}
      />
    </View>
  );
}

const s = StyleSheet.create({
  orb: { position: "absolute", overflow: "hidden" },
  vLine: { position: "absolute", top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  hLine: { position: "absolute", left: 0, right: 0, height: StyleSheet.hairlineWidth },
});
