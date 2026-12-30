import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import AppHeader from "../../components/AppHeader";
import { SectionHeader, ListRow, Divider } from "../../components/List";
import { EmptyState, ErrorState } from "../../components/EmptyState";
import { adminApi } from "../../api/endpoints";
import { colors, spacing, typography, createThemedStyles } from "../../theme";

export default function AdminScreen({ navigation }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [analytics, setAnalytics] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [users, setUsers] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [a, i, u] = await Promise.all([
        adminApi.analytics(),
        adminApi.incidents(),
        adminApi.users(),
      ]);
      setAnalytics(a);
      setIncidents(i || []);
      setUsers(u || []);
    } catch (e) {
      setError(e.message || "Admin access denied or server unavailable. Set your account role to admin or configure ADMIN_PHONES/ADMIN_TOKEN on the backend.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const updateIncident = async (id, status) => {
    try {
      await adminApi.updateIncident(id, { status });
      setIncidents((list) => list.map((x) => (x.id === id ? { ...x, status } : x)));
    } catch (e) {
      /* ignore */
    }
  };

  return (
    <Screen>
      <AppHeader title="Admin panel" subtitle="Incidents, users and analytics" onBack={() => navigation.goBack()} />
      {loading ? (
        <View style={s.center}><ActivityIndicator color={colors.primary} /><Text style={s.muted}>Loading…</Text></View>
      ) : error ? (
        <ErrorState title="Could not load admin data" message={error} onRetry={load} />
      ) : (
        <>
          <SectionHeader title="Analytics" />
          <Card>
            <View style={s.grid}>
              {[
                ["Users", analytics?.users],
                ["Contacts", analytics?.contacts],
                ["Alerts", analytics?.alerts_total],
                ["Active alerts", analytics?.alerts_active],
                ["Incidents", analytics?.incidents],
                ["Check-ins", analytics?.checkins],
              ].map(([label, value]) => (
                <View key={label} style={s.metric}>
                  <Text style={s.metricValue}>{value ?? "—"}</Text>
                  <Text style={s.metricLabel}>{label}</Text>
                </View>
              ))}
            </View>
          </Card>

          <SectionHeader title={`Reported incidents (${incidents.length})`} />
          {!incidents.length ? (
            <EmptyState icon={<Ionicons name="document-text-outline" size={36} color={colors.primary} />} title="No incidents reported" message="User reports will appear here." />
          ) : (
            <Card padded={false}>
              {incidents.slice(0, 20).map((inc, idx) => (
                <View key={inc.id || idx}>
                  {idx > 0 ? <Divider /> : null}
                  <ListRow
                    icon={<Ionicons name="alert-circle-outline" size={18} color={colors.warning} />}
                    title={(inc.description || "Incident").slice(0, 60)}
                    subtitle={`${inc.status || "open"} · ${inc.created_at ? new Date(inc.created_at).toLocaleString() : ""}${inc.lat != null ? ` · GPS saved` : ""}`}
                    right={
                      <View style={s.row}>
                        <Button label="Review" size="sm" variant="secondary" fullWidth={false} onPress={() => updateIncident(inc.id, "reviewed")} />
                      </View>
                    }
                  />
                </View>
              ))}
            </Card>
          )}

          <SectionHeader title={`Users (${users.length})`} />
          <Card padded={false}>
            {users.slice(0, 20).map((u, idx) => (
              <View key={u.id || idx}>
                {idx > 0 ? <Divider /> : null}
                <ListRow
                  icon={<Ionicons name="person-outline" size={18} color={colors.primary} />}
                  title={u.name || "User"}
                  subtitle={`${u.phone || ""}${u.role ? ` · ${u.role}` : ""}`}
                />
              </View>
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  center: { alignItems: "center", padding: spacing.xl, gap: spacing.sm },
  muted: { color: colors.textMuted },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  metric: { width: "30%", minWidth: 90, backgroundColor: colors.surfaceAlt, borderRadius: 12, padding: spacing.md },
  metricValue: { fontSize: typography.size.lg, fontWeight: typography.weight.black, color: colors.text },
  metricLabel: { fontSize: typography.size.xs, color: colors.textMuted, marginTop: 2 },
  row: { flexDirection: "row", gap: 6 },
}));
