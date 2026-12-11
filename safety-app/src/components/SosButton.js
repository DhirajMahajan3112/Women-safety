import React, { useEffect, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, shadows, typography } from "../theme";

/**
 * The big SOS control.
 * - pulses while idle
 * - shows the cancel countdown
 * - disables itself while an alert is already running
 */
export default function SosButton({
  onPress,
  countdown = null,
  disabled = false,
  busy = false,
  active = false,
  size = 240,
  label = "SOS",
  sublabel = "Tap for help",
}) {
  // Animated values are created once and never re-created on a re-render.
  const [pulse] = useState(() => new Animated.Value(0));
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (disabled || active) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1600,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, disabled, active]);

  useEffect(() => {
    Animated.spring(scale, {
      toValue: countdown !== null ? 0.92 : 1,
      useNativeDriver: true,
      friction: 6,
    }).start();
  }, [countdown, scale]);

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.28] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] });

  const bg = active ? colors.success : countdown !== null ? colors.warningDark : colors.danger;
  const radius = size / 2;

  return (
    <View style={[s.wrap, { width: size + 60, height: size + 60 }]}>
      {!active && countdown === null ? (
        <Animated.View
          pointerEvents="none"
          style={[
            s.ring,
            {
              width: size,
              height: size,
              borderRadius: radius,
              backgroundColor: colors.danger,
              opacity: ringOpacity,
              transform: [{ scale: ringScale }],
            },
          ]}
        />
      ) : null}

      <Animated.View style={{ transform: [{ scale }] }}>
        <Pressable
          onPress={onPress}
          disabled={disabled || busy}
          accessibilityRole="button"
          accessibilityLabel={countdown !== null ? `SOS sending in ${countdown} seconds` : label}
          style={[
            s.button,
            { width: size, height: size, borderRadius: radius, backgroundColor: bg },
            shadows.sos,
            (disabled || busy) && { opacity: 0.75 },
          ]}
        >
          <View style={s.inner}>
            {countdown !== null ? (
              <>
                <Text style={s.countdown}>{countdown}</Text>
                <Text style={s.countdownLabel}>Sending…</Text>
              </>
            ) : (
              <>
                <Text style={s.label}>{active ? "SAFE" : label}</Text>
                <Text style={s.sublabel}>{active ? "Alert resolved" : sublabel}</Text>
              </>
            )}
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute" },
  button: { alignItems: "center", justifyContent: "center" },
  inner: { alignItems: "center" },
  label: {
    color: colors.white,
    fontSize: 52,
    fontWeight: typography.weight.black,
    letterSpacing: 2,
  },
  sublabel: {
    color: "rgba(255,255,255,0.85)",
    fontSize: typography.size.sm,
    fontWeight: typography.weight.semiBold,
    marginTop: 2,
  },
  countdown: {
    color: colors.white,
    fontSize: 76,
    fontWeight: typography.weight.black,
    lineHeight: 82,
  },
  countdownLabel: {
    color: "rgba(255,255,255,0.9)",
    fontSize: typography.size.sm,
    fontWeight: typography.weight.bold,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
});
