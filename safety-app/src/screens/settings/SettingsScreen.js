import React from "react";
import { Linking, StyleSheet, Switch, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import AppHeader from "../../components/AppHeader";
import { Divider, ListRow, SectionHeader } from "../../components/List";
import { useSettings } from "../../context/SettingsContext";
import { colors, spacing, typography } from "../../theme";

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी (Hindi)" },
  { code: "es", label: "Español" },
];

export default function SettingsScreen({ navigation }) {
  const { settings, updateSettings } = useSettings();
  const dark = settings.themeMode === "dark";

  const setLanguage = (code) => updateSettings({ language: code });

  return (
    <Screen>
      <AppHeader title="Settings" subtitle="Appearance, notifications and privacy" onBack={() => navigation.goBack()} />

      <SectionHeader title="Appearance" />
      <Card padded={false}>
        <ListRow
          icon={<Ionicons name={dark ? "moon" : "sunny"} size={19} color={colors.primary} />}
          title="Dark mode"
          subtitle={dark ? "Dark theme is on" : "Light theme is on"}
          right={<Switch value={dark} onValueChange={(v) => updateSettings({ themeMode: v ? "dark" : "light" })} />}
        />
      </Card>

      <SectionHeader title="Language" />
      <Card padded={false}>
        {LANGUAGES.map((lang, i) => (
          <View key={lang.code}>
            {i > 0 ? <Divider /> : null}
            <ListRow
              icon={<Ionicons name="language-outline" size={19} color={colors.primary} />}
              title={lang.label}
              subtitle={settings.language === lang.code ? "Selected" : "Tap to select"}
              onPress={() => setLanguage(lang.code)}
              right={
                settings.language === lang.code ? (
                  <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                ) : (
                  <Ionicons name="ellipse-outline" size={18} color={colors.textSubtle} />
                )
              }
            />
          </View>
        ))}
      </Card>
      <Text style={s.note}>Language preference is saved on this device. Full translations can be added per release.</Text>

      <SectionHeader title="Notifications" />
      <Card padded={false}>
        <ListRow
          icon={<Ionicons name="notifications-outline" size={19} color={colors.primary} />}
          title="App notifications"
          subtitle="General updates and reminders"
          right={
            <Switch
              value={settings.notificationsEnabled}
              onValueChange={(v) => updateSettings({ notificationsEnabled: v })}
            />
          }
        />
        <Divider />
        <ListRow
          icon={<Ionicons name="warning-outline" size={19} color={colors.danger} />}
          title="Emergency & SOS alerts"
          subtitle="Important safety status updates"
          right={
            <Switch
              value={settings.sosAlertsEnabled}
              onValueChange={(v) => updateSettings({ sosAlertsEnabled: v })}
            />
          }
        />
      </Card>

      <SectionHeader title="Privacy & safety" />
      <Card padded={false}>
        <ListRow
          icon={<Ionicons name="location-outline" size={19} color={colors.primary} />}
          title="Share location with emergency contacts"
          subtitle="Used only during an active SOS alert"
          right={
            <Switch
              value={settings.shareLocationWithContacts}
              onValueChange={(v) => updateSettings({ shareLocationWithContacts: v })}
            />
          }
        />
        <Divider />
        <ListRow
          icon={<Ionicons name="shield-checkmark-outline" size={19} color={colors.success} />}
          title="Privacy mode"
          subtitle="Reduce sensitive info shown on-screen"
          right={
            <Switch value={settings.privacyMode} onValueChange={(v) => updateSettings({ privacyMode: v })} />
          }
        />
      </Card>

      <Card variant="flat" style={s.privacyCard}>
        <Ionicons name="lock-closed-outline" size={18} color={colors.textMuted} />
        <Text style={s.privacyText}>
          Suraksha stores your data securely. Your live location is shared only while an SOS alert is active, and you can
          close any alert with &quot;I&apos;m safe&quot;. You can manage permissions in your device settings.
        </Text>
      </Card>

      <ListRow
        icon={<Ionicons name="open-outline" size={18} color={colors.primary} />}
        title="System notification settings"
        subtitle="Open device settings for this app"
        onPress={() => Linking.openSettings?.()}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  note: { fontSize: typography.size.xs, color: colors.textSubtle, marginTop: spacing.xs, marginBottom: spacing.sm },
  privacyCard: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", marginTop: spacing.base },
  privacyText: { flex: 1, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: 18 },
});
