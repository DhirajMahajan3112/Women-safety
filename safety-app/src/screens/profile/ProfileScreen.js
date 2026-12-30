import React, { useEffect, useState } from "react";
import { Alert, Platform, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Constants from "expo-constants";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AppHeader from "../../components/AppHeader";
import { Divider, ListRow, SectionHeader } from "../../components/List";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { authApi, systemApi } from "../../api/endpoints";
import { DEFAULT_BASE_URL, getBaseUrl, resetBaseUrl, saveBaseUrl } from "../../config/server";
import { registerForPushNotifications, PUSH_REASONS } from "../../utils/push";
import { initials } from "../../utils/format";
import { colors, fonts, gradients, radii, spacing, typography, createThemedStyles } from "../../theme";

export default function ProfileScreen({ navigation }) {
  const { user, signOut } = useAuth();
  const toast = useToast();
  const [server, setServer] = useState(getBaseUrl());
  const [editingServer, setEditingServer] = useState(false);
  const [serverDraft, setServerDraft] = useState(getBaseUrl());
  const [health, setHealth] = useState(null);

  useEffect(() => {
    systemApi
      .health()
      .then((h) => setHealth(h))
      .catch(() => setHealth(null));
  }, [server]);

  const saveServer = async () => {
    try {
      const url = await saveBaseUrl(serverDraft);
      setServer(url);
      setEditingServer(false);
      toast.show(`Server set to ${url}`, "success");
    } catch (e) {
      toast.show(e.message || "Invalid server address", "error");
    }
  };

  const restoreServer = async () => {
    const url = await resetBaseUrl();
    setServer(url);
    setServerDraft(url);
    setEditingServer(false);
    toast.show("Server reset to the default", "info");
  };

  const enablePush = async () => {
    const result = await registerForPushNotifications();
    if (!result?.ok) {
      toast.show(
        PUSH_REASONS[result?.reason] || PUSH_REASONS.error,
        "warning"
      );
      return;
    }
    try {
      await authApi.saveFcmToken(result.token, result.provider);
      toast.show("Push notifications enabled", "success");
    } catch (e) {
      toast.show(e.message || "Could not save the push token", "error");
    }
  };

  const confirmSignOut = () => {
    const message = "You will need to sign in again to raise an SOS.";
    if (Platform.OS === "web") {
      if (globalThis.confirm(`Sign out? ${message}`)) void signOut();
      return;
    }
    Alert.alert("Sign out", message, [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: signOut },
    ]);
  };

  return (
    <Screen>
      <AppHeader eyebrow="SAFETY IDENTITY" title="Profile" subtitle="Account, server and app settings" />

      <Card padded={false} style={s.profileCard}>
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(124,108,255,0.4)", "rgba(34,211,238,0.1)", "rgba(34,211,238,0)"]}
          locations={[0, 0.4, 0.82]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={s.profileCover}
        />
        <View style={s.profileBody}>
          <View style={s.avatarWrap}>
            <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.avatar}>
              <Text style={s.avatarText}>{initials(user?.name)}</Text>
            </LinearGradient>
            <View style={s.avatarDot} />
          </View>
          <View style={s.profileText}>
            <Text style={s.name}>{user?.name || "Guest"}</Text>
            <Text style={s.phone}>{user?.phone}</Text>
            {user?.email ? <Text style={s.email}>{user.email}</Text> : null}
          </View>
          <Pressable
            onPress={() => navigation.navigate("EditProfile")}
            style={({ pressed }) => [s.editBtn, pressed && { opacity: 0.75 }]}
            accessibilityLabel="Edit profile"
          >
            <Ionicons name="create-outline" size={18} color={colors.primaryDark} />
          </Pressable>
        </View>
        <View style={s.profileChips}>
          <View style={s.profileChip}>
            <Ionicons name="shield-checkmark" size={13} color={colors.accent} />
            <Text style={s.profileChipText}>Private by design</Text>
          </View>
          <View style={s.profileChip}>
            <Ionicons name="radio-button-on" size={13} color={colors.success} />
            <Text style={s.profileChipText}>Guardian alerts ready</Text>
          </View>
        </View>
      </Card>

      <SectionHeader title="Emergency" />
      <Card padded={false}>
        <ListRow
          icon={<Ionicons name="call-outline" size={19} color={colors.danger} />}
          title="Helplines and safety tips"
          subtitle="112, 1091, 108 and what to do in an emergency"
          onPress={() => navigation.navigate("Help")}
          right={<Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />}
        />
        <Divider />
        <ListRow
          icon={<Ionicons name="people-outline" size={19} color={colors.primary} />}
          title="Emergency contacts"
          subtitle="People who get notified when you press SOS"
          onPress={() => navigation.navigate("Contacts")}
          right={<Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />}
        />
      </Card>

      <SectionHeader title="Settings" />
      <Card padded={false}>
        <ListRow
          icon={<Ionicons name="settings-outline" size={19} color={colors.primary} />}
          title="App settings"
          subtitle="Dark mode, language, notifications, privacy"
          onPress={() => navigation.navigate("Settings")}
          right={<Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />}
        />
        <Divider />
        <ListRow
          icon={<Ionicons name="medkit-outline" size={19} color={colors.success} />}
          title="Medical & emergency info"
          subtitle={user?.blood_group ? `Blood group: ${user.blood_group}` : "Add blood group and medical notes"}
          onPress={() => navigation.navigate("EditProfile")}
          right={<Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />}
        />
        {user?.role === "admin" ? (
          <>
            <Divider />
            <ListRow
              icon={<Ionicons name="shield-half-outline" size={19} color={colors.warning} />}
              title="Admin panel"
              subtitle="View incidents, users and analytics"
              onPress={() => navigation.navigate("Admin")}
              right={<Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />}
            />
          </>
        ) : null}
      </Card>

      <SectionHeader title="Notifications" />
      <Card padded={false}>
        <ListRow
          icon={<Ionicons name="notifications-outline" size={19} color={colors.primary} />}
          title="Enable push alerts"
          subtitle="Contacts using Suraksha are warned instantly"
          onPress={enablePush}
          right={<Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />}
        />
        <Divider />
        <ListRow
          icon={<Ionicons name="options-outline" size={19} color={colors.textMuted} />}
          title="Notification preferences"
          subtitle="Manage SOS and app notification settings"
          onPress={() => navigation.navigate("Settings")}
          right={<Ionicons name="chevron-forward" size={16} color={colors.textSubtle} />}
        />
      </Card>

      <SectionHeader title="Backend server" />
      <Card>
        {editingServer ? (
          <>
            <Input
              label="Server URL"
              value={serverDraft}
              onChangeText={setServerDraft}
              placeholder="http://192.168.1.7:8000"
              autoCapitalize="none"
              helper="Accounts are stored per server. Use the same HTTPS server URL on all devices to share one account."
            />
            <View style={s.row}>
              <Button
                label="Cancel"
                variant="secondary"
                size="sm"
                fullWidth={false}
                style={s.flex}
                onPress={() => {
                  setEditingServer(false);
                  setServerDraft(server);
                }}
              />
              <Button
                label="Save"
                size="sm"
                fullWidth={false}
                style={s.flex}
                onPress={saveServer}
              />
            </View>
          </>
        ) : (
          <>
            <Text style={s.serverValue}>{server}</Text>
            <Text style={s.serverMeta}>
              {health
                ? `Connected · DB: ${health.database === "supabase" ? "shared Supabase" : "local JSON (this server only)"} · SMS ${
                    health.sms ? "on" : "off"
                  }, push ${health.push ? "on" : "off"}`
                : "Not reachable. Check that the server is running."}
            </Text>
            <View style={s.row}>
              <Button
                label="Change"
                variant="secondary"
                size="sm"
                fullWidth={false}
                style={s.flex}
                onPress={() => {
                  setServerDraft(server);
                  setEditingServer(true);
                }}
              />
              <Button
                label="Reset"
                variant="secondary"
                size="sm"
                fullWidth={false}
                style={s.flex}
                onPress={restoreServer}
              />
            </View>
          </>
        )}
      </Card>

      <SectionHeader title="About" />
      <Card padded={false}>
        <ListRow
          icon={<Ionicons name="information-circle-outline" size={19} color={colors.textMuted} />}
          title="Suraksha"
          subtitle={`Version ${Constants.expoConfig?.version || "1.0.0"}`}
        />
        <Divider />
        <ListRow
          icon={<Ionicons name="server-outline" size={19} color={colors.textMuted} />}
          title="Default server"
          subtitle={DEFAULT_BASE_URL}
          onPress={restoreServer}
        />
        <Divider />
        <ListRow
          icon={<Ionicons name="lock-closed-outline" size={19} color={colors.textMuted} />}
          title="Privacy"
          subtitle="Your location is shared only while an alert is active"
        />
      </Card>

      <Button
        label="Sign out"
        variant="secondary"
        onPress={confirmSignOut}
        style={s.signOut}
        icon={<Ionicons name="log-out-outline" size={18} color={colors.danger} />}
      />
      <Text style={s.footer}>Made for everyone&apos;s safety.</Text>
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm },
  profileCard: { marginBottom: spacing.xs },
  profileCover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  profileBody: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, paddingBottom: spacing.md },
  avatarWrap: { position: "relative" },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.3)",
  },
  avatarDot: {
    position: "absolute", bottom: 2, right: 2, width: 14, height: 14, borderRadius: 7,
    backgroundColor: colors.success, borderWidth: 2, borderColor: colors.surface,
  },
  avatarText: { color: "#FFFFFF", fontFamily: fonts.displayBold, fontSize: typography.size.lg },
  profileText: { flex: 1 },
  name: { fontSize: typography.size.lg + 1, fontFamily: fonts.heading, color: colors.text, letterSpacing: -0.2 },
  phone: { fontSize: typography.size.sm + 0.5, color: colors.textMuted, marginTop: 3, fontFamily: fonts.bodyMedium },
  email: { fontSize: typography.size.sm, color: colors.textSubtle, marginTop: 1, fontFamily: fonts.body },
  editBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  profileChips: {
    flexDirection: "row", flexWrap: "wrap", gap: spacing.sm,
    paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, paddingTop: spacing.sm,
  },
  profileChip: {
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radii.pill,
    backgroundColor: colors.surfaceSunken, borderWidth: 1, borderColor: colors.border,
  },
  profileChipText: { color: colors.textMuted, fontSize: 10, fontFamily: fonts.bodySemiBold },
  serverValue: { fontSize: typography.size.base, color: colors.text, fontWeight: typography.weight.semiBold },
  serverMeta: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: spacing.xs, marginBottom: spacing.md },
  signOut: { marginTop: spacing.lg },
  footer: { textAlign: "center", color: colors.textSubtle, fontSize: typography.size.xs, marginTop: spacing.base },
}));
