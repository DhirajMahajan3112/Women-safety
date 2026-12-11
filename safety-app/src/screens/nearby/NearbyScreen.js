import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import MapView, { Marker } from "../../components/MapViewCompat";
import Screen from "../../components/Screen";
import Card from "../../components/Card";

import AppHeader from "../../components/AppHeader";

import { EmptyState, ErrorState } from "../../components/EmptyState";
import { nearbyApi } from "../../api/endpoints";
import { getCurrentPosition } from "../../utils/location";
import { MAP_PROVIDER } from "../../utils/maps";
import { formatDistance } from "../../utils/format";
import { colors, radii, spacing, typography } from "../../theme";

const RADII = [
  { label: "1 km", value: 1000 },
  { label: "3 km", value: 3000 },
  { label: "5 km", value: 5000 },
  { label: "10 km", value: 10000 },
];

export default function NearbyScreen() {
  const [type, setType] = useState("police");
  const [radius, setRadius] = useState(3000);
  const [places, setPlaces] = useState([]);
  const [numbers, setNumbers] = useState(null);
  const [position, setPosition] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (kind = type, r = radius) => {
      setLoading(true);
      setError("");
      try {
        const pos = position || (await getCurrentPosition());
        if (!pos) {
          setError("We could not read your location. Enable location services and try again.");
          setLoading(false);
          return;
        }
        setPosition(pos);
        const data = await nearbyApi.search({ type: kind, lat: pos.lat, lng: pos.lng, radius: r });
        setPlaces(data.places || []);
        if (data.emergency_numbers) setNumbers(data.emergency_numbers);
      } catch (e) {
        setError(
          e.message ||
            "The nearby-places service is busy right now. Try again in a minute or call a helpline."
        );
      } finally {
        setLoading(false);
      }
    },
    [type, radius, position]
  );

  useEffect(() => {
    load(type, radius);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, radius]);

  const region = useMemo(
    () => ({
      latitude: position?.lat || 28.61,
      longitude: position?.lng || 77.21,
      latitudeDelta: radius / 40000,
      longitudeDelta: radius / 40000,
    }),
    [position, radius]
  );

  const call = (num) => Linking.openURL(`tel:${num}`).catch(() => {});

  const openDirections = (place) => {
    const q = encodeURIComponent(`${place.lat},${place.lng}`);
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`).catch(() => {});
  };

  return (
    <Screen>
      <AppHeader title="Nearby help" subtitle="Police stations and hospitals around you" />

      <View style={s.typeRow}>
        {[
          { label: "Police", value: "police", icon: "shield-half-outline" },
          { label: "Hospitals", value: "hospital", icon: "medkit-outline" },
          { label: "Women's Help", value: "womens_help", icon: "heart-outline" },
          { label: "Pharmacies", value: "pharmacy", icon: "bandage-outline" },
          { label: "Safe places", value: "safe_place", icon: "business-outline" },
        ].map((opt) => (
          <Pressable
            key={opt.value}
            onPress={() => setType(opt.value)}
            style={[s.typeChip, type === opt.value && s.typeChipActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: type === opt.value }}
          >
            <Ionicons name={opt.icon} size={14} color={type === opt.value ? colors.white : colors.textMuted} />
            <Text style={[s.typeText, type === opt.value && s.typeTextActive]} numberOfLines={1}>{opt.label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={s.radii}>
        {RADII.map((r) => (
          <Pressable
            key={r.value}
            onPress={() => setRadius(r.value)}
            style={[s.radiusChip, radius === r.value && s.radiusChipActive]}
          >
            <Text style={[s.radiusText, radius === r.value && s.radiusTextActive]}>
              {r.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={s.mapWrap}>
        <MapView style={StyleSheet.absoluteFill} provider={MAP_PROVIDER} initialRegion={region}>
          {position ? (
            <Marker
              coordinate={{ latitude: position.lat, longitude: position.lng }}
              title="You are here"
              pinColor={colors.primary}
            />
          ) : null}
          {places.slice(0, 15).map((p, i) => (
            <Marker
              key={`${p.lat}-${p.lng}-${i}`}
              coordinate={{ latitude: p.lat, longitude: p.lng }}
              title={p.name}
              description={p.address || `${formatDistance(p.distance_m)} away`}
              pinColor={
                type === "police" ? colors.danger :
                type === "hospital" ? colors.success :
                type === "pharmacy" ? colors.info :
                type === "safe_place" ? colors.primary :
                colors.warning
              }
            />
          ))}
        </MapView>
      </View>

      {numbers ? (
        <Card style={s.numbersCard}>
          <Text style={s.numbersTitle}>One-tap helplines</Text>
          <View style={s.numbersRow}>
            {Object.entries(numbers).map(([key, num]) => (
              <Pressable key={key} onPress={() => call(num)} style={s.number}>
                <Text style={s.numberValue}>{num}</Text>
                <Text style={s.numberLabel}>{key.replace(/_/g, " ")}</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      ) : null}

      {loading ? (
        <View style={s.loading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={s.loadingText}>
            Looking for {type === "police" ? "police stations" : type === "hospital" ? "hospitals" : type === "pharmacy" ? "pharmacies" : type === "safe_place" ? "safe public places" : "women's help centers"}…
          </Text>
        </View>
      ) : null}

      {error && !loading ? (
        <ErrorState message={error} onRetry={() => load(type, radius)} title="Could not load nearby places" />
      ) : null}

      {!loading && !error && !places.length ? (
        <EmptyState
          icon={<Ionicons name="location-outline" size={40} color={colors.primary} />}
          title="Nothing found nearby"
          message="Try a wider radius, or call a helpline directly."
        />
      ) : null}

      {places.map((p, i) => {
        const meta = {
          police: { icon: "shield-half-outline", color: colors.danger, bg: colors.dangerSoft },
          hospital: { icon: "medkit-outline", color: colors.success, bg: colors.successSoft },
          pharmacy: { icon: "bandage-outline", color: colors.info, bg: colors.infoSoft },
          womens_help: { icon: "heart-outline", color: colors.warningDark, bg: colors.warningSoft },
          safe_place: { icon: "business-outline", color: colors.primary, bg: colors.primarySoft },
        }[type] || { icon: "location-outline", color: colors.primary, bg: colors.primarySoft };
        return (
        <Card key={`${p.lat}-${p.lng}-${i}`} style={s.place}>
          <View style={s.placeRow}>
            <View style={[s.placeIcon, { backgroundColor: meta.bg }]}>
              <Ionicons name={meta.icon} size={20} color={meta.color} />
            </View>
            <View style={s.placeText}>
              <Text style={s.placeName} numberOfLines={1}>
                {p.name}
              </Text>
              {p.address ? (
                <Text style={s.placeAddress} numberOfLines={1}>
                  {p.address}
                </Text>
              ) : null}
              <Text style={s.placeDistance}>{formatDistance(p.distance_m)} away</Text>
            </View>
            <View style={s.placeActions}>
              {p.phone ? (
                <Pressable onPress={() => call(p.phone)} style={s.iconBtn} accessibilityLabel={`Call ${p.name}`}>
                  <Ionicons name="call-outline" size={17} color={colors.success} />
                </Pressable>
              ) : null}
              <Pressable onPress={() => openDirections(p)} style={s.iconBtn} accessibilityLabel={`Directions to ${p.name}`}>
                <Ionicons name="navigate-outline" size={17} color={colors.primary} />
              </Pressable>
            </View>
          </View>
        </Card>
      );})}
    </Screen>
  );
}

const s = StyleSheet.create({
  segment: { marginBottom: spacing.md },
  typeRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  typeChip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: spacing.md, paddingVertical: 8,
    borderRadius: radii.pill, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border,
  },
  typeChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  typeText: { fontSize: typography.size.xs, fontWeight: typography.weight.semiBold, color: colors.textMuted },
  typeTextActive: { color: colors.white },
  radii: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.base },
  radiusChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  radiusChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  radiusText: { fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, color: colors.textMuted },
  radiusTextActive: { color: colors.white },

  mapWrap: {
    height: 220,
    borderRadius: radii.lg,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
    marginBottom: spacing.base,
  },

  numbersCard: { marginBottom: spacing.base },
  numbersTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  numbersRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  number: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.base,
    minWidth: 96,
    alignItems: "center",
  },
  numberValue: { color: colors.dangerDark, fontWeight: typography.weight.black, fontSize: typography.size.md },
  numberLabel: { color: colors.dangerDark, fontSize: typography.size.xs, textTransform: "capitalize" },

  loading: { alignItems: "center", paddingVertical: spacing.lg, gap: spacing.sm },
  loadingText: { color: colors.textMuted, fontSize: typography.size.base },

  place: { marginBottom: spacing.md, paddingVertical: spacing.md },
  placeRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  placeIcon: { width: 40, height: 40, borderRadius: radii.md, alignItems: "center", justifyContent: "center" },
  placeText: { flex: 1 },
  placeName: { fontSize: typography.size.base, fontWeight: typography.weight.semiBold, color: colors.text },
  placeAddress: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 1 },
  placeDistance: { fontSize: typography.size.sm, color: colors.primary, fontWeight: typography.weight.bold, marginTop: 3 },
  placeActions: { gap: spacing.sm },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
});
