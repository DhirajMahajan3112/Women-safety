import React, { useEffect, useRef, useState } from "react";
import { Animated, Pressable, Text, Vibration, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AppHeader from "../../components/AppHeader";
import { colors, radii, spacing, typography, createThemedStyles } from "../../theme";

const TIMER_OPTIONS = [
  { label: "5 sec", value: 5 },
  { label: "15 sec", value: 15 },
  { label: "30 sec", value: 30 },
  { label: "1 min", value: 60 },
  { label: "2 min", value: 120 },
];

function IncomingCall({ callerName, onAccept, onDecline }) {
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Vibration.vibrate([0, 800, 400, 800], true);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.06, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => {
      Vibration.cancel();
      loop.stop();
    };
  }, [pulse]);

  return (
    <LinearGradient colors={["#0F172A", "#1E293B", "#111827"]} style={s.callBg}>
      <SafeAreaView style={s.callSafe}>
        <View style={s.callTop}>
          <Text style={s.callStatus}>Incoming call</Text>
          <Animated.View style={[s.callAvatar, { transform: [{ scale: pulse }] }]}>
            <Ionicons name="person" size={42} color={colors.white} />
          </Animated.View>
          <Text style={s.callerName}>{callerName || "Unknown"}</Text>
          <Text style={s.callerSub}>Mobile</Text>
        </View>
        <View style={s.callActions}>
          <Pressable style={[s.callBtn, s.decline]} onPress={onDecline} accessibilityLabel="Decline fake call">
            <Ionicons name="call" size={28} color={colors.white} style={{ transform: [{ rotate: "135deg" }] }} />
            <Text style={s.callBtnText}>Decline</Text>
          </Pressable>
          <Pressable style={[s.callBtn, s.accept]} onPress={onAccept} accessibilityLabel="Accept fake call">
            <Ionicons name="call" size={28} color={colors.white} />
            <Text style={s.callBtnText}>Accept</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
}

export default function FakeCallScreen({ navigation }) {
  const [callerName, setCallerName] = useState("Mom");
  const [delay, setDelay] = useState(15);
  const [countdown, setCountdown] = useState(null);
  const [incoming, setIncoming] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); Vibration.cancel(); }, []);

  const schedule = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setIncoming(false);
    setCountdown(delay);
    timerRef.current = setInterval(() => {
      setCountdown((c) => {
        if (c === null) return null;
        if (c <= 1) {
          clearInterval(timerRef.current);
          timerRef.current = null;
          setIncoming(true);
          return null;
        }
        return c - 1;
      });
    }, 1000);
  };

  const cancel = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setCountdown(null);
    setIncoming(false);
    Vibration.cancel();
  };

  if (incoming) {
    return (
      <IncomingCall
        callerName={callerName}
        onAccept={() => { cancel(); navigation.goBack(); }}
        onDecline={() => { cancel(); navigation.goBack(); }}
      />
    );
  }

  return (
    <Screen>
      <AppHeader title="Fake call" subtitle="Schedule a realistic incoming call to exit safely" onBack={() => navigation.goBack()} />
      <Card style={s.card}>
        <Input label="Caller name" value={callerName} onChangeText={setCallerName} placeholder="Mom, Dad, Boss..." />
        <Text style={s.label}>Timer</Text>
        <View style={s.options}>
          {TIMER_OPTIONS.map((opt) => (
            <Pressable key={opt.value} onPress={() => setDelay(opt.value)} style={[s.opt, delay === opt.value && s.optActive]}>
              <Text style={[s.optText, delay === opt.value && s.optTextActive]}>{opt.label}</Text>
            </Pressable>
          ))}
        </View>
        {countdown !== null ? (
          <View style={s.countdownBox}>
            <Text style={s.countdownTitle}>Fake call incoming in</Text>
            <Text style={s.countdownNum}>{countdown}s</Text>
            <Button label="Cancel" variant="secondary" onPress={cancel} />
          </View>
        ) : (
          <Button label="Schedule fake call" onPress={schedule} icon={<Ionicons name="call-outline" size={18} color={colors.white} />} />
        )}
        <Text style={s.note}>Keep your phone handy. The call screen will appear after the timer, with vibration.</Text>
      </Card>
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  card: { marginBottom: spacing.base },
  label: { fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, color: colors.textMuted, marginBottom: spacing.sm },
  options: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.lg },
  opt: { paddingHorizontal: spacing.md, paddingVertical: 8, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceAlt },
  optActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  optText: { color: colors.textMuted, fontWeight: typography.weight.semiBold, fontSize: typography.size.sm },
  optTextActive: { color: colors.white },
  countdownBox: { alignItems: "center", paddingVertical: spacing.lg, gap: spacing.sm },
  countdownTitle: { color: colors.textMuted, fontSize: typography.size.base },
  countdownNum: { color: colors.primary, fontSize: 48, fontWeight: typography.weight.black },
  note: { marginTop: spacing.md, fontSize: typography.size.xs, color: colors.textSubtle, lineHeight: 16 },

  callBg: { flex: 1 },
  callSafe: { flex: 1, justifyContent: "space-between", padding: spacing.xl },
  callTop: { alignItems: "center", marginTop: spacing.xxxl },
  callStatus: { color: "rgba(255,255,255,0.75)", fontSize: typography.size.base, marginBottom: spacing.xl },
  callAvatar: { width: 110, height: 110, borderRadius: 55, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center", marginBottom: spacing.lg },
  callerName: { color: colors.white, fontSize: typography.size.display, fontWeight: typography.weight.bold, textAlign: "center" },
  callerSub: { color: "rgba(255,255,255,0.65)", fontSize: typography.size.base, marginTop: 4 },
  callActions: { flexDirection: "row", justifyContent: "space-around", marginBottom: spacing.xxl },
  callBtn: { width: 78, height: 78, borderRadius: 39, alignItems: "center", justifyContent: "center" },
  decline: { backgroundColor: "#EF4444" },
  accept: { backgroundColor: "#22C55E" },
  callBtnText: { color: colors.white, fontSize: typography.size.xs, marginTop: 6, fontWeight: typography.weight.semiBold },
}));
