/**
 * Lightweight toast used for confirmations and errors.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { colors, radii, shadows, spacing, typography } from "../theme";

const ToastContext = createContext(null);

const TONES = {
  success: { bg: colors.success, icon: "✓" },
  error: { bg: colors.danger, icon: "!" },
  info: { bg: colors.text, icon: "i" },
  warning: { bg: colors.warningDark, icon: "!" },
};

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

  const tone = TONES[toast?.tone] || TONES.info;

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
                { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) },
              ],
            },
          ]}
        >
          <View style={[s.toast, { backgroundColor: tone.bg }]}>
            <View style={s.dot}>
              <Text style={s.dotText}>{tone.icon}</Text>
            </View>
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

const s = StyleSheet.create({
  wrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingTop: 54,
    zIndex: 999,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: "92%",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.base,
    borderRadius: radii.lg,
    ...shadows.raised,
  },
  dot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    marginRight: spacing.sm,
    backgroundColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  dotText: { color: colors.white, fontWeight: typography.weight.bold, fontSize: typography.size.sm },
  text: {
    color: colors.white,
    fontSize: typography.size.base,
    fontWeight: typography.weight.semiBold,
    flexShrink: 1,
  },
});

export default ToastContext;
