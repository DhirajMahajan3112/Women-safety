import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import AppHeader from "../../components/AppHeader";
import { RiskBadge } from "../../components/Badge";
import { SegmentedControl } from "../../components/List";
import { ErrorState } from "../../components/EmptyState";
import { riskApi } from "../../api/endpoints";
import { getCurrentPosition, getAreaName } from "../../utils/location";
import { colors, fonts, spacing, typography, createThemedStyles } from "../../theme";

const CROWD = [
  { label: "Empty", value: 0 },
  { label: "Normal", value: 1 },
  { label: "Crowded", value: 2 },
];

const LIGHT = [
  { label: "Well lit", value: 1 },
  { label: "Poorly lit", value: 0 },
];

const ADVICE = {
  Low: [
    "Well-lit, populated areas are the safest place to be.",
    "Keep your phone charged and stay aware of your surroundings.",
  ],
  Medium: [
    "Avoid isolated shortcuts and deserted streets.",
    "Share your live location with a contact while you travel.",
    "Stay on well-lit main roads.",
  ],
  High: [
    "Move to a well-lit, populated area as soon as possible.",
    "Call 112 or 1091 if you feel unsafe.",
    "Let someone know your route and expected arrival time.",
    "Keep your phone battery and a charged power bank with you.",
  ],
};

export default function SafetyCheckScreen() {
  const [crowd, setCrowd] = useState(1);
  const [light, setLight] = useState(1);
  const [result, setResult] = useState(null);
  const [area, setArea] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const pos = await getCurrentPosition();
      if (!pos) {
        setError("We could not read your location. Enable location services and try again.");
        setLoading(false);
        return;
      }
      const res = await riskApi.predict({ lat: pos.lat, lng: pos.lng, crowd, light });
      setResult(res);
      const name = await getAreaName(pos.lat, pos.lng);
      setArea(name);

      // Keep a local safety journal on the backend for the history tab.
      try {
        await riskApi.logCheckin({
          lat: pos.lat,
          lng: pos.lng,
          risk_level: res.level,
          hour: res.hour,
          day: res.day,
          crowd,
          light,
        });
      } catch (e) {
        /* journalling is optional */
      }
    } catch (e) {
      setError(e.message || "Could not complete the safety check.");
    } finally {
      setLoading(false);
    }
  }, [crowd, light]);

  useEffect(() => {
    runCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Screen>
      <AppHeader eyebrow="AI RISK SCAN" title="Safety check" subtitle="How safe are your surroundings right now?" />

      <Card style={s.resultCard} glow={result?.risk === "High"}>
        {error ? (
          <ErrorState message={error} onRetry={runCheck} title="Safety check failed" />
        ) : result ? (
          <>
            <View style={s.resultHead}>
              <View style={s.flex}>
                <Text style={s.scanKicker}>LIVE ENVIRONMENT READOUT</Text>
                <Text style={s.resultTitle}>{area ? `Around ${area}` : "Current area"}</Text>
                <Text style={s.resultSub}>
                  {new Date().toLocaleString(undefined, {
                    weekday: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Text>
              </View>
              <RiskBadge level={result.risk} />
            </View>

            <View style={s.scoreWrap}>
              <View style={[s.dial, { borderColor: `${scoreColor(result.risk)}26` }]}>
                <View
                  style={[
                    s.dialArc,
                    {
                      borderTopColor: scoreColor(result.risk),
                      borderRightColor: result.risk === "Low" ? "transparent" : scoreColor(result.risk),
                      borderBottomColor: result.risk === "High" ? scoreColor(result.risk) : "transparent",
                      borderLeftColor: result.risk === "High" ? scoreColor(result.risk) : "transparent",
                      transform: [{ rotate: result.risk === "Low" ? "38deg" : result.risk === "Medium" ? "-45deg" : "0deg" }],
                    },
                  ]}
                />
                <View style={s.dialInner}>
                  <Text style={[s.score, { color: scoreColor(result.risk) }]}>
                    {Math.round((result.level + 1) * 33)}%
                  </Text>
                  <Text style={s.scoreLabel}>risk index</Text>
                </View>
              </View>
            </View>

            <View style={s.advice}>
              {(ADVICE[result.risk] || ADVICE.Medium).map((tip) => (
                <View key={tip} style={s.tipRow}>
                  <View style={s.tipIcon}>
                    <Ionicons name="shield-checkmark" size={13} color={colors.primaryDark} />
                  </View>
                  <Text style={s.tip}>{tip}</Text>
                </View>
              ))}
            </View>

            <View style={s.modelRow}>
              <Ionicons name="hardware-chip-outline" size={13} color={colors.textSubtle} />
              <Text style={s.modelNote}>
                {result.model === "random_forest" ? "Random forest model" : "Rule-based model"} · time, crowd & lighting
              </Text>
            </View>
          </>
        ) : (
          <View style={s.loadingWrap}>
            <Ionicons name="scan-outline" size={26} color={colors.primary} />
            <Text style={s.resultSub}>Running your first assessment…</Text>
          </View>
        )}
      </Card>

      <Card style={s.inputsCard}>
        <Text style={s.inputTitle}>Tune the scan</Text>
        <Text style={s.inputSub}>Tell the model what you can see around you.</Text>

        <Text style={s.label}>People around you</Text>
        <SegmentedControl options={CROWD} value={crowd} onChange={setCrowd} />

        <Text style={[s.label, s.labelSpaced]}>Street lighting</Text>
        <SegmentedControl options={LIGHT} value={light} onChange={setLight} />

        <Button
          label="Run safety check"
          onPress={runCheck}
          loading={loading}
          style={s.runBtn}
          icon={<Ionicons name="scan-outline" size={18} color={colors.white} />}
        />
        <Text style={s.hint}>
          The assessment combines the hour of the day, how crowded and how well lit the area is.
        </Text>
      </Card>
    </Screen>
  );
}

function scoreColor(risk) {
  if (risk === "High") return colors.danger;
  if (risk === "Medium") return colors.warningDark;
  return colors.success;
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
  resultCard: { marginBottom: spacing.base },
  resultHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  scanKicker: { fontSize: 9, letterSpacing: 1.5, color: colors.accent, fontFamily: fonts.bodyBold, marginBottom: 5 },
  resultTitle: { fontSize: typography.size.lg, fontFamily: fonts.heading, color: colors.text, letterSpacing: -0.3 },
  resultSub: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 3, fontFamily: fonts.body },
  loadingWrap: { alignItems: "center", paddingVertical: spacing.xl, gap: spacing.sm },

  scoreWrap: { alignItems: "center", marginVertical: spacing.xl },
  dial: { width: 172, height: 172, borderRadius: 86, borderWidth: 10, alignItems: "center", justifyContent: "center" },
  dialArc: {
    position: "absolute", width: 172, height: 172, borderRadius: 86,
    borderWidth: 10, borderColor: "transparent",
  },
  dialInner: { alignItems: "center", justifyContent: "center" },
  score: { fontSize: 40, fontFamily: fonts.displayBold, letterSpacing: -1.5 },
  scoreLabel: { fontSize: 9, color: colors.textMuted, textTransform: "uppercase", letterSpacing: 1.6, fontFamily: fonts.bodyBold, marginTop: 2 },

  advice: { gap: spacing.sm },
  tipRow: { flexDirection: "row", gap: spacing.sm + 2, alignItems: "flex-start" },
  tipIcon: {
    width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primaryBorder, marginTop: -1,
  },
  tip: { flex: 1, color: colors.textMuted, fontSize: typography.size.sm + 0.5, lineHeight: 21, fontFamily: fonts.body },
  modelRow: {
    flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.base,
    paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border,
  },
  modelNote: { fontSize: typography.size.xs, color: colors.textSubtle, fontFamily: fonts.body, flex: 1 },

  inputsCard: { marginBottom: spacing.base },
  inputTitle: { fontSize: typography.size.lg, fontFamily: fonts.heading, color: colors.text, letterSpacing: -0.3 },
  inputSub: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 3, marginBottom: spacing.lg, fontFamily: fonts.body },
  label: {
    fontSize: 10,
    fontWeight: typography.weight.bold,
    color: colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    marginBottom: spacing.sm,
    fontFamily: fonts.bodyBold,
  },
  labelSpaced: { marginTop: spacing.base + 2 },
  runBtn: { marginTop: spacing.lg },
  hint: { marginTop: spacing.md, fontSize: typography.size.xs, color: colors.textSubtle, lineHeight: 17, fontFamily: fonts.body },
}));
