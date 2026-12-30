import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import SosButton from "../../components/SosButton";
import { RiskBadge } from "../../components/Badge";
import { QuickAction } from "../../components/List";
import FlashlightSOS from "../../components/FlashlightSOS";
import DeviceStatusBar from "../../components/DeviceStatusBar";
import { useAuth } from "../../context/AuthContext";
import { useAlert } from "../../context/AlertContext";
import { useToast } from "../../context/ToastContext";
import { useSettings } from "../../context/SettingsContext";
import { contactsApi, riskApi } from "../../api/endpoints";
import { getCurrentPosition, getAreaName } from "../../utils/location";
import { formatDuration } from "../../utils/format";
import useTicker from "../../hooks/useTicker";
import { startSiren, stopSiren, subscribeSiren, isSirenActive } from "../../utils/safetyTools";
import { colors, fonts, gradients, radii, shadows, spacing, typography, createThemedStyles } from "../../theme";

const SHAKE_KEY = "@suraksha/shake_enabled";

const RISK_ADVICE = {
  Low: "Conditions look reassuring. Still, stay aware of your surroundings.",
  Medium: "Take extra care — avoid isolated routes and keep your phone charged.",
  High: "High risk area right now. Prefer a well-lit, crowded route and share your plans.",
};

function greetingForNow() {
  const hour = new Date().getHours();
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function ToolButton({ icon, label, onPress, active = false, tone = "primary" }) {
  const tint = {
    primary: colors.primary,
    accent: colors.accent,
    danger: colors.danger,
    warning: colors.warning,
    success: colors.success,
  }[tone] || colors.primary;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.tool, pressed && { opacity: 0.72, transform: [{ scale: 0.96 }] }]}
    >
      <LinearGradient
        colors={active ? gradients.danger : [`${tint}26`, `${tint}0A`]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[s.toolIcon, { borderColor: active ? "transparent" : `${tint}55` }]}
      >
        <Ionicons name={icon} size={21} color={active ? "#FFFFFF" : tint} />
      </LinearGradient>
      <Text style={[s.toolLabel, active && { color: colors.dangerDark }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function HomeScreen({ navigation }) {
  const { user } = useAuth();
  const { activeAlert, countdown, beginCountdown, cancelCountdown, resolveSOS, starting } = useAlert();
  const toast = useToast();
  const { settings } = useSettings();
  const { width } = useWindowDimensions();
  const wide = width >= 700;

  const [contacts, setContacts] = useState([]);
  const [risk, setRisk] = useState(null);
  const [area, setArea] = useState(null);
  const [shakeEnabled, setShakeEnabled] = useState(true);
  const [flashSOS, setFlashSOS] = useState(false);
  const [sirenOn, setSirenOn] = useState(false);

  const elapsed = useTicker(activeAlert?.started_at, !!activeAlert);

  // ---- load contacts + current risk -------------------------------------
  const loadContacts = useCallback(async () => {
    try {
      const list = await contactsApi.list();
      setContacts(list || []);
    } catch (e) {
      /* the banner below explains what is missing */
    }
  }, []);

  const loadRisk = useCallback(async () => {
    try {
      const pos = await getCurrentPosition();
      if (!pos) return;
      const res = await riskApi.predict({ lat: pos.lat, lng: pos.lng });
      setRisk(res);
      const name = await getAreaName(pos.lat, pos.lng);
      if (name) setArea(name);
    } catch (e) {
      /* risk is a nice-to-have on the home screen */
    }
  }, []);

  useEffect(() => {
    loadContacts();
    loadRisk();
    AsyncStorage.getItem(SHAKE_KEY)
      .then((v) => setShakeEnabled(v === null ? true : v === "1"))
      .catch(() => {});
  }, [loadContacts, loadRisk]);

  // Shake detection is handled globally (GlobalSafetyListener) so it works across screens.
  const toggleShake = async () => {
    const next = !shakeEnabled;
    setShakeEnabled(next);
    await AsyncStorage.setItem(SHAKE_KEY, next ? "1" : "0").catch(() => {});
    toast.show(next ? "Shake to SOS enabled (foreground)" : "Shake to SOS disabled", "info");
  };

  useEffect(() => subscribeSiren((status) => setSirenOn(!!status.active)), []);

  // ---- actions -----------------------------------------------------------
  const onResolve = async () => {
    const res = await resolveSOS();
    if (res) {
      const smsSent = res.notify?.sms_sent;
      toast.show(
        typeof smsSent === "number"
          ? `Alert closed. Safety SMS sent to ${smsSent} contact(s).`
          : "Alert closed. Contacts were asked to be notified.",
        "success"
      );
    }
  };

  const callNumber = (num) => Linking.openURL(`tel:${num}`).catch(() => {});

  const toggleSiren = async () => {
    try {
      if (isSirenActive()) {
        await stopSiren();
        toast.show("Siren stopped", "info");
      } else {
        const started = await startSiren();
        if (started) toast.show("Siren sounding at full volume (works in silent mode on iOS).", "warning");
        else toast.show("Siren can only play while the app is open.", "info");
      }
    } catch (e) {
      toast.show("Could not toggle siren", "error");
    }
  };

  const onVoiceCommand = () => {
    const phrase = (settings?.voiceWakePhrase || "help suraksha").trim();
    Alert.alert(
      "Voice SOS activation",
      settings?.voiceActivationEnabled
        ? `Voice SOS is ON. Say “${phrase}” clearly near the phone to start the 5-second SOS countdown.\n\nOpen Settings to change your custom phrase, sensitivity, or turn it off.`
        : `Set your own custom phrase (like “${phrase}”) in Settings → Voice SOS activation, and turn the switch on.\n\nIn Expo Go on Android/iOS, your spoken phrase is transcribed by the Suraksha backend (Whisper) so it matches your exact customized word. Make sure the backend is running and reachable from your phone (Profile → Backend server). Exact matching also works in Chrome/Edge on web and in dev builds with expo-speech-recognition.`,
      [
        { text: "Trigger SOS now", style: "destructive", onPress: () => beginCountdown("voice") },
        { text: "Open voice settings", onPress: () => navigation.navigate("Settings") },
        { text: "Close", style: "cancel" },
      ]
    );
  };

  const quickActions = useMemo(
    () => [
      {
        label: "Nearby help",
        hint: "Police · hospitals",
        icon: <Ionicons name="navigate" size={21} color="#FFFFFF" />,
        tone: "primary",
        onPress: () => navigation.navigate("Nearby"),
      },
      {
        label: "Safe route",
        hint: "Risk-ranked paths",
        icon: <Ionicons name="map" size={21} color="#FFFFFF" />,
        tone: "success",
        onPress: () => navigation.navigate("SafeRoute"),
      },
      {
        label: "Report incident",
        hint: "Add photo evidence",
        icon: <Ionicons name="document-text" size={21} color="#FFFFFF" />,
        tone: "warning",
        onPress: () => navigation.navigate("Report"),
      },
      {
        label: "Fake call",
        hint: "Exit any situation",
        icon: <Ionicons name="call" size={21} color="#FFFFFF" />,
        tone: "info",
        onPress: () => navigation.navigate("FakeCall"),
      },
    ],
    [navigation]
  );

  const firstName = (user?.name || "").split(" ")[0] || "there";
  const riskTone = risk?.risk === "High" ? colors.danger : risk?.risk === "Medium" ? colors.warning : colors.success;
  const riskLevelIndex = risk ? (risk.risk === "High" ? 2 : risk.risk === "Medium" ? 1 : 0) : -1;
  const heroTone = activeAlert ? colors.danger : countdown !== null ? colors.warning : colors.primary;

  return (
    <Screen>
      <DeviceStatusBar />

      {/* Greeting */}
      <View style={s.topRow}>
        <View style={s.flex}>
          <View style={s.statusLine}>
            <View style={s.statusDot} />
            <Text style={s.statusText}>{activeAlert ? "EMERGENCY ACTIVE" : "PROTECTION ACTIVE"}</Text>
          </View>
          <Text style={s.hello} numberOfLines={1}>{greetingForNow()}, {firstName}</Text>
          <View style={s.locationRow}>
            <Ionicons name="location" size={12} color={colors.accent} />
            <Text style={s.sub} numberOfLines={1}>
              {area ? `Near ${area}` : "Your safety network is standing by"}
            </Text>
          </View>
        </View>
        <Pressable
          style={({ pressed }) => [s.avatarWrap, pressed && { opacity: 0.8 }]}
          onPress={() => navigation.navigate("Profile")}
          accessibilityLabel="Open profile"
        >
          <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatar}>
            <Text style={s.avatarText}>{(user?.name || "?").slice(0, 1).toUpperCase()}</Text>
          </LinearGradient>
          <View style={s.avatarStatus} />
        </Pressable>
      </View>

      {/* Active alert banner */}
      {activeAlert ? (
        <Card variant="danger" glow style={s.alertCard}>
          <View style={s.alertHead}>
            <View style={s.pulseDot} />
            <Text style={s.alertTitle}>ALERT ACTIVE</Text>
            <Text style={s.alertTimer}>{formatDuration(elapsed)}</Text>
          </View>
          <Text style={s.alertBody}>
            Your location is being shared with {activeAlert.contacts?.length || "your"} contacts
            every few seconds.
            {activeAlert.sms_needs_manual ? " Tap 'Live tracking' to send SMS from your phone — server SMS did not reach everyone." : ""}
          </Text>
          <View style={s.alertActions}>
            <Button
              label="Live tracking"
              variant="danger"
              size="sm"
              fullWidth={false}
              style={s.flex}
              onPress={() => navigation.navigate("ActiveAlert")}
            />
            <Button
              label="I'm safe"
              variant="success"
              size="sm"
              fullWidth={false}
              style={s.flex}
              onPress={onResolve}
            />
          </View>
        </Card>
      ) : null}

      {/* SOS core */}
      <View style={[s.sosPanel, activeAlert && { borderColor: colors.dangerBorder }]}>
        <LinearGradient
          pointerEvents="none"
          colors={
            activeAlert
              ? ["rgba(255,77,109,0.20)", "rgba(255,77,109,0.04)", "rgba(0,0,0,0)"]
              : ["rgba(255,77,109,0.14)", "rgba(124,108,255,0.10)", "rgba(0,0,0,0)"]
          }
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={s.sosTop}>
          <View style={s.sosTag}>
            <View style={[s.tagDot, { backgroundColor: heroTone, shadowColor: heroTone }]} />
            <Text style={s.sosTagText}>
              {activeAlert ? "SOS CORE · BROADCASTING" : countdown !== null ? "SOS CORE · ARMING" : "SOS CORE · ARMED"}
            </Text>
          </View>
          <View style={s.sosTag}>
            <Ionicons name="shield-checkmark" size={12} color={colors.success} />
            <Text style={[s.sosTagText, { color: colors.successDark }]}>GPS READY</Text>
          </View>
        </View>

        {countdown !== null ? (
          <View style={s.countdownWrap}>
            <SosButton
              onPress={() => {}}
              countdown={countdown}
              disabled
              size={208}
            />
            <Text style={s.countdownTitle}>Sending your alert in {countdown}s</Text>
            <Text style={s.countdownBody}>
              Cancel now if this was accidental. Your contacts are notified only when the countdown ends.
            </Text>
            <Button label="Cancel alert" variant="secondary" onPress={cancelCountdown} />
          </View>
        ) : (
          <>
            <SosButton
              onPress={() => beginCountdown("button")}
              disabled={!!activeAlert}
              busy={starting}
              active={!!activeAlert}
              size={208}
            />
            <Pressable onPress={toggleShake} style={({ pressed }) => [s.shakePill, pressed && { opacity: 0.75 }]}>
              <Ionicons name="phone-portrait-outline" size={14} color={shakeEnabled ? colors.accent : colors.textSubtle} />
              <Text style={[s.shakeText, shakeEnabled && { color: colors.text }]}>
                Shake to SOS {shakeEnabled ? "ON" : "OFF"}
              </Text>
              <Text style={s.shakeHint}>tap to change</Text>
            </Pressable>
          </>
        )}

        <View style={s.metaStrip}>
          <View style={s.metaItem}>
            <Text style={s.metaLabel}>GUARDIANS</Text>
            <Text style={s.metaValue}>{contacts.length}/5</Text>
          </View>
          <View style={s.metaDivider} />
          <View style={s.metaItem}>
            <Text style={s.metaLabel}>LIVE RISK</Text>
            <Text style={[s.metaValue, risk && { color: riskTone }]}>{risk ? risk.risk : "Scanning"}</Text>
          </View>
          <View style={s.metaDivider} />
          <View style={s.metaItem}>
            <Text style={s.metaLabel}>TRIGGERS</Text>
            <Text style={s.metaValue}>{shakeEnabled ? "Shake + Tap" : "Tap only"}</Text>
          </View>
        </View>
      </View>

      {/* Quick actions */}
      <View style={[s.grid, wide && { gap: spacing.md }]}>
        {quickActions.map((a) => (
          <View key={a.label} style={{ width: wide ? "23.5%" : "48%" }}>
            <QuickAction icon={a.icon} label={a.label} hint={a.hint} tone={a.tone} onPress={a.onPress} style={s.quickTile} />
          </View>
        ))}
      </View>

      {/* Safety toolkit */}
      <Card style={s.toolsCard}>
        <View style={s.cardHeadRow}>
          <View style={s.flex}>
            <Text style={s.cardTitle}>Safety toolkit</Text>
            <Text style={s.cardSub}>Instant tools for tricky moments</Text>
          </View>
          <View style={s.toolkitBadge}>
            <Ionicons name="flash" size={11} color={colors.warning} />
            <Text style={s.toolkitBadgeText}>4 TOOLS</Text>
          </View>
        </View>
        <View style={s.toolsRow}>
          <ToolButton
            icon={sirenOn ? "volume-high" : "volume-high-outline"}
            label={sirenOn ? "Stop siren" : "Siren"}
            tone="danger"
            active={sirenOn}
            onPress={toggleSiren}
          />
          <ToolButton icon="flashlight-outline" label="Flash SOS" tone="warning" onPress={() => setFlashSOS(true)} />
          <ToolButton icon="mic-outline" label="Voice SOS" tone="accent" onPress={onVoiceCommand} />
          <ToolButton icon="people-outline" label="Contacts" tone="primary" onPress={() => navigation.navigate("Contacts")} />
        </View>
      </Card>

      {/* Area risk */}
      <Card style={s.riskCard} glow={risk?.risk === "High"}>
        <View style={s.riskHead}>
          <View style={s.flex}>
            <View style={s.riskKickerRow}>
              <View style={[s.tagDot, { backgroundColor: risk ? riskTone : colors.textSubtle, shadowColor: riskTone }]} />
              <Text style={s.kicker}>AREA INTELLIGENCE</Text>
            </View>
            <Text style={s.cardTitle}>Current area risk</Text>
            <Text style={s.cardSub}>Based on time, lighting and crowd around you</Text>
          </View>
          {risk ? <RiskBadge level={risk.risk} /> : null}
        </View>

        <View style={s.riskMeter}>
          {["Low", "Medium", "High"].map((label, i) => {
            const segTone = i === 0 ? colors.success : i === 1 ? colors.warning : colors.danger;
            const active = i === riskLevelIndex;
            return (
              <View key={label} style={s.riskSegWrap}>
                <View style={[s.riskSeg, { backgroundColor: active ? segTone : `${segTone}26`, opacity: risk && !active && i < riskLevelIndex ? 0.85 : 1 }]} />
                <Text style={[s.riskSegLabel, active && { color: segTone }]}>{label}</Text>
              </View>
            );
          })}
        </View>

        <Text style={s.riskAdvice}>
          {risk ? RISK_ADVICE[risk.risk] || RISK_ADVICE.Medium : "Scanning your surroundings for the latest assessment…"}
        </Text>
        <Button
          label="Run full safety check"
          variant="soft"
          size="sm"
          onPress={() => navigation.navigate("Safety")}
          icon={<Ionicons name="scan-outline" size={16} color={colors.primaryDark} />}
        />
      </Card>

      {/* Emergency helplines */}
      <Card style={s.helplineCard}>
        <View style={s.cardHeadRow}>
          <View style={s.flex}>
            <Text style={s.cardTitle}>Emergency helplines</Text>
            <Text style={s.cardSub}>Tap to call · available 24/7</Text>
          </View>
          <View style={s.livePill}>
            <Ionicons name="call" size={11} color={colors.success} />
            <Text style={[s.toolkitBadgeText, { color: colors.successDark }]}>LIVE</Text>
          </View>
        </View>
        <View style={s.helplineRow}>
          {[
            { n: "112", l: "All-in-one", icon: "shield-checkmark" },
            { n: "100", l: "Police", icon: "shield-half" },
            { n: "1091", l: "Women", icon: "heart" },
            { n: "108", l: "Ambulance", icon: "medkit" },
          ].map((h) => (
            <Pressable
              key={h.n}
              onPress={() => callNumber(h.n)}
              style={({ pressed }) => [s.helpline, pressed && { opacity: 0.75, transform: [{ scale: 0.96 }] }]}
              accessibilityRole="button"
              accessibilityLabel={`Call ${h.l} helpline ${h.n}`}
            >
              <View style={s.helplineIcon}>
                <Ionicons name={h.icon} size={13} color={colors.danger} />
              </View>
              <Text style={s.helplineNum}>{h.n}</Text>
              <Text style={s.helplineLabel}>{h.l}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <FlashlightSOS visible={flashSOS} onClose={() => setFlashSOS(false)} />
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },

  topRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: spacing.xs,
    paddingBottom: spacing.base,
    gap: spacing.md,
  },
  statusLine: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  statusDot: {
    width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success,
    shadowColor: colors.success, shadowOpacity: 0.95, shadowRadius: 6, shadowOffset: { width: 0, height: 0 },
  },
  statusText: { color: colors.successDark, fontSize: 9, letterSpacing: 1.6, fontFamily: fonts.bodyBold },
  hello: { fontSize: 23, lineHeight: 29, fontFamily: fonts.displayBold, color: colors.text, letterSpacing: -0.6 },
  locationRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  sub: { fontSize: typography.size.sm, color: colors.textMuted, fontFamily: fonts.body },
  avatarWrap: { position: "relative", padding: 3 },
  avatar: {
    width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: "rgba(255,255,255,0.35)",
  },
  avatarText: { color: "#FFFFFF", fontFamily: fonts.displayBold, fontSize: typography.size.md },
  avatarStatus: {
    position: "absolute", bottom: 3, right: 3, width: 12, height: 12, borderRadius: 6,
    backgroundColor: colors.success, borderWidth: 2, borderColor: colors.bg,
  },

  alertCard: { marginBottom: spacing.base, borderColor: colors.dangerBorder },
  alertHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  pulseDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  alertTitle: { color: colors.dangerDark, fontWeight: typography.weight.black, fontSize: typography.size.md, flex: 1, fontFamily: fonts.bodyExtraBold, letterSpacing: 0.6 },
  alertTimer: { color: colors.dangerDark, fontWeight: typography.weight.bold, fontVariant: ["tabular-nums"], fontFamily: fonts.bodyBold },
  alertBody: { color: colors.dangerDark, marginTop: spacing.sm, fontSize: typography.size.base, lineHeight: 21, fontFamily: fonts.body },
  alertActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.base },

  sosPanel: {
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.glass,
    paddingTop: spacing.base,
    paddingBottom: spacing.base,
    overflow: "hidden",
    ...shadows.card,
  },
  sosTop: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: spacing.base, gap: spacing.sm,
  },
  sosTag: { flexDirection: "row", alignItems: "center", gap: 6 },
  tagDot: { width: 7, height: 7, borderRadius: 4, shadowOpacity: 0.95, shadowRadius: 7, shadowOffset: { width: 0, height: 0 } },
  sosTagText: { color: colors.textMuted, fontSize: 9, letterSpacing: 1.2, fontFamily: fonts.bodyBold },
  countdownWrap: { alignItems: "center", paddingHorizontal: spacing.base, paddingTop: spacing.sm },
  countdownTitle: { fontSize: typography.size.md, fontFamily: fonts.heading, color: colors.text, marginTop: -4 },
  countdownBody: { fontSize: typography.size.sm, color: colors.textMuted, textAlign: "center", marginVertical: spacing.md, lineHeight: 19, fontFamily: fonts.body, paddingHorizontal: spacing.sm },
  shakePill: {
    flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "center", marginTop: -14,
    paddingHorizontal: spacing.md, paddingVertical: 7, borderRadius: radii.pill,
    backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border,
  },
  shakeText: { fontSize: 11, color: colors.textMuted, fontFamily: fonts.bodySemiBold },
  shakeHint: { fontSize: 10, color: colors.textSubtle, fontFamily: fonts.body },
  metaStrip: {
    flexDirection: "row", alignItems: "stretch",
    marginTop: spacing.base, marginHorizontal: spacing.base, paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  metaItem: { flex: 1, alignItems: "center", gap: 3 },
  metaLabel: { fontSize: 9, letterSpacing: 1.2, color: colors.textSubtle, fontFamily: fonts.bodyBold },
  metaValue: { fontSize: typography.size.sm, color: colors.text, fontFamily: fonts.heading },
  metaDivider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 2 },

  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: spacing.md, marginTop: spacing.base },
  quickTile: { minHeight: 126 },

  toolsCard: { marginTop: spacing.base },
  cardHeadRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  cardTitle: { fontSize: typography.size.md, fontFamily: fonts.heading, color: colors.text, letterSpacing: -0.2 },
  cardSub: { fontSize: typography.size.xs + 0.5, color: colors.textMuted, marginTop: 3, fontFamily: fonts.body },
  toolkitBadge: {
    flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 5,
    borderRadius: radii.pill, backgroundColor: colors.surfaceSunken, borderWidth: 1, borderColor: colors.border,
  },
  livePill: {
    flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 5,
    borderRadius: radii.pill, backgroundColor: colors.successSoft, borderWidth: 1, borderColor: colors.successBorder,
  },
  toolkitBadgeText: { fontSize: 9, letterSpacing: 1, color: colors.textMuted, fontFamily: fonts.bodyBold },
  toolsRow: { flexDirection: "row", marginTop: spacing.lg, gap: spacing.sm },
  tool: { flex: 1, alignItems: "center", gap: 8 },
  toolIcon: { width: 52, height: 52, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  toolLabel: { fontSize: 11, color: colors.textMuted, textAlign: "center", fontFamily: fonts.bodySemiBold },

  riskCard: { marginTop: spacing.base },
  riskHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  riskKickerRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  kicker: { color: colors.textSubtle, fontSize: 9, letterSpacing: 1.4, fontFamily: fonts.bodyBold },
  riskMeter: { flexDirection: "row", gap: 6, marginTop: spacing.base },
  riskSegWrap: { flex: 1, gap: 6 },
  riskSeg: { height: 6, borderRadius: 3 },
  riskSegLabel: { fontSize: 10, color: colors.textSubtle, textAlign: "center", fontFamily: fonts.bodySemiBold },
  riskAdvice: { fontSize: typography.size.sm + 0.5, color: colors.textMuted, marginVertical: spacing.base, lineHeight: 21, fontFamily: fonts.body },

  helplineCard: { marginTop: spacing.base },
  helplineRow: { flexDirection: "row", marginTop: spacing.base, gap: spacing.sm },
  helpline: {
    flex: 1, backgroundColor: colors.dangerSoft, borderRadius: radii.lg, paddingVertical: spacing.md - 2,
    alignItems: "center", borderWidth: 1, borderColor: colors.dangerBorder,
  },
  helplineIcon: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center",
    marginBottom: 6, borderWidth: 1, borderColor: colors.dangerBorder,
  },
  helplineNum: { color: colors.dangerDark, fontFamily: fonts.displayBold, fontSize: typography.size.lg },
  helplineLabel: { color: colors.dangerDark, fontSize: 9, marginTop: 2, fontFamily: fonts.bodySemiBold, textAlign: "center" },
}));
