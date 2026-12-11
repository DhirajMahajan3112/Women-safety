import React, { useCallback, useEffect, useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AppHeader from "../../components/AppHeader";
import Badge, { RiskBadge } from "../../components/Badge";
import { SegmentedControl } from "../../components/List";
import { EmptyState } from "../../components/EmptyState";
import { routeApi } from "../../api/endpoints";
import { getCurrentPosition } from "../../utils/location";
import { colors, spacing, typography } from "../../theme";

const MODES = [
  { label: "Walking", value: "walking" },
  { label: "Driving", value: "driving" },
  { label: "Transit", value: "transit" },
];

export default function SafeRouteScreen() {
  const [mode, setMode] = useState("walking");
  const [origin, setOrigin] = useState(null);
  const [dest, setDest] = useState({ lat: "", lng: "" });
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const pos = await getCurrentPosition();
      if (pos) setOrigin(pos);
    })();
  }, []);

  const findRoutes = useCallback(async () => {
    setError("");
    if (!origin) {
      setError("We need your current location to plan a route.");
      return;
    }
    const destLat = parseFloat(dest.lat);
    const destLng = parseFloat(dest.lng);
    if (Number.isNaN(destLat) || Number.isNaN(destLng)) {
      setError("Enter a valid destination latitude and longitude.");
      return;
    }
    setLoading(true);
    try {
      const data = await routeApi.safe({
        originLat: origin.lat,
        originLng: origin.lng,
        destLat,
        destLng,
        mode,
      });
      setRoutes(data.routes || []);
    } catch (e) {
      setRoutes([]);
      setError(
        e.message ||
          "Safe routing needs the Google Maps key on the backend. Ask the administrator to set GOOGLE_MAPS_KEY."
      );
    } finally {
      setLoading(false);
    }
  }, [origin, dest, mode]);

  const useCurrentAsDestination = async () => {
    const pos = await getCurrentPosition();
    if (!pos) return;
    setDest({ lat: pos.lat.toFixed(6), lng: pos.lng.toFixed(6) });
  };

  const openInMaps = () => {
    if (!origin) {
      setError("We need your current location to open the route in Maps.");
      return;
    }
    const url = `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${dest.lat},${dest.lng}&travelmode=${mode}`;
    Linking.openURL(url).catch(() => {});
  };

  return (
    <Screen>
      <AppHeader title="Safe route" subtitle="Routes ranked by how safe they are" />

      <Card style={s.card}>
        <Text style={s.label}>Travel mode</Text>
        <SegmentedControl options={MODES} value={mode} onChange={setMode} />

        <Text style={[s.label, s.labelSpaced]}>Destination</Text>
        <Input
          value={dest.lat}
          onChangeText={(v) => setDest((d) => ({ ...d, lat: v }))}
          placeholder="Latitude (e.g. 28.6139)"
          keyboardType="numbers-and-punctuation"
          autoCapitalize="none"
        />
        <Input
          value={dest.lng}
          onChangeText={(v) => setDest((d) => ({ ...d, lng: v }))}
          placeholder="Longitude (e.g. 77.2090)"
          keyboardType="numbers-and-punctuation"
          autoCapitalize="none"
        />
        <Button
          label="Use current location as destination"
          variant="soft"
          size="sm"
          onPress={useCurrentAsDestination}
          style={s.useHere}
        />

        {origin ? (
          <Text style={s.originNote}>
            Starting from your current location ({origin.lat.toFixed(4)}, {origin.lng.toFixed(4)})
          </Text>
        ) : (
          <Text style={s.originNote}>Locating you, please wait...</Text>
        )}

        <Button
          label="Find safest route"
          onPress={findRoutes}
          loading={loading}
          style={s.findBtn}
          icon={<Ionicons name="navigate-outline" size={18} color={colors.white} />}
        />
      </Card>

      {error ? (
        <Card variant="danger" style={s.errorCard}>
          <Text style={s.errorTitle}>Could not plan the route</Text>
          <Text style={s.errorBody}>{error}</Text>
        </Card>
      ) : null}

      {!loading && !error && routes.length
        ? routes.map((r, i) => (
            <Card key={i} style={s.route}>
              <View style={s.routeHead}>
                <View style={s.flex}>
                  <Text style={s.routeName} numberOfLines={1}>
                    {r.summary || `Route ${i + 1}`}
                  </Text>
                  <Text style={s.routeMeta}>
                    {r.distance}  ·  {r.duration}
                  </Text>
                </View>
                {r.safest ? <Badge label="Safest" tone="success" /> : null}
              </View>

              <View style={s.routeRisk}>
                <View style={s.flex}>
                  <Text style={s.routeRiskLabel}>Average risk along the route</Text>
                  <View style={s.riskBar}>
                    <View
                      style={[
                        s.riskFill,
                        {
                          width: `${Math.min(100, r.risk_score * 33)}%`,
                          backgroundColor:
                            r.risk_label === "High"
                              ? colors.danger
                              : r.risk_label === "Medium"
                              ? colors.warning
                              : colors.success,
                        },
                      ]}
                    />
                  </View>
                </View>
                <RiskBadge level={r.risk_label} label={r.risk_label} />
              </View>

              <Button
                label="Open in Google Maps"
                variant="secondary"
                size="sm"
                onPress={openInMaps}
                style={s.routeBtn}
              />
            </Card>
          ))
        : null}

      {!loading && !error && !routes.length ? (
        <EmptyState
          icon={<Ionicons name="map-outline" size={40} color={colors.primary} />}
          title="Plan a safer journey"
          message="Enter where you are heading and Suraksha compares the available routes by risk."
        />
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  card: { marginBottom: spacing.base },
  label: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.semiBold,
    color: colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
  },
  labelSpaced: { marginTop: spacing.base },
  useHere: { marginBottom: spacing.sm },
  originNote: { fontSize: typography.size.sm, color: colors.textSubtle, marginBottom: spacing.md },
  findBtn: { marginTop: spacing.xs },

  errorCard: { marginBottom: spacing.base },
  errorTitle: { color: colors.dangerDark, fontWeight: typography.weight.bold, fontSize: typography.size.md },
  errorBody: { color: colors.dangerDark, marginTop: spacing.xs, fontSize: typography.size.base, lineHeight: 20 },

  route: { marginBottom: spacing.md },
  routeHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  routeName: { fontSize: typography.size.base, fontWeight: typography.weight.bold, color: colors.text },
  routeMeta: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },
  routeRisk: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginVertical: spacing.md },
  routeRiskLabel: { fontSize: typography.size.sm, color: colors.textMuted, marginBottom: spacing.xs },
  riskBar: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceSunken, overflow: "hidden" },
  riskFill: { height: 8, borderRadius: 4 },
  routeBtn: { marginTop: spacing.xs },
});
