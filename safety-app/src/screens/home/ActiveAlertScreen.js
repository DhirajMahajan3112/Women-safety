import React, { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Platform, Share, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import MapView, { Marker, Polyline } from "../../components/MapViewCompat";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import AppHeader from "../../components/AppHeader";
import { Divider, ListRow } from "../../components/List";
import { useAlert } from "../../context/AlertContext";
import { useToast } from "../../context/ToastContext";
import { sosApi } from "../../api/endpoints";
import { formatDuration, formatRelative } from "../../utils/format";
import { MAP_PROVIDER } from "../../utils/maps";
import useTicker from "../../hooks/useTicker";

import { colors, radii, spacing, typography } from "../../theme";

const REFRESH_MS = 5000;

export default function ActiveAlertScreen({ navigation }) {
  const { activeAlert, resolveSOS, lastLocation } = useAlert();
  const toast = useToast();
  const mapRef = useRef(null);

  const [trail, setTrail] = useState([]);
  const [loading, setLoading] = useState(true);
  const [server, setServer] = useState(null);

  const elapsed = useTicker(activeAlert?.started_at, !!activeAlert);
  const current = lastLocation || (server ? { lat: server.lat, lng: server.lng } : null);

  const load = useCallback(async () => {
    if (!activeAlert) return;
    try {
      const data = await sosApi.detail(activeAlert.alert_id);
      setServer(data);
      const points = (data.trail || []).map((p) => ({ latitude: p.lat, longitude: p.lng }));
      setTrail(points);
    } catch (e) {
      /* keep the last known position */
    } finally {
      setLoading(false);
    }
  }, [activeAlert]);

  useEffect(() => {
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const shareLink = async () => {
    if (!activeAlert?.track_link) return;
    try {
      await Share.share({
        message: `EMERGENCY! I need help. Track my live location: ${activeAlert.track_link}`,
      });
    } catch (e) {
      /* user dismissed the sheet */
    }
  };

  const copyLink = async () => {
    if (!activeAlert?.track_link) return;
    await Clipboard.setStringAsync(activeAlert.track_link);
    toast.show("Tracking link copied", "success");
  };

  const onResolve = async () => {
    const ok = await resolveSOS();
    if (ok) {
      toast.show("Alert closed. Contacts notified that you are safe.", "success");
      navigation.goBack();
    }
  };

  if (!activeAlert) {
    return (
      <Screen>
        <AppHeader title="Live tracking" onBack={() => navigation.goBack()} />
        <Card>
          <Text style={s.empty}>There is no active alert right now.</Text>
        </Card>
      </Screen>
    );
  }

  const region = current
    ? {
        latitude: current.lat,
        longitude: current.lng,
        latitudeDelta: 0.012,
        longitudeDelta: 0.012,
      }
    : { latitude: 28.61, longitude: 77.21, latitudeDelta: 0.05, longitudeDelta: 0.05 };

  return (
    <Screen scroll={false} padded={false}>
      <View style={s.wrap}>
        <View style={s.header}>
          <AppHeader
            title="Live tracking"
            subtitle={`Alert running for ${formatDuration(elapsed)}`}
            onBack={() => navigation.goBack()}
            compact
          />
        </View>

        <View style={s.mapWrap}>
          <MapView
            ref={mapRef}
            style={Platform.OS === "web" ? { flex: 1 } : StyleSheet.absoluteFill}
            provider={MAP_PROVIDER}
            initialRegion={region}
            showsUserLocation={Platform.OS !== "web"}
            showsMyLocationButton={false}
            toolbarEnabled={false}
          >
            {trail.length > 1 ? (
              <Polyline coordinates={trail} strokeColor={colors.danger} strokeWidth={5} />
            ) : null}
            {current ? (
              <Marker
                coordinate={{ latitude: current.lat, longitude: current.lng }}
                title="You are here"
                description={new Date().toLocaleTimeString()}
                pinColor={colors.danger}
              />
            ) : null}
          </MapView>

          <View style={s.mapBadge}>
            <View style={s.liveDot} />
            <Text style={s.mapBadgeText}>LIVE</Text>
          </View>

          <View style={s.mapFooter}>
            <Text style={s.mapFooterText}>
              {loading ? "Locating…" : "Location is shared with your contacts"}
            </Text>
          </View>
        </View>

        <View style={s.sheet}>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>Contacts notified</Text>
            <Text style={s.sheetCount}>
              {(activeAlert.contacts?.length || 0) || "—"} recipients
            </Text>
          </View>

          {activeAlert.contacts?.length ? (
            activeAlert.contacts.map((c, i) => (
              <View key={c.phone || i}>
                {i > 0 ? <Divider /> : null}
                <ListRow
                  icon={<Ionicons name="person-circle-outline" size={22} color={colors.primary} />}
                  title={c.name || c.phone}
                  subtitle={c.phone}
                  right={<Ionicons name="checkmark-circle" size={18} color={colors.success} />}
                />
              </View>
            ))
          ) : (
            <Text style={s.empty}>
              Add emergency contacts so the right people are told when you press SOS.
            </Text>
          )}

          <Button
            label="Call emergency (112)"
            variant="danger"
            icon={<Ionicons name="call" size={18} color={colors.white} />}
            onPress={() => Linking.openURL("tel:112").catch(() => toast.show("Could not open the phone dialer", "error"))}
          />
          <View style={s.rowGap} />
          <Button
            label="Share tracking link"
            icon={<Ionicons name="share-social-outline" size={18} color={colors.white} />}
            onPress={shareLink}
          />
          <View style={s.rowGap} />
          <View style={s.row}>
            <Button
              label="Copy link"
              variant="secondary"
              size="sm"
              fullWidth={false}
              style={s.flex}
              onPress={copyLink}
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
          <Text style={s.started}>Started {formatRelative(activeAlert.started_at)}</Text>
        </View>
      </View>
    </Screen>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1 },
  flex: { flex: 1 },
  rowGap: { height: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm },
  header: { paddingHorizontal: spacing.base },
  mapWrap: {
    flex: 1,
    margin: spacing.base,
    marginBottom: 0,
    borderRadius: radii.lg,
    overflow: "hidden",
    backgroundColor: colors.surfaceSunken,
  },
  mapBadge: {
    position: "absolute",
    top: spacing.md,
    left: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.white },
  mapBadgeText: { color: colors.white, fontWeight: typography.weight.black, fontSize: typography.size.xs, letterSpacing: 1 },
  mapFooter: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.md,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  mapFooterText: { color: colors.textMuted, fontSize: typography.size.sm, fontWeight: typography.weight.semiBold },

  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    padding: spacing.base,
    paddingBottom: spacing.xl,
    gap: spacing.xs,
  },
  sheetHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.xs },
  sheetTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  sheetCount: { fontSize: typography.size.sm, color: colors.textMuted },
  empty: { color: colors.textMuted, fontSize: typography.size.base, paddingVertical: spacing.md, lineHeight: 20 },
  started: { textAlign: "center", color: colors.textSubtle, fontSize: typography.size.xs, marginTop: spacing.sm },
});
