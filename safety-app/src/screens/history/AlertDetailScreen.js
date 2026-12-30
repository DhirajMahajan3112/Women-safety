import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import MapView, { Marker, Polyline } from "../../components/MapViewCompat";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import AppHeader from "../../components/AppHeader";
import Badge from "../../components/Badge";
import { ErrorState } from "../../components/EmptyState";
import { Divider } from "../../components/List";
import { sosApi } from "../../api/endpoints";
import { MAP_PROVIDER } from "../../utils/maps";
import { formatDateTime, formatDuration, triggerLabel } from "../../utils/format";
import { colors, radii, spacing, typography, createThemedStyles } from "../../theme";

export default function AlertDetailScreen({ route, navigation }) {
  const { alertId } = route.params || {};
  const [alert, setAlert] = useState(null);
  const [trail, setTrail] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await sosApi.detail(alertId);
        if (cancelled) return;
        setAlert(data);
        setTrail((data.trail || []).map((p) => ({ latitude: p.lat, longitude: p.lng })));
      } catch (e) {
        if (!cancelled) setError(e.message || "Could not load this alert.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [alertId]);

  if (error) {
    return (
      <Screen>
        <AppHeader title="Alert" onBack={() => navigation.goBack()} />
        <ErrorState message={error} onRetry={() => navigation.goBack()} />
      </Screen>
    );
  }

  const duration =
    alert && alert.ended_at
      ? (new Date(alert.ended_at).getTime() - new Date(alert.started_at).getTime()) / 1000
      : null;

  const region = alert
    ? {
        latitude: alert.lat,
        longitude: alert.lng,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      }
    : null;

  return (
    <Screen>
      <AppHeader title="Alert details" onBack={() => navigation.goBack()} />

      {loading ? (
        <Card>
          <Text style={s.muted}>Loading alert...</Text>
        </Card>
      ) : null}

      {alert ? (
        <>
          <Card style={s.card}>
            <View style={s.head}>
              <View style={s.flex}>
                <Text style={s.title}>{triggerLabel(alert.trigger_type)}</Text>
                <Text style={s.muted}>{formatDateTime(alert.started_at)}</Text>
              </View>
              <Badge
                label={alert.status === "active" ? "Active" : "Resolved"}
                tone={alert.status === "active" ? "danger" : "success"}
              />
            </View>
            <Divider style={s.divider} />
            <View style={s.facts}>
              <View style={s.fact}>
                <Text style={s.factLabel}>Status</Text>
                <Text style={s.factValue}>
                  {alert.status === "active" ? "Still sharing location" : "Closed by the user"}
                </Text>
              </View>
              <View style={s.fact}>
                <Text style={s.factLabel}>Duration</Text>
                <Text style={s.factValue}>{duration ? formatDuration(duration) : "Ongoing"}</Text>
              </View>
              <View style={s.fact}>
                <Text style={s.factLabel}>Position</Text>
                <Text style={s.factValue}>
                  {Number(alert.lat).toFixed(4)}, {Number(alert.lng).toFixed(4)}
                </Text>
              </View>
            </View>
          </Card>

          {region ? (
            <View style={s.mapWrap}>
              <MapView style={StyleSheet.absoluteFill} provider={MAP_PROVIDER} initialRegion={region}>
                {trail.length > 1 ? (
                  <Polyline coordinates={trail} strokeColor={colors.primary} strokeWidth={5} />
                ) : null}
                <Marker
                  coordinate={{ latitude: alert.lat, longitude: alert.lng }}
                  title="Alert position"
                  pinColor={colors.danger}
                />
              </MapView>
            </View>
          ) : null}

          <Card style={s.card}>
            <Text style={s.cardTitle}>Route travelled</Text>
            {trail.length ? (
              trail.slice(-12).map((p, i) => (
                <View key={i} style={s.trailRow}>
                  <View style={s.trailDot} />
                  <Text style={s.trailText}>
                    {p.latitude.toFixed(4)}, {p.longitude.toFixed(4)}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={s.muted}>No movement was recorded for this alert.</Text>
            )}
          </Card>

          <Button label="Back to history" variant="secondary" onPress={() => navigation.goBack()} />
        </>
      ) : null}
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
  card: { marginBottom: spacing.base },
  head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  title: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  muted: { color: colors.textMuted, fontSize: typography.size.base },
  divider: { marginVertical: spacing.base },
  facts: { gap: spacing.sm },
  fact: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
  factLabel: { color: colors.textMuted, fontSize: typography.size.sm, flex: 1 },
  factValue: { color: colors.text, fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, flex: 1, textAlign: "right" },
  mapWrap: {
    height: 220,
    borderRadius: radii.lg,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.base,
  },
  cardTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text, marginBottom: spacing.sm },
  trailRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 4 },
  trailDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary },
  trailText: { fontSize: typography.size.sm, color: colors.textMuted },
}));
