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
import AsyncStorage from "@react-native-async-storage/async-storage";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import SosButton from "../../components/SosButton";
import { RiskBadge } from "../../components/Badge";
import { QuickAction, StatCard } from "../../components/List";
import FlashlightSOS from "../../components/FlashlightSOS";
import DeviceStatusBar from "../../components/DeviceStatusBar";
import { useAuth } from "../../context/AuthContext";
import { useAlert } from "../../context/AlertContext";
import { useToast } from "../../context/ToastContext";
import { contactsApi, riskApi } from "../../api/endpoints";
import { getCurrentPosition, getAreaName } from "../../utils/location";
import { formatDuration } from "../../utils/format";
import useTicker from "../../hooks/useTicker";
import { startSiren, stopSiren } from "../../utils/safetyTools";
import { colors, radii, spacing, typography } from "../../theme";

const SHAKE_KEY = "@suraksha/shake_enabled";

const RISK_ADVICE = {
  Low: "Conditions look reassuring. Still, stay aware of your surroundings.",
  Medium: "Take extra care - avoid isolated routes and keep your phone charged.",
  High: "High risk area right now. Prefer a well-lit, crowded route and share your plans.",
};

export default function HomeScreen({ navigation }) {
  const { user } = useAuth();
  const { activeAlert, countdown, beginCountdown, cancelCountdown, resolveSOS, starting } = useAlert();
  const toast = useToast();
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

  // ---- actions -----------------------------------------------------------
  const onResolve = async () => {
    const ok = await resolveSOS();
    if (ok) toast.show("Alert closed. Your contacts were informed you are safe.", "success");
  };

  const callNumber = (num) => Linking.openURL(`tel:${num}`).catch(() => {});

  const toggleSiren = async () => {
    try {
      if (sirenOn) { await stopSiren(); setSirenOn(false); toast.show("Siren stopped", "info"); }
      else { await startSiren(); setSirenOn(true); toast.show("Siren playing (vibration fallback if no audio)", "warning"); }
    } catch (e) {
      toast.show("Could not toggle siren", "error");
    }
  };

  const onVoiceCommand = () => {
    Alert.alert(
      "Voice activation",
      "Foreground voice commands are supported where the device/speech service allows it. Say “SOS”, “Help”, “Emergency”, or “Save me” and then tap the SOS button, or use Shake/SOS now.\n\nBackground voice activation is limited by platform permissions.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Trigger SOS", style: "destructive", onPress: () => beginCountdown("voice") },
      ]
    );
  };

  const quickActions = useMemo(
    () => [
      {
        label: "Nearby help",
        icon: <Ionicons name="navigate-circle-outline" size={22} color={colors.primary} />,
        tone: "primary",
        onPress: () => navigation.navigate("Nearby"),
      },
      {
        label: "Safe route",
        icon: <Ionicons name="map-outline" size={22} color={colors.success} />,
        tone: "success",
        onPress: () => navigation.navigate("SafeRoute"),
      },
      {
        label: "Report incident",
        icon: <Ionicons name="document-text-outline" size={22} color={colors.warning} />,
        tone: "warning",
        onPress: () => navigation.navigate("Report"),
      },
      {
        label: "Fake call",
        icon: <Ionicons name="call-outline" size={22} color={colors.info} />,
        tone: "primary",
        onPress: () => navigation.navigate("FakeCall"),
      },
    ],
    [navigation]
  );

  const firstName = (user?.name || "").split(" ")[0] || "there";

  return (
    <Screen>
      <DeviceStatusBar />
      {/* Greeting */}
      <View style={s.topRow}>
        <View style={s.flex}>
          <Text style={s.hello}>Hi {firstName}</Text>
          <Text style={s.sub}>
            {area ? `You are near ${area}` : "Ready to help you stay safe"}
          </Text>
        </View>
        <Pressable style={s.avatar} onPress={() => navigation.navigate("Profile")}>
          <Text style={s.avatarText}>{(user?.name || "?").slice(0, 1).toUpperCase()}</Text>
        </Pressable>
      </View>

      {/* Active alert banner */}
      {activeAlert ? (
        <Card variant="danger" style={s.alertCard}>
          <View style={s.alertHead}>
            <View style={s.pulseDot} />
            <Text style={s.alertTitle}>ALERT ACTIVE</Text>
            <Text style={s.alertTimer}>{formatDuration(elapsed)}</Text>
          </View>
          <Text style={s.alertBody}>
            Your location is being shared with {activeAlert.contacts?.length || "your"} contacts
            every few seconds.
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

      {/* SOS control */}
      {countdown !== null ? (
        <Card style={s.countdownCard}>
          <Text style={s.countdownTitle}>Sending your alert…</Text>
          <Text style={s.countdownBody}>
            Cancel now if this was accidental. Your contacts will only be notified when the
            countdown ends.
          </Text>
          <Button label="Cancel" variant="secondary" onPress={cancelCountdown} />
        </Card>
      ) : (
        <View style={s.sosWrap}>
          <SosButton
            onPress={() => beginCountdown("button")}
            disabled={!!activeAlert}
            busy={starting}
            active={!!activeAlert}
          />
          <Pressable onPress={toggleShake} style={s.shakeRow}>
            <Ionicons
              name={shakeEnabled ? "phone-portrait-outline" : "phone-portrait-outline"}
              size={16}
              color={shakeEnabled ? colors.primary : colors.textSubtle}
            />
            <Text style={[s.shakeText, shakeEnabled && { color: colors.primary }]}>
              Shake to SOS {shakeEnabled ? "on" : "off"} · tap to change
            </Text>
          </Pressable>
        </View>
      )}

      {/* Quick actions */}
      <View style={s.grid}>
        {quickActions.map((a) => (
          <View key={a.label} style={{ width: wide ? "23.5%" : "48%" }}>
            <QuickAction icon={a.icon} label={a.label} tone={a.tone} onPress={a.onPress} />
          </View>
        ))}
      </View>

      <Card style={s.toolsCard}>
        <Text style={s.cardTitle}>Safety tools</Text>
        <Text style={s.cardSub}>Siren, flashlight SOS, voice trigger and quick access</Text>
        <View style={s.toolsRow}>
          <Button label={sirenOn ? "Stop siren" : "Siren"} variant={sirenOn ? "danger" : "secondary"} size="sm" fullWidth={false} style={s.flex} onPress={toggleSiren} icon={<Ionicons name="volume-high-outline" size={16} color={sirenOn ? colors.white : colors.text} />} />
          <Button label="Flash SOS" variant="secondary" size="sm" fullWidth={false} style={s.flex} onPress={() => setFlashSOS(true)} icon={<Ionicons name="flashlight-outline" size={16} color={colors.text} />} />
        </View>
        <View style={[s.toolsRow, { marginTop: spacing.sm }]}>
          <Button label="Voice SOS" variant="secondary" size="sm" fullWidth={false} style={s.flex} onPress={onVoiceCommand} icon={<Ionicons name="mic-outline" size={16} color={colors.text} />} />
          <Button label="Contacts" variant="secondary" size="sm" fullWidth={false} style={s.flex} onPress={() => navigation.navigate("Contacts")} icon={<Ionicons name="people-outline" size={16} color={colors.text} />} />
        </View>
      </Card>

      {/* Status */}
      <View style={[s.statsRow, wide && { gap: spacing.md }]}>
        <StatCard
          icon={<Ionicons name="people-outline" size={17} color={colors.primary} />}
          label="Contacts"
          value={`${contacts.length}/5`}
          tone="primary"
        />
        {!wide ? <View style={s.gap} /> : null}
        <StatCard
          icon={<Ionicons name="shield-checkmark-outline" size={17} color={colors.success} />}
          label="Alerts sent"
          value={`${activeAlert ? 1 : 0}`}
          tone="success"
        />
      </View>

      {/* Risk card */}
      <Card style={s.riskCard}>
        <View style={s.riskHead}>
          <View style={s.flex}>
            <Text style={s.cardTitle}>Current area risk</Text>
            <Text style={s.cardSub}>Based on time, lighting and crowd around you</Text>
          </View>
          {risk ? <RiskBadge level={risk.risk} /> : null}
        </View>
        {risk ? (
          <Text style={s.riskAdvice}>{RISK_ADVICE[risk.risk] || RISK_ADVICE.Medium}</Text>
        ) : (
          <Text style={s.riskAdvice}>Pulling in the latest assessment…</Text>
        )}
        <Button
          label="Run full safety check"
          variant="soft"
          size="sm"
          onPress={() => navigation.navigate("Safety")}
        />
      </Card>

      {/* Emergency numbers */}
      <Card style={s.helplineCard}>
        <Text style={s.cardTitle}>Emergency helplines</Text>
        <Text style={s.cardSub}>Tap to call. Use the live alert screen for one-tap 112 during SOS.</Text>
        <View style={s.helplineRow}>
          {[
            { n: "112", l: "All" },
            { n: "100", l: "Police" },
            { n: "1091", l: "Women" },
            { n: "108", l: "Ambulance" },
          ].map((h) => (
            <Pressable key={h.n} onPress={() => callNumber(h.n)} style={s.helpline} accessibilityRole="button" accessibilityLabel={`Call ${h.l} helpline ${h.n}`}>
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

const s = StyleSheet.create({
  flex: { flex: 1 },
  gap: { width: spacing.md },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: spacing.md,
    paddingBottom: spacing.base,
    gap: spacing.md,
  },
  hello: { fontSize: typography.size.xl, fontWeight: typography.weight.extraBold, color: colors.text },
  sub: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.white, fontWeight: typography.weight.bold, fontSize: typography.size.md },

  alertCard: { marginBottom: spacing.base, borderColor: colors.dangerBorder },
  alertHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  pulseDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  alertTitle: { color: colors.dangerDark, fontWeight: typography.weight.black, fontSize: typography.size.md, flex: 1 },
  alertTimer: { color: colors.dangerDark, fontWeight: typography.weight.bold, fontVariant: ["tabular-nums"] },
  alertBody: { color: colors.dangerDark, marginTop: spacing.sm, fontSize: typography.size.base, lineHeight: 20 },
  alertActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.base },

  countdownCard: { marginTop: spacing.lg },
  countdownTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  countdownBody: { fontSize: typography.size.base, color: colors.textMuted, marginVertical: spacing.md, lineHeight: 20 },

  sosWrap: { alignItems: "center", marginVertical: spacing.lg },
  shakeRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginTop: spacing.sm },
  shakeText: { fontSize: typography.size.sm, color: colors.textSubtle, fontWeight: typography.weight.medium },

  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: spacing.md, marginTop: spacing.sm },
  toolsCard: { marginTop: spacing.base },
  toolsRow: { flexDirection: "row", gap: spacing.sm },
  statsRow: { flexDirection: "row", marginTop: spacing.base },

  riskCard: { marginTop: spacing.base },
  riskHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  cardTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  cardSub: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },
  riskAdvice: { fontSize: typography.size.base, color: colors.textMuted, marginVertical: spacing.md, lineHeight: 21 },

  helplineCard: { marginTop: spacing.base },
  helplineRow: { flexDirection: "row", marginTop: spacing.md, gap: spacing.sm },
  helpline: {
    flex: 1,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    alignItems: "center",
  },
  helplineNum: { color: colors.dangerDark, fontWeight: typography.weight.black, fontSize: typography.size.lg },
  helplineLabel: { color: colors.dangerDark, fontSize: typography.size.xs, marginTop: 2, fontWeight: typography.weight.semiBold },
});
