import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import MapView, { Marker, Polyline } from "../../components/MapViewCompat";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AppHeader from "../../components/AppHeader";
import Badge, { RiskBadge } from "../../components/Badge";
import { SegmentedControl } from "../../components/List";
import { EmptyState } from "../../components/EmptyState";
import { nearbyApi, routeApi } from "../../api/endpoints";
import { getCurrentPosition } from "../../utils/location";
import { MAP_PROVIDER } from "../../utils/maps";
import { colors, radii, spacing, typography, createThemedStyles } from "../../theme";

const MODES = [
  { label: "Walking", value: "walking" },
  { label: "Cycling", value: "bicycling" },
  { label: "Driving", value: "driving" },
];

/** Decodes Google/OSRM encoded polyline (precision 5) into map coordinates. */
function decodePolyline(encoded) {
  if (!encoded || typeof encoded !== "string") return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dlat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && index < encoded.length);
    const dlng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dlng;
    points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return points;
}

function routeCoordinates(r) {
  if (Array.isArray(r?.points) && r.points.length > 1) {
    return r.points
      .map((p) => (Array.isArray(p) ? { latitude: Number(p[0]), longitude: Number(p[1]) } : { latitude: Number(p.latitude), longitude: Number(p.longitude) }))
      .filter((p) => !Number.isNaN(p.latitude) && !Number.isNaN(p.longitude));
  }
  return decodePolyline(r?.polyline);
}

export default function SafeRouteScreen() {
  const mapRef = useRef(null);
  const [mode, setMode] = useState("walking");
  const [origin, setOrigin] = useState(null);
  const [dest, setDest] = useState({ lat: "", lng: "" });
  const [destLabel, setDestLabel] = useState("");
  const [placeQuery, setPlaceQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [searchingNear, setSearchingNear] = useState("");
  const [routes, setRoutes] = useState([]);
  const [provider, setProvider] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadOrigin = useCallback(async () => {
    const pos = await getCurrentPosition();
    if (pos) setOrigin(pos);
    return pos;
  }, []);

  useEffect(() => {
    loadOrigin();
  }, [loadOrigin]);

  const applyDestination = useCallback((lat, lng, label = "") => {
    setDest({ lat: Number(lat).toFixed(6), lng: Number(lng).toFixed(6) });
    setDestLabel(label);
    setSuggestions([]);
    setPlaceQuery(label || "");
  }, []);

  const runRouteSearch = useCallback(
    async (o, d, m) => {
      setError("");
      const start = o || origin;
      const target = d || { lat: parseFloat(dest.lat), lng: parseFloat(dest.lng) };
      if (!start) {
        setError("We need your current location to plan a route. Enable location permission and pull down to retry.");
        return;
      }
      if (typeof target.lat !== "number" || typeof target.lng !== "number" || Number.isNaN(target.lat) || Number.isNaN(target.lng)) {
        setError("Search a destination place above, or enter valid latitude and longitude.");
        return;
      }
      if (Math.abs(target.lat) > 90 || Math.abs(target.lng) > 180) {
        setError("Latitude must be between -90 and 90, longitude between -180 and 180.");
        return;
      }
      setLoading(true);
      try {
        const data = await routeApi.safe({
          originLat: start.lat,
          originLng: start.lng,
          destLat: target.lat,
          destLng: target.lng,
          mode: m || mode,
        });
        const list = data.routes || [];
        setRoutes(list);
        setProvider(data.provider || "");
        setSelectedIdx(0);
      } catch (e) {
        setRoutes([]);
        setError(e.message || "Route planning service is unreachable right now. Try again or open in Google Maps.");
      } finally {
        setLoading(false);
      }
    },
    [origin, dest, mode]
  );

  const findRoutes = useCallback(() => runRouteSearch(), [runRouteSearch]);

  const searchPlace = async () => {
    const q = placeQuery.trim();
    if (q.length < 2) {
      setError("Type at least 2 characters of the destination place or area.");
      return;
    }
    setError("");
    setSearchingPlace(true);
    try {
      const data = await routeApi.geocode(q, origin?.lat, origin?.lng);
      const list = data.results || [];
      setSuggestions(list);
      if (list.length === 1) {
        applyDestination(list[0].lat, list[0].lng, list[0].name);
      } else if (list.length === 0) {
        setError(`No place matched “${q}”. Try adding city name, or enter coordinates below.`);
      }
    } catch (e) {
      setError(e.message || "Place search failed. You can still enter latitude and longitude below.");
    } finally {
      setSearchingPlace(false);
    }
  };

  const routeToNearest = async (kind, label) => {
    setError("");
    let start = origin;
    if (!start) start = await loadOrigin();
    if (!start) {
      setError("We need your current location to find the nearest place.");
      return;
    }
    setSearchingNear(kind);
    try {
      const data = await nearbyApi.search({ type: kind, lat: start.lat, lng: start.lng, radius: 10000 });
      const list = (data.places || []).slice().sort((a, b) => (a.distance_m || 0) - (b.distance_m || 0));
      if (!list.length) {
        setError(`No verified ${label.toLowerCase()} found within 10 km of your location.`);
        return;
      }
      const first = list[0];
      applyDestination(first.lat, first.lng, first.name || label);
      await runRouteSearch(start, { lat: Number(first.lat), lng: Number(first.lng) }, mode);
    } catch (e) {
      setError(e.message || `Could not look up the nearest ${label.toLowerCase()}.`);
    } finally {
      setSearchingNear("");
    }
  };

  const openInMaps = (route) => {
    if (!origin || !dest.lat || !dest.lng) {
      setError("We need both your current location and a destination to open Google Maps.");
      return;
    }
    const travelMode = mode === "bicycling" ? "bicycling" : mode === "driving" ? "driving" : "walking";
    const url =
      (route && route.maps_url) ||
      `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${dest.lat},${dest.lng}&travelmode=${travelMode}`;
    Linking.openURL(url).catch(() => {});
  };

  const selectedRoute = routes[selectedIdx] || routes[0] || null;
  const selectedPoints = useMemo(() => (selectedRoute ? routeCoordinates(selectedRoute) : []), [selectedRoute]);

  const mapRegion = useMemo(() => {
    const coords = [];
    if (origin) coords.push({ latitude: origin.lat, longitude: origin.lng });
    const dLat = parseFloat(dest.lat);
    const dLng = parseFloat(dest.lng);
    if (!Number.isNaN(dLat) && !Number.isNaN(dLng)) coords.push({ latitude: dLat, longitude: dLng });
    selectedPoints.forEach((p) => coords.push(p));
    if (!coords.length) {
      return { latitude: 28.6139, longitude: 77.209, latitudeDelta: 0.05, longitudeDelta: 0.05 };
    }
    const lats = coords.map((c) => c.latitude);
    const lngs = coords.map((c) => c.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    return {
      latitude: (minLat + maxLat) / 2,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta: Math.max(0.012, (maxLat - minLat) * 1.45),
      longitudeDelta: Math.max(0.012, (maxLng - minLng) * 1.45),
    };
  }, [origin, dest, selectedPoints]);

  const providerText =
    provider === "google"
      ? "Google Maps Directions"
      : provider === "osrm"
      ? "OpenStreetMap road routing (OSRM — free, no Google key required)"
      : provider === "direct"
      ? "Straight-line estimate (routing service unreachable)"
      : "";

  const inputKeyboard = Platform.OS === "ios" ? "numbers-and-punctuation" : "visible-password";

  return (
    <Screen>
      <AppHeader eyebrow="NAVIGATE" title="Safe route" subtitle="Routes ranked by safety with real map lines" />

      <Card style={s.card}>
        <Text style={s.label}>Travel mode</Text>
        <SegmentedControl options={MODES} value={mode} onChange={setMode} />

        <View style={s.shortcutRow}>
          <Button
            label="Nearest police"
            variant="soft"
            size="sm"
            fullWidth={false}
            style={s.flex}
            loading={searchingNear === "police"}
            icon={<Ionicons name="shield-outline" size={14} color={colors.primary} />}
            onPress={() => routeToNearest("police", "Police station")}
          />
          <Button
            label="Nearest hospital"
            variant="soft"
            size="sm"
            fullWidth={false}
            style={s.flex}
            loading={searchingNear === "hospital"}
            icon={<Ionicons name="medkit-outline" size={14} color={colors.success} />}
            onPress={() => routeToNearest("hospital", "Hospital")}
          />
        </View>

        <Text style={[s.label, s.labelSpaced]}>Destination place</Text>
        <Input
          value={placeQuery}
          onChangeText={setPlaceQuery}
          placeholder="Search area, station, mall, hospital…"
          autoCapitalize="words"
          returnKeyType="search"
          onSubmitEditing={searchPlace}
        />
        <Button
          label="Search place"
          variant="secondary"
          size="sm"
          loading={searchingPlace}
          onPress={searchPlace}
          style={s.searchBtn}
          icon={<Ionicons name="search" size={15} color={colors.primary} />}
        />

        {suggestions.length ? (
          <View style={s.suggBox}>
            {suggestions.map((item, i) => (
              <Pressable
                key={`${item.lat}-${item.lng}-${i}`}
                onPress={() => applyDestination(item.lat, item.lng, item.name)}
                style={[s.suggItem, i > 0 && s.suggBorder]}
              >
                <Ionicons name="location-outline" size={16} color={colors.primary} />
                <View style={s.flex}>
                  <Text style={s.suggTitle} numberOfLines={1}>{item.name}</Text>
                  <Text style={s.suggSub} numberOfLines={2}>{item.display_name}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Text style={[s.label, s.labelSpaced]}>Or exact coordinates</Text>
        <View style={s.coordRow}>
          <View style={s.flex}>
            <Input
              value={dest.lat}
              onChangeText={(v) => setDest((d) => ({ ...d, lat: v }))}
              placeholder="Latitude"
              keyboardType={inputKeyboard}
              autoCapitalize="none"
            />
          </View>
          <View style={s.flex}>
            <Input
              value={dest.lng}
              onChangeText={(v) => setDest((d) => ({ ...d, lng: v }))}
              placeholder="Longitude"
              keyboardType={inputKeyboard}
              autoCapitalize="none"
            />
          </View>
        </View>

        {origin ? (
          <Text style={s.originNote}>
            Starting from your current location ({origin.lat.toFixed(4)}, {origin.lng.toFixed(4)})
          </Text>
        ) : (
          <Button label="Enable / refresh my location" variant="soft" size="sm" onPress={loadOrigin} style={s.useHere} />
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
          <Button label="Open in Google Maps anyway" variant="secondary" size="sm" onPress={() => openInMaps()} style={s.routeBtn} />
        </Card>
      ) : null}

      {routes.length ? (
        <Card style={s.mapCard} padded={false}>
          <View style={s.mapInner}>
            <MapView
              ref={mapRef}
              style={StyleSheet.absoluteFill}
              provider={MAP_PROVIDER}
              initialRegion={mapRegion}
              region={mapRegion}
            >
              {origin ? (
                <Marker coordinate={{ latitude: origin.lat, longitude: origin.lng }} title="Start (you)" pinColor={colors.primary} />
              ) : null}
              {!Number.isNaN(parseFloat(dest.lat)) && !Number.isNaN(parseFloat(dest.lng)) ? (
                <Marker
                  coordinate={{ latitude: parseFloat(dest.lat), longitude: parseFloat(dest.lng) }}
                  title={destLabel || "Destination"}
                  pinColor={colors.success}
                />
              ) : null}
              {selectedPoints.length > 1 ? (
                <Polyline
                  coordinates={selectedPoints}
                  strokeColor={selectedRoute?.estimated ? colors.warning : colors.primary}
                  strokeWidth={5}
                />
              ) : null}
            </MapView>
          </View>
          <View style={s.mapCaption}>
            <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
            <Text style={s.mapCaptionText}>
              {providerText || "Route line shown on map"}
              {selectedRoute?.estimated ? " — straight line estimate only (routing service unavailable)." : " — tap a route below to switch lines, then open in Google Maps for turn-by-turn."}
            </Text>
          </View>
          <Button label="Open turn-by-turn in Google Maps" variant="secondary" size="sm" onPress={() => openInMaps(selectedRoute)} style={s.mapBtn} />
        </Card>
      ) : null}

      {!loading && !error && routes.length
        ? routes.map((r, i) => {
            const active = (routes[selectedIdx] ? selectedIdx : 0) === i;
            return (
              <Pressable key={`${r.summary}-${i}`} onPress={() => setSelectedIdx(i)}>
                <Card style={[s.route, active && s.routeSelected]}>
                  <View style={s.routeHead}>
                    <View style={s.flex}>
                      <Text style={s.routeName} numberOfLines={2}>
                        {r.summary || `Route ${i + 1}`}
                      </Text>
                      <Text style={s.routeMeta}>
                        {r.distance}  ·  {r.duration}
                      </Text>
                    </View>
                    {r.safest ? <Badge label="Lowest risk" tone="success" /> : null}
                  </View>

                  {r.estimated ? (
                    <Text style={s.estimatedNote}>Straight-line estimate — open Google Maps for turn-by-turn directions.</Text>
                  ) : null}
                  {r.note && !r.estimated ? <Text style={s.noteText}>{r.note}</Text> : null}

                  <View style={s.routeRisk}>
                    <View style={s.flex}>
                      <Text style={s.routeRiskLabel}>Area & time risk estimate along route</Text>
                      <View style={s.riskBar}>
                        <View
                          style={[
                            s.riskFill,
                            {
                              width: `${Math.min(100, Math.max(12, Number(r.risk_score || 0) * 45))}%`,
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

                  {active ? (
                    <Text style={s.shownNote}>Showing on map above</Text>
                  ) : null}
                  <Button
                    label="Open in Google Maps"
                    variant="secondary"
                    size="sm"
                    onPress={() => openInMaps(r)}
                    style={s.routeBtn}
                  />
                </Card>
              </Pressable>
            );
          })
        : null}

      {!loading && !error && !routes.length ? (
        <EmptyState
          icon={<Ionicons name="map-outline" size={40} color={colors.primary} />}
          title="Plan a safer journey"
          message="Search a destination, tap Nearest police / Nearest hospital, or enter coordinates. Suraksha draws each route on the map, ranks it by area/time risk, and opens the exact route in Google Maps."
        />
      ) : null}
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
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
  shortcutRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  searchBtn: { marginTop: spacing.xs },
  suggBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, marginTop: spacing.sm, overflow: "hidden" },
  suggItem: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.sm + 2, backgroundColor: colors.surfaceAlt },
  suggBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  suggTitle: { fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, color: colors.text },
  suggSub: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  coordRow: { flexDirection: "row", gap: spacing.sm },
  useHere: { marginBottom: spacing.sm },
  originNote: { fontSize: typography.size.sm, color: colors.textSubtle, marginBottom: spacing.md },
  findBtn: { marginTop: spacing.xs },

  errorCard: { marginBottom: spacing.base },
  errorTitle: { color: colors.dangerDark, fontWeight: typography.weight.bold, fontSize: typography.size.md },
  errorBody: { color: colors.dangerDark, marginTop: spacing.xs, fontSize: typography.size.base, lineHeight: 20 },

  mapCard: { marginBottom: spacing.base, overflow: "hidden" },
  mapInner: { height: 240, width: "100%", position: "relative" },
  mapCaption: { flexDirection: "row", alignItems: "center", gap: 6, padding: spacing.md, paddingBottom: 0 },
  mapCaptionText: { flex: 1, fontSize: typography.size.xs, color: colors.textMuted, lineHeight: 17 },
  mapBtn: { margin: spacing.md },

  route: { marginBottom: spacing.md },
  routeSelected: { borderColor: colors.primary, borderWidth: 2 },
  routeHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  routeName: { fontSize: typography.size.base, fontWeight: typography.weight.bold, color: colors.text },
  routeMeta: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },
  estimatedNote: { color: colors.warningDark, fontSize: typography.size.xs, marginTop: spacing.sm, fontWeight: typography.weight.semiBold },
  noteText: { color: colors.textMuted, fontSize: typography.size.xs, marginTop: spacing.xs },
  routeRisk: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginVertical: spacing.md },
  routeRiskLabel: { fontSize: typography.size.sm, color: colors.textMuted, marginBottom: spacing.xs },
  riskBar: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceSunken, overflow: "hidden" },
  riskFill: { height: 8, borderRadius: 4 },
  shownNote: { color: colors.primary, fontSize: typography.size.xs, fontWeight: typography.weight.bold, marginBottom: spacing.sm },
  routeBtn: { marginTop: spacing.xs },
}));
