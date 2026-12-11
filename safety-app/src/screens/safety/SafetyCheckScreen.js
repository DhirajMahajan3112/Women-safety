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
import { colors, spacing, typography } from "../../theme";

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
      <AppHeader title="Safety check" subtitle="How risky is your current surroundings?" />

      <Card style={s.resultCard}>
        {error ? (
          <ErrorState message={error} onRetry={runCheck} title="Safety check failed" />
        ) : result ? (
          <>
            <View style={s.resultHead}>
              <View style={s.flex}>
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
              <Text style={[s.score, { color: scoreColor(result.risk) }]}>
                {Math.round((result.level + 1) * 33)}%
              </Text>
              <Text style={s.scoreLabel}>estimated risk</Text>
            </View>

            <View style={s.advice}>
              {(ADVICE[result.risk] || ADVICE.Medium).map((tip) => (
                <View key={tip} style={s.tipRow}>
                  <Ionicons name="shield-checkmark-outline" size={16} color={colors.primary} />
                  <Text style={s.tip}>{tip}</Text>
                </View>
              ))}
            </View>

            <Text style={s.modelNote}>
              Assessment by the trained risk model ({result.model === "random_forest" ? "random forest" : "rule based"}).
            </Text>
          </>
        ) : (
          <Text style={s.resultSub}>Running your first assessment…</Text>
        )}
      </Card>

      <Card style={s.inputsCard}>
        <Text style={s.inputTitle}>How is the area right now?</Text>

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

const s = StyleSheet.create({
  flex: { flex: 1 },
  resultCard: { marginBottom: spacing.base },
  resultHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  resultTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  resultSub: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },

  scoreWrap: { alignItems: "center", marginVertical: spacing.lg },
  score: { fontSize: typography.size.hero, fontWeight: typography.weight.black, letterSpacing: -1 },
  scoreLabel: { fontSize: typography.size.sm, color: colors.textMuted, textTransform: "uppercase", letterSpacing: 1 },

  advice: { gap: spacing.sm },
  tipRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  tip: { flex: 1, color: colors.textMuted, fontSize: typography.size.base, lineHeight: 20 },
  modelNote: {
    marginTop: spacing.base,
    fontSize: typography.size.xs,
    color: colors.textSubtle,
    textTransform: "capitalize",
  },

  inputsCard: { marginBottom: spacing.base },
  inputTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text, marginBottom: spacing.base },
  label: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.semiBold,
    color: colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
  },
  labelSpaced: { marginTop: spacing.base },
  runBtn: { marginTop: spacing.base },
  hint: { marginTop: spacing.md, fontSize: typography.size.xs, color: colors.textSubtle, lineHeight: 16 },
});
