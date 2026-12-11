import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import Button from "../../components/Button";
import Input from "../../components/Input";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { getBaseUrl, resetBaseUrl, saveBaseUrl } from "../../config/server";
import { colors, shadows, spacing, typography } from "../../theme";

export default function SignInScreen({ navigation }) {
  const { width } = useWindowDimensions();
  const { signIn } = useAuth();
  const toast = useToast();
  const [serverUrl, setServerUrl] = useState(getBaseUrl());
  const [serverDraft, setServerDraft] = useState(getBaseUrl());
  const [editingServer, setEditingServer] = useState(false);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const saveServer = async () => {
    try {
      const url = await saveBaseUrl(serverDraft);
      setServerUrl(url);
      setEditingServer(false);
      setError("");
    } catch (e) {
      setError(e.message || "Enter a valid server address.");
    }
  };

  const restoreDefaultServer = async () => {
    try {
      const url = await resetBaseUrl();
      setServerUrl(url);
      setServerDraft(url);
      setEditingServer(false);
      setError("");
    } catch (e) {
      setError(e.message || "Could not reset the server address.");
    }
  };

  const submit = async () => {
    if (!phone.trim() || !password) {
      setError("Enter your phone number and password.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const user = await signIn(phone.trim(), password);
      toast.show(`Welcome back, ${user.name}`, "success");
    } catch (e) {
      setError(e.message || "Could not sign in.");
    } finally {
      setBusy(false);
    }
  };

  const contentMaxWidth = Math.min(460, width - spacing.lg * 2);

  return (
    <LinearGradient colors={["#2F4766", "#3D5A80", "#4F6F94"]} style={s.bg}>
      <SafeAreaView style={s.safe}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.flex}>
          <ScrollView
            contentContainerStyle={s.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={[s.content, { maxWidth: contentMaxWidth }]}>
              <View style={s.hero}>
                <View style={s.logo}>
                  <Ionicons name="shield-checkmark" size={30} color={colors.white} />
                </View>
                <Text style={s.brand}>Suraksha</Text>
                <Text style={s.tagline}>A calm, reliable companion for everyday safety</Text>
              </View>

              <View style={s.card}>
                <Text style={s.title}>Welcome back</Text>
                <Text style={s.subtitle}>Sign in to access your contacts, alerts, and safety tools.</Text>

                <Input
                  label="Phone number"
                  value={phone}
                  onChangeText={(v) => {
                    setPhone(v);
                    setError("");
                  }}
                  placeholder="9876543210"
                  keyboardType="phone-pad"
                  autoCapitalize="none"
                  icon={<Ionicons name="call-outline" size={18} color={colors.textSubtle} />}
                  returnKeyType="next"
                />
                <Input
                  label="Password"
                  value={password}
                  onChangeText={(v) => {
                    setPassword(v);
                    setError("");
                  }}
                  placeholder="Your password"
                  secureTextEntry
                  autoCapitalize="none"
                  icon={<Ionicons name="lock-closed-outline" size={18} color={colors.textSubtle} />}
                  onSubmitEditing={submit}
                  returnKeyType="go"
                />

                {error ? <Text style={s.error}>{error}</Text> : null}

                <Button label="Sign in" onPress={submit} loading={busy} size="lg" />
                <View style={s.divider}><View style={s.divLine} /><Text style={s.divText}>or</Text><View style={s.divLine} /></View>
                <Button label="Sign in with OTP" variant="secondary" onPress={() => navigation.navigate("OtpSignIn")} icon={<Ionicons name="phone-portrait-outline" size={17} color={colors.text} />} />
                <Button label="Continue with Google" variant="secondary" style={s.googleBtn} onPress={() => toast.show("Google Sign-In requires client configuration. Email/password and OTP are available now.", "info")} icon={<Ionicons name="logo-google" size={17} color={colors.text} />} />
                <Text style={s.forgot} onPress={() => navigation.navigate("ForgotPassword")} accessibilityRole="link">
                  Forgot password?
                </Text>

                <View style={s.serverSection}>
                  <View style={s.serverRow}>
                    <View style={s.serverInfo}>
                      <Text style={s.serverLabel}>Backend server</Text>
                      <Text style={s.serverValue} numberOfLines={1}>{serverUrl}</Text>
                    </View>
                    <Text
                      style={s.serverAction}
                      onPress={() => {
                        setServerDraft(serverUrl);
                        setEditingServer((editing) => !editing);
                      }}
                      accessibilityRole="button"
                    >
                      {editingServer ? "Cancel" : "Change"}
                    </Text>
                  </View>
                  {editingServer ? (
                    <>
                      <Input
                        label="Server URL"
                        value={serverDraft}
                        onChangeText={setServerDraft}
                        placeholder="http://10.0.0.5:8000"
                        autoCapitalize="none"
                        keyboardType="url"
                      />
                      <View style={s.serverButtons}>
                        <Button label="Save server" onPress={saveServer} size="sm" />
                        <Button
                          label="Reset default"
                          onPress={restoreDefaultServer}
                          size="sm"
                          variant="secondary"
                        />
                      </View>
                    </>
                  ) : null}
                </View>

                <View style={s.row}>
                  <Text style={s.rowText}>New to Suraksha?</Text>
                  <Text style={s.link} onPress={() => navigation.navigate("SignUp")} accessibilityRole="link">
                    Create an account
                  </Text>
                </View>
              </View>

              <Text style={s.footnote}>Your location is only shared during an active alert.</Text>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  bg: { flex: 1 },
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", padding: spacing.lg },
  content: { width: "100%", alignSelf: "center" },
  hero: { alignItems: "center", marginBottom: spacing.xl },
  logo: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  brand: { color: colors.white, fontSize: 34, fontWeight: typography.weight.black, letterSpacing: -0.6 },
  tagline: {
    color: "rgba(255,255,255,0.86)",
    fontSize: typography.size.base,
    marginTop: spacing.xs,
    textAlign: "center",
    lineHeight: 22,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
    ...shadows.raised,
  },
  title: { fontSize: typography.size.xxl, fontWeight: typography.weight.extraBold, color: colors.text, letterSpacing: -0.4 },
  subtitle: { fontSize: typography.size.base, color: colors.textMuted, marginTop: spacing.xs, marginBottom: spacing.lg, lineHeight: 22 },
  error: { color: colors.danger, fontSize: typography.size.sm, marginBottom: spacing.md, fontWeight: typography.weight.semiBold },
  row: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: spacing.lg, gap: spacing.xs, flexWrap: "wrap" },
  rowText: { color: colors.textMuted, fontSize: typography.size.base },
  link: { color: colors.primary, fontSize: typography.size.base, fontWeight: typography.weight.bold },
  forgot: { color: colors.primary, fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, textAlign: "center", marginTop: spacing.md },
  serverSection: { marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  serverRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  serverInfo: { flex: 1 },
  serverLabel: { color: colors.textMuted, fontSize: typography.size.xs, fontWeight: typography.weight.semiBold },
  serverValue: { color: colors.textSubtle, fontSize: typography.size.xs, marginTop: 2 },
  serverAction: { color: colors.primary, fontSize: typography.size.sm, fontWeight: typography.weight.bold, padding: spacing.xs },
  serverButtons: { flexDirection: "row", gap: spacing.sm },
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginVertical: spacing.md },
  divLine: { flex: 1, height: 1, backgroundColor: colors.border },
  divText: { color: colors.textSubtle, fontSize: typography.size.xs, fontWeight: typography.weight.semiBold, textTransform: "uppercase", letterSpacing: 0.6 },
  googleBtn: { marginTop: spacing.sm },
  footnote: {
    color: "rgba(255,255,255,0.78)",
    fontSize: typography.size.sm,
    textAlign: "center",
    marginTop: spacing.lg,
    lineHeight: 20,
  },
});
