import React, { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import MapView, { Marker, Polyline } from "../../components/MapViewCompat";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import AppHeader from "../../components/AppHeader";
import { Divider, ListRow } from "../../components/List";
import { useAlert, buildEmergencyMessage } from "../../context/AlertContext";
import { useToast } from "../../context/ToastContext";
import { sosApi } from "../../api/endpoints";
import { startSiren, stopSiren, subscribeSiren, isSirenActive } from "../../utils/safetyTools";
import { formatDuration, formatRelative } from "../../utils/format";
import { MAP_PROVIDER } from "../../utils/maps";
import useTicker from "../../hooks/useTicker";

import { colors, radii, spacing, typography, createThemedStyles } from "../../theme";

const REFRESH_MS = 5000;

export default function ActiveAlertScreen({ navigation }) {
  const { activeAlert, resolveSOS, lastLocation, sendManualSms } = useAlert();
  const toast = useToast();
  const mapRef = useRef(null);

  const [trail, setTrail] = useState([]);
  const [loading, setLoading] = useState(true);
  const [server, setServer] = useState(null);
  const [sirenOn, setSirenOn] = useState(false);
  const [manualSmsOpened, setManualSmsOpened] = useState(false);

  const elapsed = useTicker(activeAlert?.started_at, !!activeAlert);
  const current = lastLocation || (server ? { lat: server.lat, lng: server.lng } : null);

  useEffect(() => subscribeSiren((st) => setSirenOn(!!st.active)), []);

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
        message: buildEmergencyMessage(activeAlert.track_link, current?.lat, current?.lng),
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

  const onSendSms = async () => {
    const opened = await sendManualSms();
    if (opened) {
      setManualSmsOpened(true);
      toast.show("Messaging app opened — press Send in it to deliver the SMS.", "info", 5000);
    }
  };

  const onToggleSiren = async () => {
    if (isSirenActive()) {
      await stopSiren();
      toast.show("Siren stopped", "info");
    } else {
      const started = await startSiren();
      if (started) toast.show("Siren sounding", "warning");
      else toast.show("Siren can only play while the app is open.", "info");
    }
  };

  const onResolve = async () => {
    const res = await resolveSOS();
    if (res) {
      const smsSent = res.notify?.sms_sent;
      toast.show(
        typeof smsSent === "number"
          ? `Alert closed. Safety SMS sent to ${smsSent} contact(s).`
          : "Alert closed.",
        "success"
      );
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

  const region = current && (current.lat || current.lng)
    ? {
        latitude: current.lat,
        longitude: current.lng,
        latitudeDelta: 0.012,
        longitudeDelta: 0.012,
      }
    : { latitude: 28.61, longitude: 77.21, latitudeDelta: 0.05, longitudeDelta: 0.05 };

  const notify = activeAlert.notify;
  const smsSent = notify && typeof notify.sms_sent === "number" ? notify.sms_sent : null;
  const pushSent = notify && typeof notify.push_sent === "number" ? notify.push_sent : null;
  const contactCount = activeAlert.contacts?.length || 0;
  const allSmsDelivered = smsSent !== null && contactCount > 0 && smsSent >= contactCount;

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
            region={region}
            showsUserLocation={Platform.OS !== "web"}
            showsMyLocationButton={false}
            toolbarEnabled={false}
          >
            {trail.length > 1 ? (
              <Polyline coordinates={trail} strokeColor={colors.danger} strokeWidth={5} />
            ) : null}
            {current && (current.lat || current.lng) ? (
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

          <View style={s.mapFooter} pointerEvents="none">
            <Text style={s.mapFooterText}>
              {activeAlert.location_warning
                ? activeAlert.location_warning
                : loading
                ? "Locating…"
                : "Live location updates are running"}
            </Text>
          </View>
        </View>

        <ScrollView
          style={s.sheet}
          contentContainerStyle={s.sheetContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>Contact notifications</Text>
            <Text style={s.sheetCount}>{contactCount} recipient{contactCount === 1 ? "" : "s"}</Text>
          </View>

          {/* Honest delivery status — never claim SMS was sent when the gateway didn't. */}
          {contactCount === 0 ? (
            <View style={s.statusWarn}>
              <Text style={s.statusWarnTitle}>No emergency contacts saved</Text>
              <Text style={s.statusWarnBody}>
                Nobody was messaged automatically. Call 112 or share your live tracking link below now.
              </Text>
            </View>
          ) : allSmsDelivered ? (
            <View style={s.statusOk}>
              <Ionicons name="checkmark-circle" size={18} color={colors.success} />
              <Text style={s.statusOkText}>
                Server SMS sent to {smsSent} contact{ smsSent === 1 ? "" : "s" }.
                {pushSent !== null && pushSent > 0 ? ` Push delivered to ${pushSent} device(s).` : ""}
              </Text>
            </View>
          ) : (
            <View style={s.statusWarn}>
              <Text style={s.statusWarnTitle}>
                {smsSent !== null && smsSent > 0
                  ? `Server SMS reached ${smsSent} of ${contactCount} contacts`
                  : "Contacts have NOT received an SMS from the server yet"}
              </Text>
              <Text style={s.statusWarnBody}>
                {notify?.detail ||
                  (smsSent === null
                    ? "Delivery summary unavailable for this alert. Use the SMS button below to message contacts directly from your phone."
                    : notify?.sms_configured === false
                    ? "No SMS gateway (Twilio / Fast2SMS / MSG91) is configured on the server yet."
                    : "The SMS gateway did not confirm delivery.")}
              </Text>
              {pushSent !== null && pushSent > 0 ? (
                <Text style={s.statusPushNote}>Push notification delivered to {pushSent} device(s).</Text>
              ) : null}
              <Button
                label="Send emergency SMS from this phone"
                variant="danger"
                size="sm"
                icon={<Ionicons name="chatbubble-ellipses" size={16} color={colors.white} />}
                onPress={onSendSms}
                style={s.manualSmsBtn}
              />
              <Text style={s.manualSmsHint}>
                Opens your SMS app with the alert pre-filled — tap Send there to deliver.
                {manualSmsOpened ? " (SMS composer was opened; we can't see whether you tapped Send.)" : ""}
              </Text>
            </View>
          )}

          {activeAlert.contacts?.length ? (
            activeAlert.contacts.map((c, i) => (
              <View key={c.phone || i}>
                {i > 0 ? <Divider /> : null}
                <ListRow
                  icon={<Ionicons name="person-circle-outline" size={22} color={colors.primary} />}
                  title={c.name || c.phone}
                  subtitle={c.phone}
                  right={
                    <View style={s.contactBtns}>
                      <Ionicons
                        name="chatbubble-outline"
                        size={20}
                        color={colors.primary}
                        onPress={() =>
                          Linking.openURL(
                            `sms:${c.phone}?body=${encodeURIComponent(buildEmergencyMessage(activeAlert.track_link, current?.lat, current?.lng))}`
                          ).catch(() => {})
                        }
                      />
                      <Ionicons
                        name="call-outline"
                        size={20}
                        color={colors.success}
                        onPress={() => Linking.openURL(`tel:${c.phone}`).catch(() => {})}
                      />
                    </View>
                  }
                />
              </View>
            ))
          ) : null}

          <View style={s.btnRow}>
            <Button
              label={sirenOn ? "Stop siren" : "Sound siren"}
              variant={sirenOn ? "secondary" : "soft"}
              size="sm"
              fullWidth={false}
              style={s.flex}
              icon={<Ionicons name={sirenOn ? "volume-mute" : "volume-high"} size={17} color={colors.primary} />}
              onPress={onToggleSiren}
            />
            <Button
              label="Call 112"
              variant="danger"
              size="sm"
              fullWidth={false}
              style={s.flex}
              icon={<Ionicons name="call" size={17} color={colors.white} />}
              onPress={() => Linking.openURL("tel:112").catch(() => toast.show("Could not open the phone dialer", "error"))}
            />
          </View>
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
        </ScrollView>
      </View>
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  wrap: { flex: 1 },
  flex: { flex: 1 },
  rowGap: { height: spacing.sm },
  btnRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm, marginBottom: spacing.sm },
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
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#FFFFFF" },
  mapBadgeText: { color: "#FFFFFF", fontWeight: typography.weight.black, fontSize: typography.size.xs, letterSpacing: 1 },
  mapFooter: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.md,
    backgroundColor: "rgba(255,255,255,0.94)",
  },
  mapFooterText: { color: "#1E293B", fontSize: typography.size.xs, fontWeight: typography.weight.semiBold },

  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    maxHeight: "58%",
  },
  sheetContent: {
    padding: spacing.base,
    paddingBottom: spacing.xl + 24,
  },
  sheetHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.sm },
  sheetTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text },
  sheetCount: { fontSize: typography.size.sm, color: colors.textMuted },

  statusOk: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: colors.successSoft, borderColor: colors.successBorder, borderWidth: 1,
    borderRadius: radii.md, padding: spacing.md, marginBottom: spacing.sm,
  },
  statusOkText: { flex: 1, color: colors.successDark, fontSize: typography.size.sm, fontWeight: typography.weight.semiBold },
  statusWarn: {
    backgroundColor: colors.warningSoft, borderColor: colors.warningBorder, borderWidth: 1,
    borderRadius: radii.md, padding: spacing.md, marginBottom: spacing.sm,
  },
  statusWarnTitle: { color: colors.warningDark, fontWeight: typography.weight.bold, fontSize: typography.size.sm },
  statusWarnBody: { color: colors.text, fontSize: typography.size.xs, marginTop: 4, lineHeight: 18 },
  statusPushNote: { color: colors.successDark, fontSize: typography.size.xs, marginTop: 6, fontWeight: typography.weight.semiBold },
  manualSmsBtn: { marginTop: spacing.sm },
  manualSmsHint: { color: colors.textMuted, fontSize: 11, marginTop: 6, lineHeight: 16 },

  contactBtns: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  empty: { color: colors.textMuted, fontSize: typography.size.base, paddingVertical: spacing.md, lineHeight: 20 },
  started: { textAlign: "center", color: colors.textSubtle, fontSize: typography.size.xs, marginTop: spacing.sm },
}));
