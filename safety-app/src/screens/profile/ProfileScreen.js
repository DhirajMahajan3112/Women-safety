import React, { useEffect, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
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
import { colors, spacing, typography } from "../../theme";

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
      <AppHeader title="Profile" subtitle="Account, server and app settings" />

      <Card style={s.profileCard}>
        <View style={s.avatar}>
          <Text style={s.avatarText}>{initials(user?.name)}</Text>
        </View>
        <View style={s.profileText}>
          <Text style={s.name}>{user?.name || "Guest"}</Text>
          <Text style={s.phone}>{user?.phone}</Text>
          {user?.email ? <Text style={s.email}>{user.email}</Text> : null}
        </View>
        <Pressable
          onPress={() => navigation.navigate("EditProfile")}
          style={s.editBtn}
          accessibilityLabel="Edit profile"
        >
          <Ionicons name="create-outline" size={18} color={colors.primary} />
        </Pressable>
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
              helper="Use the LAN address of the machine running the FastAPI server."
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
                ? `Connected - SMS ${health.sms ? "on" : "off"}, push ${health.push ? "on" : "off"}, risk model ${
                    health.risk_model ? "loaded" : "off"
                  }`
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

const s = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm },
  profileCard: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.white, fontWeight: typography.weight.bold, fontSize: typography.size.lg },
  profileText: { flex: 1 },
  name: { fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.text },
  phone: { fontSize: typography.size.base, color: colors.textMuted, marginTop: 2 },
  email: { fontSize: typography.size.sm, color: colors.textSubtle, marginTop: 1 },
  editBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  serverValue: { fontSize: typography.size.base, color: colors.text, fontWeight: typography.weight.semiBold },
  serverMeta: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: spacing.xs, marginBottom: spacing.md },
  signOut: { marginTop: spacing.lg },
  footer: { textAlign: "center", color: colors.textSubtle, fontSize: typography.size.xs, marginTop: spacing.base },
});
