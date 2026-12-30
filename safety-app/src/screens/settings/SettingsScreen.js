import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Linking, Pressable, Switch, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { requestRecordingPermissionsAsync } from "expo-audio";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AppHeader from "../../components/AppHeader";
import { Divider, ListRow, SectionHeader } from "../../components/List";
import { useSettings } from "../../context/SettingsContext";
import { useAlert } from "../../context/AlertContext";
import { useToast } from "../../context/ToastContext";
import { getVoiceCapability, getVoiceRuntimeStatus, subscribeVoiceStatus, testPhraseRecognition } from "../../utils/voiceActivation";
import { colors, fonts, radii, spacing, typography, createThemedStyles } from "../../theme";

const SENSITIVITIES = [
  { label: "Low", value: 0.35 },
  { label: "Medium", value: 0.6 },
  { label: "High", value: 0.85 },
];

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी (Hindi)" },
  { code: "es", label: "Español" },
];

const THEMES = [
  {
    mode: "dark",
    title: "Midnight",
    subtitle: "Signature aurora glass",
    swatch: ["#141B44", "#0A1026", "#070C1C"],
    accent: "#7C6CFF",
  },
  {
    mode: "light",
    title: "Daybreak",
    subtitle: "Luminous frosted light",
    swatch: ["#F4F1FF", "#E8F1FF", "#FFFFFF"],
    accent: "#5B4BFF",
  },
];

export default function SettingsScreen({ navigation }) {
  const { settings, updateSettings } = useSettings();
  const { beginCountdown } = useAlert();
  const toast = useToast();

  const setLanguage = (code) => updateSettings({ language: code });

  const cap = useMemo(() => getVoiceCapability(), []);
  const [phraseDraft, setPhraseDraft] = useState(settings.voiceWakePhrase || "help suraksha");
  const [voiceStatus, setVoiceStatus] = useState(getVoiceRuntimeStatus());
  const [phraseTest, setPhraseTest] = useState({ busy: false, result: null, error: "" });
  const phraseDraftRef = useRef(phraseDraft);
  const savedPhraseRef = useRef((settings.voiceWakePhrase || "help suraksha").trim());

  const usingLoudnessFallback =
    !!settings.voiceActivationEnabled && voiceStatus.engine === "loudness" && cap.exact;
  const exactActive = cap.exact && !usingLoudnessFallback;

  useEffect(() => {
    setPhraseDraft(settings.voiceWakePhrase || "help suraksha");
  }, [settings.voiceWakePhrase]);

  useEffect(() => {
    phraseDraftRef.current = phraseDraft;
  }, [phraseDraft]);

  useEffect(() => {
    savedPhraseRef.current = (settings.voiceWakePhrase || "help suraksha").trim();
  }, [settings.voiceWakePhrase]);

  useEffect(() => subscribeVoiceStatus(setVoiceStatus), []);

  // Debounce saving phrase edits so typing does not restart the microphone on every key.
  useEffect(() => {
    const clean = phraseDraft.trim();
    if (clean.length < 2 || clean === (settings.voiceWakePhrase || "").trim()) return undefined;
    const t = setTimeout(() => updateSettings({ voiceWakePhrase: clean }), 900);
    return () => clearTimeout(t);
  }, [phraseDraft, settings.voiceWakePhrase, updateSettings]);

  // Flush a just-typed phrase if the user navigates away before the debounce fires.
  useEffect(() => {
    return () => {
      const clean = String(phraseDraftRef.current || "").trim();
      if (clean.length >= 2 && clean !== savedPhraseRef.current) {
        updateSettings({ voiceWakePhrase: clean });
      }
    };
  }, [updateSettings]);

  const commitPhrase = () => {
    const clean = phraseDraft.trim();
    if (clean.length < 2) {
      setPhraseDraft(settings.voiceWakePhrase || "help suraksha");
      return;
    }
    if (clean !== (settings.voiceWakePhrase || "").trim()) {
      updateSettings({ voiceWakePhrase: clean });
    }
  };

  const toggleVoice = async (v) => {
    const clean = phraseDraft.trim();
    const patch = { voiceActivationEnabled: v };
    if (clean.length >= 2) {
      if (clean !== (settings.voiceWakePhrase || "").trim()) patch.voiceWakePhrase = clean;
    } else if (v) {
      patch.voiceWakePhrase = settings.voiceWakePhrase || "help suraksha";
      setPhraseDraft(patch.voiceWakePhrase);
    }
    if (v) {
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm?.granted) {
          Alert.alert(
            "Microphone permission needed",
            "Voice SOS needs microphone access to hear your custom wake phrase. Allow microphone permission in system settings, then turn Voice SOS on again.",
            [
              { text: "Open settings", onPress: () => Linking.openSettings?.() },
              { text: "Cancel", style: "cancel" },
            ]
          );
          return;
        }
      } catch (e) {
        // Platform permission helper failed; let the engine report errors too.
      }
      if (cap.engine === "serverstt") {
        toast.show("Voice SOS listening via server speech recognition. Speak your phrase clearly.", "info", 4500);
      }
    }
    updateSettings(patch);
  };

  const testVoiceSos = () => {
    beginCountdown("voice");
    toast.show("Voice SOS test: 5-second SOS countdown started (tap Cancel to stop).", "info", 4500);
  };

  const runPhraseTest = async () => {
    const phrase = phraseDraft.trim() || settings.voiceWakePhrase || "help suraksha";
    setPhraseTest({ busy: true, result: null, error: "" });
    try {
      const result = await testPhraseRecognition({ phrase, language: settings.language || "en" });
      setPhraseTest({ busy: false, result, error: "" });
      toast.show(
        result.matched
          ? `Phrase recognised: “${result.transcript || phrase}” — Voice SOS will trigger.`
          : `Backend heard: “${result.transcript || "(nothing)"}” — try speaking your phrase more clearly.`,
        result.matched ? "success" : "warning",
        5000
      );
    } catch (e) {
      setPhraseTest({ busy: false, result: null, error: e?.message || "Phrase test failed." });
    }
  };

  return (
    <Screen>
      <AppHeader eyebrow="PERSONALISE" title="Settings" subtitle="Appearance, notifications and privacy" onBack={() => navigation.goBack()} />

      <SectionHeader title="Appearance" />
      <View style={s.themeRow}>
        {THEMES.map((t) => {
          const active = settings.themeMode === t.mode;
          return (
            <Pressable
              key={t.mode}
              onPress={() => updateSettings({ themeMode: t.mode })}
              style={({ pressed }) => [s.themeCard, active && s.themeCardActive, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <LinearGradient colors={t.swatch} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.themePreview}>
                <View style={[s.previewOrb, { backgroundColor: t.accent }]} />
                <View style={s.previewCard}>
                  <View style={[s.previewLine, { backgroundColor: t.mode === "dark" ? "rgba(255,255,255,0.55)" : "rgba(20,27,60,0.55)" }]} />
                  <View style={[s.previewLineShort, { backgroundColor: t.mode === "dark" ? "rgba(255,255,255,0.25)" : "rgba(20,27,60,0.25)" }]} />
                </View>
                <View style={[s.previewPill, { backgroundColor: t.accent }]} />
              </LinearGradient>
              <View style={s.themeLabelRow}>
                <Text style={s.themeTitle}>{t.title}</Text>
                {active ? (
                  <Ionicons name="checkmark-circle" size={17} color={colors.primary} />
                ) : (
                  <Ionicons name="ellipse-outline" size={16} color={colors.textSubtle} />
                )}
              </View>
              <Text style={s.themeSub}>{t.subtitle}</Text>
            </Pressable>
          );
        })}
      </View>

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

      <SectionHeader title="Voice SOS activation" />
      <Card>
        <View style={s.voiceHead}>
          <View style={s.voiceIconWrap}>
            <Ionicons name="mic-outline" size={22} color={colors.primary} />
          </View>
          <View style={s.flex}>
            <Text style={s.voiceTitle}>Trigger SOS by saying your phrase</Text>
            <Text style={s.voiceSub}>
              Custom phrase: “{(settings.voiceWakePhrase || "help suraksha").trim()}”
            </Text>
          </View>
          <Switch value={settings.voiceActivationEnabled} onValueChange={toggleVoice} />
        </View>

        <View style={s.voiceDivider} />

        <Input
          label="Your wake phrase (customised word)"
          value={phraseDraft}
          onChangeText={setPhraseDraft}
          onBlur={commitPhrase}
          onSubmitEditing={commitPhrase}
          placeholder="e.g. help suraksha"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          helper={
            cap.engine === "serverstt"
              ? "Minimum 2 characters. Recognized on the Suraksha backend — speak your phrase clearly near the phone, one phrase at a time."
              : exactActive
                ? "Minimum 2 characters. Say it clearly — exact phrase matching is on."
                : "Minimum 2 characters. Say it clearly near the phone."
          }
        />

        <Text style={s.voiceLabel}>
          Microphone sensitivity {cap.engine === "serverstt" ? "(voice detection)" : ""}
        </Text>
        <View style={s.sensRow}>
          {SENSITIVITIES.map((opt) => {
            const active = Math.abs((settings.voiceSensitivity ?? 0.6) - opt.value) < 0.05;
            return (
              <Pressable
                key={opt.label}
                onPress={() => updateSettings({ voiceSensitivity: opt.value })}
                style={[s.sensChip, active && s.sensChipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[s.sensText, active && s.sensTextActive]}>{opt.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[s.modeBox, exactActive ? s.modeBoxExact : s.modeBoxApprox]}>
          <View style={s.modeTitleRow}>
            <Ionicons
              name={exactActive ? "checkmark-circle" : "information-circle"}
              size={16}
              color={exactActive ? colors.success : colors.warning}
            />
            <Text style={s.modeTitle}>
              {usingLoudnessFallback
                ? "Speech service unavailable — loudness fallback active"
                : cap.title}
            </Text>
          </View>
          <Text style={s.modeDesc}>
            {usingLoudnessFallback
              ? `Suraksha could not start the device speech service, so it is listening for a clear, loud voice instead. ${cap.description}`
              : cap.description}
          </Text>
          {settings.voiceActivationEnabled ? (
            <View style={s.liveStatusRow}>
              <View
                style={[
                  s.liveDot,
                  {
                    backgroundColor:
                      voiceStatus.state === "error"
                        ? colors.danger
                        : voiceStatus.state === "listening" && exactActive && voiceStatus.exact !== false
                          ? colors.success
                          : colors.warning,
                  },
                ]}
              />
              <Text style={s.liveStatusText}>
                {voiceStatus.state === "listening" || voiceStatus.state === "triggered"
                  ? voiceStatus.label || voiceStatus.message || "Microphone is listening now"
                  : voiceStatus.state === "error"
                    ? voiceStatus.label || "Voice SOS needs attention"
                    : voiceStatus.message || voiceStatus.label || "Voice status"}
              </Text>
            </View>
          ) : null}
          {settings.voiceActivationEnabled && voiceStatus.lastHeard ? (
            <Text style={s.lastHeardText} numberOfLines={3}>
              Last heard: “{voiceStatus.lastHeard}”
            </Text>
          ) : null}
          {settings.voiceActivationEnabled && cap.engine === "serverstt" ? (
            <Text style={s.note}>
              Tip: if “Last heard” is empty or errors appear, check that the backend is running and your phone points to it
              (Profile → Backend server). The first spoken phrase after backend start can take a few extra seconds while the model warms up.
            </Text>
          ) : null}
          {voiceStatus.state === "error" && voiceStatus.message ? (
            <Text style={s.voiceErrorText}>{voiceStatus.message}</Text>
          ) : null}
        </View>

        <Button
          label="Test SOS countdown now"
          variant="soft"
          icon={<Ionicons name="megaphone-outline" size={17} color={colors.primary} />}
          onPress={testVoiceSos}
          style={s.voiceTestBtn}
        />
        <Button
          label={phraseTest.busy ? "Listening… say your phrase now" : "Test my wake phrase (microphone)"}
          variant="secondary"
          loading={phraseTest.busy}
          icon={<Ionicons name="mic-outline" size={17} color={colors.primary} />}
          onPress={runPhraseTest}
          style={s.voiceTestBtn}
        />
        {phraseTest.result ? (
          <Text style={[s.note, { color: phraseTest.result.matched ? colors.success : colors.warningDark }]}>
            {phraseTest.result.matched ? "✓ Matched" : "✗ Not matched"} — backend heard “{phraseTest.result.transcript || "(silence)"}”
            via {phraseTest.result.model}. {phraseTest.result.matched ? "Voice SOS activation is working." : "Say your exact phrase clearly near the phone and test again."}
          </Text>
        ) : null}
        {phraseTest.error ? <Text style={s.voiceErrorText}>{phraseTest.error}</Text> : null}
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

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
  voiceHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  voiceIconWrap: {
    width: 42, height: 42, borderRadius: radii.md, backgroundColor: colors.primarySoft,
    alignItems: "center", justifyContent: "center",
  },
  voiceTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text, fontFamily: fonts.bodyBold },
  voiceSub: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2, fontFamily: fonts.body },
  voiceDivider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.base },
  voiceLabel: { fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, color: colors.textMuted, marginBottom: spacing.sm },
  sensRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.base },
  sensChip: {
    flex: 1, alignItems: "center", paddingVertical: spacing.sm, borderRadius: radii.pill,
    backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border,
  },
  sensChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  sensText: { color: colors.textMuted, fontSize: typography.size.sm, fontWeight: typography.weight.semiBold },
  sensTextActive: { color: colors.white },
  modeBox: { borderRadius: radii.md, padding: spacing.md, borderWidth: 1, marginBottom: spacing.md },
  modeBoxExact: { backgroundColor: colors.successSoft, borderColor: colors.successBorder },
  modeBoxApprox: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
  modeTitleRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  modeTitle: { flex: 1, fontSize: typography.size.sm, fontWeight: typography.weight.bold, color: colors.text },
  modeDesc: { fontSize: typography.size.xs, color: colors.textMuted, lineHeight: 18, fontFamily: fonts.body },
  liveStatusRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  liveStatusText: { flex: 1, fontSize: typography.size.xs, fontWeight: typography.weight.semiBold, color: colors.text },
  lastHeardText: { fontSize: typography.size.xs, color: colors.textSubtle, marginTop: 4, fontFamily: fonts.body },
  voiceErrorText: { fontSize: typography.size.xs, color: colors.danger, marginTop: 4 },
  voiceTestBtn: { marginTop: 0 },
  note: { fontSize: typography.size.xs, color: colors.textSubtle, marginTop: spacing.xs, marginBottom: spacing.sm, fontFamily: fonts.body },
  privacyCard: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", marginTop: spacing.base, marginBottom: spacing.sm },
  privacyText: { flex: 1, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: 19, fontFamily: fonts.body },

  themeRow: { flexDirection: "row", gap: spacing.md },
  themeCard: {
    flex: 1, backgroundColor: colors.glass, borderRadius: radii.xl, padding: spacing.md,
    borderWidth: 1, borderColor: colors.glassBorder,
  },
  themeCardActive: { borderColor: colors.primary, shadowColor: "#7C6CFF", shadowOpacity: 0.28, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
  themePreview: { height: 86, borderRadius: radii.lg, overflow: "hidden", padding: spacing.sm + 2, justifyContent: "flex-end" },
  previewOrb: { position: "absolute", width: 78, height: 78, borderRadius: 39, top: -28, right: -20, opacity: 0.55 },
  previewCard: {
    backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 9, padding: 7, gap: 5,
    width: "72%", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", marginBottom: 7,
  },
  previewLine: { height: 5, borderRadius: 3, width: "80%" },
  previewLineShort: { height: 4, borderRadius: 2, width: "55%" },
  previewPill: { position: "absolute", right: spacing.sm + 2, bottom: spacing.sm + 2, width: 26, height: 8, borderRadius: 4 },
  themeLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.md },
  themeTitle: { fontSize: typography.size.sm + 1, color: colors.text, fontFamily: fonts.heading },
  themeSub: { fontSize: 10, color: colors.textSubtle, marginTop: 2, fontFamily: fonts.body },
}));
