import React, { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";

import AppHeader from "../../components/AppHeader";
import Badge from "../../components/Badge";
import { EmptyState, ErrorState } from "../../components/EmptyState";
import { Divider, SectionHeader } from "../../components/List";
import { incidentsApi, sosApi } from "../../api/endpoints";
import { formatDateTime, formatDuration, formatRelative, triggerLabel } from "../../utils/format";
import { colors, spacing, typography, createThemedStyles } from "../../theme";

export default function HistoryScreen({ navigation }) {
  const [alerts, setAlerts] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [a, r] = await Promise.all([
        sosApi.history().catch(() => []),
        incidentsApi.list().catch(() => []),
      ]);
      setAlerts(a || []);
      setReports(r || []);
    } catch (e) {
      setError(e.message || "Could not load your history.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const unsub = navigation.addListener("focus", load);
    return unsub;
  }, [load, navigation]);

  const openAlert = (alert) => navigation.navigate("AlertDetail", { alertId: alert.id });

  return (
    <Screen>
      <AppHeader eyebrow="ACTIVITY LOG" title="History" subtitle="Past alerts and incident reports" />

      {error ? (
        <ErrorState message={error} onRetry={load} title="Could not load history" />
      ) : null}

      <SectionHeader title={`Alerts (${alerts.length})`} />
      {!loading && !alerts.length && !error ? (
        <EmptyState
          icon={<Ionicons name="shield-outline" size={40} color={colors.primary} />}
          title="No alerts yet"
          message="When you use SOS, the alert and its timeline will appear here."
        />
      ) : null}

      {alerts.map((a) => (
        <Pressable key={a.id} onPress={() => openAlert(a)}>
          <Card style={s.alert}>
            <View style={s.alertHead}>
              <View style={[s.dot, a.status === "active" ? s.dotActive : s.dotResolved]} />
              <View style={s.flex}>
                <Text style={s.alertTitle}>{triggerLabel(a.trigger_type)}</Text>
                <Text style={s.alertMeta}>{formatRelative(a.started_at)}</Text>
              </View>
              <Badge
                label={a.status === "active" ? "Active" : "Resolved"}
                tone={a.status === "active" ? "danger" : "success"}
              />
            </View>
            <View style={s.alertFoot}>
              <Text style={s.footText}>
                {formatDateTime(a.started_at)}
                {a.ended_at ? `  -  ${formatDuration(
                  (new Date(a.ended_at).getTime() - new Date(a.started_at).getTime()) / 1000
                )}` : ""}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />
            </View>
          </Card>
        </Pressable>
      ))}

      <SectionHeader
        title={`Incident reports (${reports.length})`}
        action="New report"
        onAction={() => navigation.navigate("Report")}
      />
      {!loading && !reports.length && !error ? (
        <Card variant="flat">
          <Text style={s.emptyReports}>
            No incident reports yet. Use a report to record what happened and attach photo evidence.
          </Text>
        </Card>
      ) : null}

      {reports.map((r, i) => (
        <Card key={r.id} style={s.report}>
          {i > 0 ? <Divider style={s.divider} /> : null}
          <View style={s.reportHead}>
            <Ionicons name="document-text-outline" size={18} color={colors.warning} />
            <Text style={s.reportDate}>{formatDateTime(r.created_at)}</Text>
            {r.media_type ? <Badge label={r.media_type.split("/")[1] || "media"} tone="warning" /> : null}
          </View>
          {r.description ? <Text style={s.reportBody}>{r.description}</Text> : null}
          {r.url ? (
            <Text style={s.reportLink} numberOfLines={1}>
              Evidence: {r.url}
            </Text>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
  alert: { marginBottom: spacing.md },
  alertHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotActive: { backgroundColor: colors.danger },
  dotResolved: { backgroundColor: colors.success },
  alertTitle: { fontSize: typography.size.base, fontWeight: typography.weight.semiBold, color: colors.text },
  alertMeta: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 1 },
  alertFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footText: { fontSize: typography.size.sm, color: colors.textSubtle },

  report: { marginBottom: spacing.md },
  divider: { marginBottom: spacing.md },
  reportHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  reportDate: { flex: 1, fontSize: typography.size.sm, color: colors.textMuted, fontWeight: typography.weight.semiBold },
  reportBody: { marginTop: spacing.sm, color: colors.text, fontSize: typography.size.base, lineHeight: 20 },
  reportLink: { marginTop: spacing.sm, fontSize: typography.size.xs, color: colors.primary },
  emptyReports: { color: colors.textMuted, fontSize: typography.size.base, lineHeight: 20 },
}));
