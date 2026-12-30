/**
 * Lightweight floating toast used for confirmations and errors.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { colors, fonts, gradients, radii, shadows, spacing, typography, createThemedStyles } from "../theme";

const ToastContext = createContext(null);

function getTones() {
  return {
    success: { gradient: gradients.success, icon: "checkmark-circle" },
    error: { gradient: gradients.danger, icon: "alert-circle" },
    info: { gradient: gradients.primary, icon: "information-circle" },
    warning: { gradient: gradients.warning, icon: "warning" },
  };
}

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const [anim] = useState(() => new Animated.Value(0));
  const timer = useRef(null);

  const hide = useCallback(() => {
    Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() =>
      setToast(null)
    );
    if (timer.current) clearTimeout(timer.current);
  }, [anim]);

  const show = useCallback(
    (message, tone = "info", duration = 2600) => {
      if (!message) return;
      if (timer.current) clearTimeout(timer.current);
      setToast({ message, tone });
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
      timer.current = setTimeout(hide, duration);
    },
    [anim, hide]
  );

  useEffect(() => () => timer.current && clearTimeout(timer.current), []);

  const value = useMemo(() => ({ show, hide }), [show, hide]);

  const tone = getTones()[toast?.tone] || getTones().info;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[
            s.wrap,
            {
              opacity: anim,
              transform: [
                { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-28, 0] }) },
                { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) },
              ],
            },
          ]}
        >
          <View style={s.toast}>
            <LinearGradient
              colors={["rgba(255,255,255,0.10)", "rgba(255,255,255,0)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient colors={tone.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.badge}>
              <Ionicons name={tone.icon} size={16} color={colors.white} />
            </LinearGradient>
            <Text style={s.text}>{toast.message}</Text>
          </View>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

const s = createThemedStyles((colors) => ({
  wrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingTop: 54,
    paddingHorizontal: spacing.base,
    zIndex: 999,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: 460,
    width: "100%",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.base,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    overflow: "hidden",
    ...shadows.raised,
  },
  badge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    marginRight: spacing.sm + 2,
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    color: colors.text,
    fontSize: typography.size.sm + 0.5,
    fontWeight: typography.weight.semiBold,
    fontFamily: fonts.bodySemiBold,
    flexShrink: 1,
    lineHeight: 19,
  },
}));

export default ToastContext;
