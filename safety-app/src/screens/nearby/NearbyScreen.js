import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import MapView, { Marker } from "../../components/MapViewCompat";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import AppHeader from "../../components/AppHeader";
import Badge from "../../components/Badge";
import { EmptyState, ErrorState } from "../../components/EmptyState";
import { nearbyApi } from "../../api/endpoints";
import { getExactGpsPosition } from "../../utils/location";
import { MAP_PROVIDER } from "../../utils/maps";
import { formatDistance } from "../../utils/format";
import { colors, fonts, radii, spacing, typography, createThemedStyles } from "../../theme";

const RADII = [
  { label: "1 km", value: 1000 },
  { label: "3 km", value: 3000 },
  { label: "5 km", value: 5000 },
  { label: "10 km", value: 10000 },
];

const CATEGORY_LABELS = {
  police: "police stations",
  hospital: "hospitals",
  pharmacy: "pharmacies",
  safe_place: "safe public places",
  womens_help: "women's help centres",
};

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const isFreshGps = (pos) =>
  !!pos &&
  typeof pos.timestamp === "number" &&
  Date.now() - pos.timestamp < 30000 &&
  (typeof pos.accuracy !== "number" || pos.accuracy <= 35);

const DEFAULT_HELPLINES = {
  all_in_one: "112",
  police: "100",
  women_helpline: "1091",
  ambulance: "108",
  fire: "101",
};

const HELPLINE_LABELS = {
  all_in_one: "Emergency",
  police: "Police",
  women_helpline: "Women helpline",
  ambulance: "Ambulance",
  fire: "Fire",
};

export default function NearbyScreen() {
  const [type, setType] = useState("police");
  const [radius, setRadius] = useState(3000);
  const [places, setPlaces] = useState([]);
  const [numbers, setNumbers] = useState(null);
  const [meta, setMeta] = useState(null);
  const [position, setPosition] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (kind = type, r = radius, forceGps = false) => {
      setLoading(true);
      setError("");
      try {
        // Always search around an exact, fresh GPS fix — never a cached or
        // guessed coordinate. Tap "Refresh GPS" to force a new satellite fix.
        const pos = !forceGps && isFreshGps(position) ? position : await getExactGpsPosition();
        if (!pos) {
          setError("We could not read your exact GPS location. Turn on location services / GPS and try again.");
          setLoading(false);
          return;
        }
        setPosition(pos);
        const data = await nearbyApi.search({ type: kind, lat: pos.lat, lng: pos.lng, radius: r });
        const list = (data.places || []).map((p) => {
          const dist = typeof p.distance_m === "number" ? p.distance_m : haversineMeters(pos.lat, pos.lng, p.lat, p.lng);
          return { ...p, distance_m: Math.round(dist) };
        });
        list.sort((a, b) => a.distance_m - b.distance_m);
        setPlaces(list);
        setMeta({
          source: data.source,
          sources: data.sources || (data.source ? [data.source] : []),
          verified: data.verified !== false,
          count: list.length,
        });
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
      latitudeDelta: Math.max(0.012, radius / 55000),
      longitudeDelta: Math.max(0.012, radius / 55000),
    }),
    [position, radius]
  );

  const call = (num) => {
    if (!num) return;
    Linking.openURL(`tel:${String(num).replace(/[^\d+]/g, "")}`).catch(() => {});
  };

  const openDirections = (place) => {
    const origin = position ? `&origin=${position.lat},${position.lng}` : "";
    const url = place.maps_url
      ? place.maps_url
      : `https://www.google.com/maps/dir/?api=1${origin}&destination=${place.lat},${place.lng}`;
    Linking.openURL(url).catch(() => {});
  };

  const helplines = numbers || DEFAULT_HELPLINES;
  const sourceLabel =
    meta?.sources?.includes("google") && meta?.sources?.includes("openstreetmap")
      ? "Google Places + OpenStreetMap"
      : meta?.source === "google"
      ? "Google Places"
      : "OpenStreetMap";

  return (
    <Screen>
      <AppHeader eyebrow="LOCATE" title="Nearby help" subtitle="Verified police, hospitals and women's help around you" />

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

      {position ? (
        <View style={s.gpsBar}>
          <View style={s.flex}>
            <Text style={s.gpsTitle}>Exact GPS fix used for this search</Text>
            <Text style={s.gpsCoords}>
              {position.lat.toFixed(6)}, {position.lng.toFixed(6)}
              {typeof position.accuracy === "number" ? `  ·  ±${Math.round(position.accuracy)} m` : ""}
            </Text>
          </View>
          <Pressable
            onPress={() => load(type, radius, true)}
            disabled={loading}
            style={s.gpsBtn}
            accessibilityRole="button"
            accessibilityLabel="Refresh exact GPS location"
          >
            <Ionicons name="locate-outline" size={15} color={colors.primary} />
            <Text style={s.gpsBtnText}>Refresh GPS</Text>
          </Pressable>
        </View>
      ) : null}

      {position ? (
        <View style={s.mapWrap}>
          <MapView style={StyleSheet.absoluteFill} provider={MAP_PROVIDER} initialRegion={region} region={region}>
            <Marker
              coordinate={{ latitude: position.lat, longitude: position.lng }}
              title="You are here"
              pinColor={colors.primary}
            />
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
      ) : null}

      {meta && !loading && !error ? (
        <View style={s.sourceRow}>
          <Badge label={sourceLabel} tone="info" />
          <Text style={s.sourceNote}>
            {meta.verified ? "Category-verified" : "Unverified"} · sorted by real distance from you
          </Text>
        </View>
      ) : null}

      {/* Always show one-tap helplines (even if places lookup fails or returns 0 results). */}
      <Card style={s.numbersCard}>
        <Text style={s.numbersTitle}>One-tap emergency helplines (24×7, free)</Text>
        <View style={s.numbersRow}>
          {Object.entries(helplines).map(([key, num]) => (
            <Pressable key={key} onPress={() => call(num)} style={s.number} accessibilityLabel={`Call ${HELPLINE_LABELS[key] || key} ${num}`}>
              <Ionicons name="call" size={12} color={colors.dangerDark} />
              <Text style={s.numberValue}>{num}</Text>
              <Text style={s.numberLabel}>{HELPLINE_LABELS[key] || key.replace(/_/g, " ")}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      {loading ? (
        <View style={s.loading}>
          <ActivityIndicator color={colors.primary} />
          <Text style={s.loadingText}>Looking for verified {CATEGORY_LABELS[type] || "places"}…</Text>
        </View>
      ) : null}

      {error && !loading ? (
        <ErrorState message={error} onRetry={() => load(type, radius)} title="Could not load nearby places" />
      ) : null}

      {!loading && !error && !places.length ? (
        <EmptyState
          icon={<Ionicons name="location-outline" size={40} color={colors.primary} />}
          title={`No verified ${CATEGORY_LABELS[type] || "places"} within ${radius / 1000} km`}
          message="We only show real mapped places that match the category — never made-up pins. Try a wider radius above, or tap 112 / 1091 above for immediate help."
          actionLabel={radius < 10000 ? `Widen search to ${radius < 3000 ? "3" : radius < 5000 ? "5" : "10"} km` : "Refresh"}
          onAction={() => {
            const next = Math.min(10000, radius * 2);
            setRadius(next);
            load(type, next);
          }}
        />
      ) : null}

      {places.map((p, i) => {
        const metaRow = {
          police: { icon: "shield-half-outline", color: colors.danger, bg: colors.dangerSoft },
          hospital: { icon: "medkit-outline", color: colors.success, bg: colors.successSoft },
          pharmacy: { icon: "bandage-outline", color: colors.info, bg: colors.infoSoft },
          womens_help: { icon: "heart-outline", color: colors.warningDark, bg: colors.warningSoft },
          safe_place: { icon: "business-outline", color: colors.primary, bg: colors.primarySoft },
        }[type] || { icon: "location-outline", color: colors.primary, bg: colors.primarySoft };
        return (
          <Card key={`${p.lat}-${p.lng}-${i}`} style={s.place}>
            <View style={s.placeRow}>
              <View style={[s.placeIcon, { backgroundColor: metaRow.bg }]}>
                <Ionicons name={metaRow.icon} size={20} color={metaRow.color} />
              </View>
              <View style={s.placeText}>
                <Text style={s.placeName} numberOfLines={2}>
                  {p.name || CATEGORY_LABELS[type]}
                </Text>
                {p.address && p.address !== p.name ? (
                  <Text style={s.placeAddress} numberOfLines={2}>
                    {p.address}
                  </Text>
                ) : null}
                <Text style={s.placeDistance}>
                  {formatDistance(p.distance_m)} away{p.source ? ` · ${p.source === "google" ? "Google" : "OpenStreetMap"}` : ""}
                </Text>
              </View>
            </View>
            <View style={s.placeBtns}>
              {p.phone ? (
                <Button
                  label="Call"
                  size="sm"
                  variant="soft"
                  fullWidth={false}
                  style={s.flex}
                  icon={<Ionicons name="call" size={14} color={colors.success} />}
                  onPress={() => call(p.phone)}
                />
              ) : null}
              <Button
                label="Directions"
                size="sm"
                variant="soft"
                fullWidth={false}
                style={s.flex}
                icon={<Ionicons name="navigate" size={14} color={colors.primary} />}
                onPress={() => openDirections(p)}
              />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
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

  gpsBar: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: colors.primarySoft, borderRadius: radii.md,
    borderWidth: 1, borderColor: colors.primaryBorder,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md, marginBottom: spacing.sm,
  },
  gpsTitle: { fontSize: 11, fontFamily: fonts.bodyBold, color: colors.primaryDark },
  gpsCoords: { fontSize: typography.size.xs, fontFamily: fonts.body, color: colors.text, marginTop: 2 },
  gpsBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 6, paddingHorizontal: 10, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primaryBorder },
  gpsBtnText: { fontSize: 11, fontFamily: fonts.bodyBold, color: colors.primaryDark },

  mapWrap: {
    height: 230,
    borderRadius: radii.lg,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
    marginBottom: spacing.sm,
  },
  sourceRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, marginBottom: spacing.md },
  sourceNote: { fontSize: typography.size.xs, color: colors.textMuted },

  numbersCard: { marginBottom: spacing.base },
  numbersTitle: { fontSize: typography.size.sm, fontWeight: typography.weight.bold, color: colors.text },
  numbersRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.sm },
  number: {
    flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "center", gap: 4,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    minWidth: 108,
    flexGrow: 1,
  },
  numberValue: { color: colors.dangerDark, fontWeight: typography.weight.black, fontSize: typography.size.md },
  numberLabel: { width: "100%", textAlign: "center", color: colors.dangerDark, fontSize: 10, textTransform: "capitalize" },

  loading: { alignItems: "center", paddingVertical: spacing.lg, gap: spacing.sm },
  loadingText: { color: colors.textMuted, fontSize: typography.size.base },

  place: { marginBottom: spacing.md, paddingVertical: spacing.md },
  placeRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  placeIcon: { width: 40, height: 40, borderRadius: radii.md, alignItems: "center", justifyContent: "center" },
  placeText: { flex: 1 },
  placeName: { fontSize: typography.size.base, fontWeight: typography.weight.semiBold, color: colors.text },
  placeAddress: { fontSize: typography.size.xs, color: colors.textMuted, marginTop: 2 },
  placeDistance: { fontSize: typography.size.xs, color: colors.primary, fontWeight: typography.weight.bold, marginTop: 4 },
  placeBtns: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
}));
