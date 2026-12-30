import React, { useEffect, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { colors, fonts, gradients, shadows, typography, createThemedStyles } from "../theme";

/**
 * The SOS core: a luminous gradient button orbited by radar rings.
 * - breathes/pulses while armed
 * - shows the cancel countdown
 * - switches to a calm success state once resolved
 */
export default function SosButton({
  onPress,
  countdown = null,
  disabled = false,
  busy = false,
  active = false,
  size = 232,
  label = "SOS",
  sublabel = "Tap for help",
}) {
  const [pulse] = useState(() => new Animated.Value(0));
  const [pulse2] = useState(() => new Animated.Value(0));
  const [spin] = useState(() => new Animated.Value(0));
  const [scale] = useState(() => new Animated.Value(1));

  const quiet = disabled || active || countdown !== null;

  useEffect(() => {
    if (quiet) {
      pulse.stopAnimation();
      pulse2.stopAnimation();
      pulse.setValue(0);
      pulse2.setValue(0);
      return undefined;
    }
    const makeLoop = (value) => {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(value, {
            toValue: 1,
            duration: 2000,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(value, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
      return loop;
    };
    const l1 = makeLoop(pulse);
    let l2 = null;
    const timer = setTimeout(() => {
      if (!quiet) l2 = makeLoop(pulse2);
    }, 1000);
    return () => {
      clearTimeout(timer);
      l1.stop();
      if (l2) l2.stop();
    };
  }, [pulse, pulse2, quiet]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 16000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);

  useEffect(() => {
    Animated.spring(scale, {
      toValue: countdown !== null ? 0.93 : 1,
      useNativeDriver: true,
      friction: 6,
    }).start();
  }, [countdown, scale]);

  const ringOpacity = pulse.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.5, 0] });
  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.42] });
  const ring2Opacity = pulse2.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.38, 0] });
  const ring2Scale = pulse2.interpolate({ inputRange: [0, 1], outputRange: [1, 1.42] });
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const rotateReverse = spin.interpolate({ inputRange: [0, 1], outputRange: ["360deg", "0deg"] });

  const fill = active ? gradients.success : countdown !== null ? gradients.warning : gradients.danger;
  const glow = active ? shadows.primary : countdown !== null ? shadows.primary : shadows.sos;
  const orbitSize = size + 46;
  const innerSize = size - 30;

  return (
    <View style={[s.wrap, { width: size + 108, height: size + 104 }]}>
      {/* radar pulses */}
      {!quiet ? (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              s.pulseRing,
              {
                width: size, height: size, borderRadius: size / 2,
                borderColor: colors.danger, opacity: ringOpacity, transform: [{ scale: ringScale }],
              },
            ]}
          />
          <Animated.View
            pointerEvents="none"
            style={[
              s.pulseRing,
              {
                width: size, height: size, borderRadius: size / 2,
                borderColor: colors.danger, opacity: ring2Opacity, transform: [{ scale: ring2Scale }],
              },
            ]}
          />
        </>
      ) : null}

      {/* orbit ring with satellite dots */}
      <Animated.View
        pointerEvents="none"
        style={[
          s.orbit,
          {
            width: orbitSize, height: orbitSize, borderRadius: orbitSize / 2,
            borderColor: active ? colors.successBorder : colors.glassBorder,
            transform: [{ rotate }],
          },
        ]}
      >
        <View style={[s.satellite, { backgroundColor: active ? colors.success : colors.accent, shadowColor: active ? colors.success : colors.accent }]} />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[
          s.orbit,
          {
            width: orbitSize - 26, height: orbitSize - 26, borderRadius: (orbitSize - 26) / 2,
            borderColor: active ? "transparent" : "rgba(124,108,255,0.16)",
            transform: [{ rotate: rotateReverse }],
          },
        ]}
      >
        {!active ? <View style={[s.satelliteSmall, { backgroundColor: colors.primary, shadowColor: colors.primary }]} /> : null}
      </Animated.View>

      {/* halo under the core */}
      <View
        pointerEvents="none"
        style={[
          s.halo,
          {
            width: size - 18, height: size - 18, borderRadius: (size - 18) / 2,
            backgroundColor: active ? colors.success : countdown !== null ? colors.warning : colors.danger,
          },
        ]}
      />

      <Animated.View style={{ transform: [{ scale }] }}>
        <Pressable
          onPress={onPress}
          disabled={disabled || busy}
          accessibilityRole="button"
          accessibilityLabel={countdown !== null ? `SOS sending in ${countdown} seconds` : label}
          style={[s.coreShell, { width: size, height: size, borderRadius: size / 2 }, glow, (disabled || busy) && { opacity: 0.72 }]}
        >
          <LinearGradient colors={fill} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={[s.core, { borderRadius: size / 2 }]}>
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(255,255,255,0.34)", "rgba(255,255,255,0.04)", "rgba(0,0,0,0.10)"]}
              start={{ x: 0.1, y: 0 }}
              end={{ x: 0.9, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={[s.innerLine, { width: innerSize, height: innerSize, borderRadius: innerSize / 2 }]} />
            <View style={s.inner}>
              {countdown !== null ? (
                <>
                  <Text style={[s.countdown, { fontSize: Math.round(size * 0.32) }]}>{countdown}</Text>
                  <Text style={s.countdownLabel}>Sending…</Text>
                </>
              ) : (
                <>
                  <View style={s.shieldChip}>
                    <Ionicons name={active ? "shield-checkmark" : "shield-half"} size={15} color="rgba(255,255,255,0.95)" />
                  </View>
                  <Text style={[s.label, { fontSize: Math.round(size * 0.215) }]}>{active ? "SAFE" : label}</Text>
                  <Text style={s.sublabel}>{active ? "Alert resolved" : busy ? "Connecting…" : sublabel}</Text>
                </>
              )}
            </View>
          </LinearGradient>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = createThemedStyles((colors) => ({
  wrap: { alignItems: "center", justifyContent: "center" },
  pulseRing: { position: "absolute", borderWidth: 1.5 },
  orbit: { position: "absolute", borderWidth: 1, borderStyle: "dashed" },
  satellite: {
    position: "absolute", top: -4, left: "50%", marginLeft: -4,
    width: 8, height: 8, borderRadius: 4, shadowOpacity: 0.95, shadowRadius: 8, shadowOffset: { width: 0, height: 0 },
  },
  satelliteSmall: {
    position: "absolute", bottom: 4, left: "50%", marginLeft: -3,
    width: 6, height: 6, borderRadius: 3, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 },
  },
  halo: { position: "absolute", opacity: 0.18 },
  coreShell: { padding: 8, backgroundColor: "rgba(8,12,28,0.72)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)" },
  core: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  innerLine: { position: "absolute", borderWidth: 1, borderColor: "rgba(255,255,255,0.22)" },
  inner: { alignItems: "center", justifyContent: "center" },
  shieldChip: {
    width: 30, height: 30, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center", justifyContent: "center", marginBottom: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.22)",
  },
  label: {
    color: colors.white,
    fontFamily: fonts.display,
    letterSpacing: 3,
    textShadowColor: "rgba(80,0,20,0.35)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  sublabel: {
    color: "rgba(255,255,255,0.92)",
    fontSize: typography.size.sm,
    fontWeight: typography.weight.semiBold,
    fontFamily: fonts.bodySemiBold,
    marginTop: 4,
    letterSpacing: 0.3,
  },
  countdown: { color: colors.white, fontFamily: fonts.display, lineHeight: 84 },
  countdownLabel: {
    color: "rgba(255,255,255,0.95)",
    fontSize: typography.size.sm,
    fontWeight: typography.weight.bold,
    textTransform: "uppercase",
    letterSpacing: 1.4,
    fontFamily: fonts.bodyBold,
  },
}));
