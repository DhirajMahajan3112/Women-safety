import React, { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AuthShell from "../../components/AuthShell";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { authApi } from "../../api/endpoints";
import { getBaseUrl, resetBaseUrl, saveBaseUrl } from "../../config/server";
import {
  clearGoogleConfig,
  consumeWebHashToken,
  extractGoogleResult,
  getGoogleClientId,
  getGoogleRedirectUri,
  getGoogleSetupInfo,
  loadGoogleConfig,
  openGoogleSignIn,
  saveGoogleClientId,
  saveGoogleRedirectUri,
} from "../../utils/googleAuth";
import { colors, fonts, radii, spacing, typography, createThemedStyles } from "../../theme";

export default function SignInScreen({ navigation }) {
  const { signIn, persistSession } = useAuth();
  const toast = useToast();
  const [serverUrl, setServerUrl] = useState(getBaseUrl());
  const [serverDraft, setServerDraft] = useState(getBaseUrl());
  const [editingServer, setEditingServer] = useState(false);
  const [mode, setMode] = useState("phone"); // phone | email
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleSetupOpen, setGoogleSetupOpen] = useState(false);
  const [googleSetupInfo, setGoogleSetupInfo] = useState(null);
  const [googleClientDraft, setGoogleClientDraft] = useState(getGoogleClientId());
  const [googleRedirectDraft, setGoogleRedirectDraft] = useState(getGoogleRedirectUri());
  const [savingGoogleSetup, setSavingGoogleSetup] = useState(false);
  const [error, setError] = useState("");

  const identifierRef = useRef(null);
  const passwordRef = useRef(null);
  const handledGoogleTokensRef = useRef(new Set());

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

  const submit = useCallback(async () => {
    if (!identifier.trim() || !password) {
      setError("Enter your phone number or email, and your password.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const user = await signIn(identifier.trim(), password);
      toast.show(`Welcome back, ${user?.name || "there"}`, "success");
    } catch (e) {
      setError(e.message || "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }, [identifier, password, signIn, toast]);

  const completeGoogleToken = useCallback(
    async (idToken) => {
      if (!idToken || handledGoogleTokensRef.current.has(idToken)) return;
      // Guard against the same token arriving via both consumeWebHashToken and
      // Linking.getInitialURL (would otherwise create duplicate sign-in calls).
      handledGoogleTokensRef.current.add(idToken);
      setError("");
      setGoogleBusy(true);
      try {
        const data = await authApi.googleSignIn({ id_token: idToken });
        await persistSession(data.token, data.user);
        toast.show(`Signed in as ${data.user?.name || "Google user"}`, "success");
      } catch (e) {
        handledGoogleTokensRef.current.delete(idToken);
        const msg = e.message || "Google sign-in could not be verified by the server.";
        setError(
          /client id|audience/i.test(msg)
            ? `${msg} Open "Google sign-in setup" to check the Client ID.`
            : msg
        );
      } finally {
        setGoogleBusy(false);
      }
    },
    [persistSession, toast]
  );

  // Pick up the web #id_token return and native deep links (exp://.../--/oauthredirect or suraksha://oauthredirect).
  useEffect(() => {
    void loadGoogleConfig().then((cfg) => {
      setGoogleClientDraft(cfg.clientId);
      setGoogleRedirectDraft(cfg.redirectUri);
    });

    const handleUrl = (rawUrl) => {
      const found = extractGoogleResult(rawUrl);
      if (!found) return false;
      if (found.idToken) {
        void completeGoogleToken(found.idToken);
      } else if (found.error) {
        setError(`Google sign-in was cancelled (${found.error}).`);
        setGoogleBusy(false);
      }
      return true;
    };

    const fromWeb = consumeWebHashToken();
    if (fromWeb?.idToken) {
      void completeGoogleToken(fromWeb.idToken);
    } else if (fromWeb?.error) {
      setError(`Google sign-in was cancelled (${fromWeb.error}).`);
      setGoogleBusy(false);
    }

    Linking.getInitialURL()
      .then((u) => {
        if (u) handleUrl(u);
      })
      .catch(() => {});

    const sub = Linking.addEventListener("url", (ev) => {
      handleUrl(ev?.url);
    });
    return () => sub.remove();
  }, [completeGoogleToken]);

  const handleGoogle = async () => {
    setError("");
    setGoogleBusy(true);
    try {
      const res = await openGoogleSignIn();
      if (res?.ok && res.idToken) {
        await completeGoogleToken(res.idToken);
        return;
      }
      if (res?.pendingRedirect) {
        // Web page is navigating to Google now.
        return;
      }
      if (res?.reason !== "cancelled") {
        const msg = res?.message || "Google sign-in did not complete.";
        setError(msg);
        toast.show(msg, "info", 5200);
      }
      setGoogleBusy(false);
    } catch (e) {
      setGoogleBusy(false);
      setError(e.message || "Could not start Google sign-in.");
    }
  };

  const toggleGoogleSetup = async () => {
    if (googleSetupOpen) {
      setGoogleSetupOpen(false);
      return;
    }
    const info = await getGoogleSetupInfo();
    setGoogleSetupInfo(info);
    setGoogleClientDraft(info.clientId);
    setGoogleRedirectDraft(info.redirectUri);
    setGoogleSetupOpen(true);
  };

  const saveGoogleSetup = async () => {
    setSavingGoogleSetup(true);
    try {
      await saveGoogleClientId(googleClientDraft);
      const autoUri = getGoogleRedirectUri();
      await saveGoogleRedirectUri(googleRedirectDraft.trim() === autoUri ? "" : googleRedirectDraft.trim());
      const info = await getGoogleSetupInfo();
      setGoogleSetupInfo(info);
      setGoogleClientDraft(info.clientId);
      setGoogleRedirectDraft(info.redirectUri);
      setError("");
      toast.show("Google sign-in settings saved", "success");
    } catch (e) {
      setError(e.message || "Could not save Google sign-in settings.");
    } finally {
      setSavingGoogleSetup(false);
    }
  };

  const resetGoogleSetup = async () => {
    await clearGoogleConfig();
    const info = await getGoogleSetupInfo();
    setGoogleSetupInfo(info);
    setGoogleClientDraft(info.clientId);
    setGoogleRedirectDraft(info.redirectUri);
    setError("");
    toast.show("Cleared saved Google settings", "info");
  };

  const onIdentifierChange = (v) => {
    setIdentifier(v);
    setError("");
    if (v.includes("@") && mode !== "email") setMode("email");
  };

  const switchMode = (next) => {
    setMode(next);
    setError("");
    if (next === "phone" && identifier.includes("@")) setIdentifier("");
  };

  return (
    <AuthShell
      navigation={null}
      heroTitle="Your safety, supercharged."
      heroSubtitle="One tap connects your trusted circle, live location and nearby help — beautifully."
    >
      <View style={s.cardHead}>
        <Text style={s.eyebrow}>WELCOME BACK</Text>
        <Text style={s.title}>Sign in to Suraksha</Text>
        <Text style={s.subtitle}>Use your phone number, email or Google account.</Text>
      </View>

      <View style={s.modeRow}>
        {[
          { value: "phone", label: "Phone number", icon: "call-outline" },
          { value: "email", label: "Email address", icon: "mail-outline" },
        ].map((opt) => {
          const active = mode === opt.value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => switchMode(opt.value)}
              style={[s.modeChip, active && s.modeChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Ionicons name={opt.icon} size={14} color={active ? "#FFFFFF" : "#B8C4EC"} />
              <Text style={[s.modeText, active && s.modeTextActive]}>{opt.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Input
        ref={identifierRef}
        label={mode === "phone" ? "Phone number" : "Email address"}
        value={identifier}
        onChangeText={onIdentifierChange}
        placeholder={mode === "phone" ? "9876543210 (10-digit mobile)" : "you@example.com"}
        keyboardType={mode === "phone" ? "phone-pad" : "email-address"}
        autoCapitalize="none"
        autoComplete={mode === "phone" ? "tel" : "email"}
        textContentType={mode === "phone" ? "telephoneNumber" : "emailAddress"}
        icon={
          <Ionicons
            name={mode === "phone" ? "call-outline" : "mail-outline"}
            size={18}
            color="#8E9BC0"
          />
        }
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <Input
        ref={passwordRef}
        label="Password"
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError("");
        }}
        placeholder="Your password"
        secureTextEntry
        autoCapitalize="none"
        textContentType="password"
        autoComplete="current-password"
        icon={<Ionicons name="lock-closed-outline" size={18} color="#8E9BC0" />}
        onSubmitEditing={submit}
        returnKeyType="go"
      />

      {error ? (
        <View style={s.errorBox}>
          <Ionicons name="alert-circle" size={16} color="#FF8FA3" />
          <Text style={s.error}>{error}</Text>
        </View>
      ) : null}

      <Pressable onPress={() => navigation.navigate("ForgotPassword")} style={s.forgotWrap} accessibilityRole="link">
        <Text style={s.forgot}>Forgot password?</Text>
      </Pressable>

      <Button
        label="Sign in securely"
        onPress={submit}
        loading={busy}
        size="lg"
        icon={<Ionicons name="arrow-forward-circle" size={19} color={colors.white} />}
      />

      <View style={s.divider}>
        <View style={s.divLine} />
        <Text style={s.divText}>OR CONTINUE WITH</Text>
        <View style={s.divLine} />
      </View>

      <View style={s.altRow}>
        <Button
          label="OTP"
          variant="secondary"
          fullWidth={false}
          style={s.altBtn}
          onPress={() => navigation.navigate("OtpSignIn")}
          icon={<Ionicons name="phone-portrait-outline" size={17} color="#E8EDFF" />}
          textStyle={{ color: "#E8EDFF" }}
        />
        <Button
          label={googleBusy ? "Opening..." : "Google"}
          variant="secondary"
          fullWidth={false}
          style={s.altBtn}
          loading={googleBusy}
          onPress={handleGoogle}
          icon={<Ionicons name="logo-google" size={17} color="#E8EDFF" />}
          textStyle={{ color: "#E8EDFF" }}
        />
      </View>

      <Pressable onPress={toggleGoogleSetup} style={s.googleSetupToggle} accessibilityRole="button">
        <Ionicons name="settings-outline" size={13} color="#A79DFF" />
        <Text style={s.googleSetupLink}>Google sign-in setup</Text>
      </Pressable>

      {googleSetupOpen ? (
        <View style={s.googleSetupPanel}>
          <Text style={s.googleSetupTitle}>Google OAuth (Web client)</Text>
          <Text style={s.googleSetupHint}>
            Paste the Web OAuth Client ID from Google Cloud Console. Then add the callback URL below to
            {'"Authorized redirect URIs"'} and set GOOGLE_CLIENT_ID to the same value on your backend.
          </Text>
          <Input
            label="Google Web Client ID"
            value={googleClientDraft}
            onChangeText={setGoogleClientDraft}
            placeholder="1234567890-abcdef.apps.googleusercontent.com"
            autoCapitalize="none"
            autoCorrect={false}
            icon={<Ionicons name="key-outline" size={17} color="#8E9BC0" />}
          />
          <Input
            label="Authorized redirect URI"
            value={googleRedirectDraft}
            onChangeText={setGoogleRedirectDraft}
            placeholder="https://your-backend.onrender.com/auth/google/callback"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            icon={<Ionicons name="link-outline" size={17} color="#8E9BC0" />}
          />
          {googleSetupInfo?.server?.callback_url ? (
            <Text style={s.googleSetupHint} numberOfLines={2}>
              Backend callback: {googleSetupInfo.server.callback_url}
              {googleSetupInfo.server.client_id_configured === false
                ? "  (GOOGLE_CLIENT_ID is not set on the backend yet)"
                : ""}
            </Text>
          ) : null}
          <View style={s.serverButtons}>
            <Button
              label="Save Google setup"
              onPress={saveGoogleSetup}
              loading={savingGoogleSetup}
              size="sm"
              fullWidth={false}
              style={s.flex}
            />
            <Button
              label="Clear"
              onPress={resetGoogleSetup}
              size="sm"
              variant="secondary"
              fullWidth={false}
              style={s.flex}
              textStyle={{ color: "#E8EDFF" }}
            />
          </View>
        </View>
      ) : null}

      {__DEV__ && Platform.OS !== "web" ? (
        <Text style={s.googleHint} numberOfLines={2}>
          Google callback: {getGoogleRedirectUri()}
        </Text>
      ) : null}

      <View style={s.serverSection}>
        <View style={s.serverRow}>
          <View style={s.serverIcon}>
            <Ionicons name="server-outline" size={15} color="#8E9BC0" />
          </View>
          <View style={s.serverInfo}>
            <Text style={s.serverLabel}>Backend server</Text>
            <Text style={s.serverValue} numberOfLines={1}>{serverUrl}</Text>
          </View>
          <Pressable
            onPress={() => {
              setServerDraft(serverUrl);
              setEditingServer((editing) => !editing);
            }}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Text style={s.serverAction}>{editingServer ? "Cancel" : "Change"}</Text>
          </Pressable>
        </View>
        <Text style={s.serverHint}>
          Accounts exist per server. Use the same server URL on phone and website (tap Reset default for the shared cloud server) if your password only works on one.
        </Text>
        {editingServer ? (
          <View style={s.serverEdit}>
            <Input
              label="Server URL"
              value={serverDraft}
              onChangeText={setServerDraft}
              placeholder="http://10.0.0.5:8000"
              autoCapitalize="none"
              keyboardType="url"
              icon={<Ionicons name="link-outline" size={17} color="#8E9BC0" />}
            />
            <View style={s.serverButtons}>
              <Button label="Save server" onPress={saveServer} size="sm" fullWidth={false} style={s.flex} />
              <Button
                label="Reset default"
                onPress={restoreDefaultServer}
                size="sm"
                variant="secondary"
                fullWidth={false}
                style={s.flex}
                textStyle={{ color: "#E8EDFF" }}
              />
            </View>
          </View>
        ) : null}
      </View>

      <View style={s.row}>
        <Text style={s.rowText}>New to Suraksha?</Text>
        <Pressable onPress={() => navigation.navigate("SignUp")} hitSlop={8} accessibilityRole="link">
          <Text style={s.link}>Create an account</Text>
        </Pressable>
      </View>
    </AuthShell>
  );
}

const s = createThemedStyles(() => ({
  cardHead: { marginBottom: spacing.lg },
  eyebrow: { color: "#5EEAD4", fontSize: 10, letterSpacing: 1.8, fontFamily: fonts.bodyBold, marginBottom: 6 },
  title: { fontSize: typography.size.xxl, fontFamily: fonts.displayBold, color: "#FFFFFF", letterSpacing: -0.6 },
  subtitle: { fontSize: typography.size.sm + 0.5, color: "rgba(226,232,255,0.68)", marginTop: 6, lineHeight: 20, fontFamily: fonts.body },
  modeRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.base },
  modeChip: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    paddingVertical: 9, borderRadius: radii.pill,
    backgroundColor: "rgba(255,255,255,0.06)", borderWidth: 1, borderColor: "rgba(255,255,255,0.12)",
  },
  modeChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  modeText: { color: "#B8C4EC", fontSize: typography.size.xs, fontFamily: fonts.bodyBold },
  modeTextActive: { color: "#FFFFFF" },
  errorBox: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: "rgba(255,77,109,0.12)", borderWidth: 1, borderColor: "rgba(255,77,109,0.3)",
    borderRadius: radii.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.sm,
  },
  error: { flex: 1, color: "#FFB3C1", fontSize: typography.size.sm, fontFamily: fonts.bodySemiBold },
  forgotWrap: { alignSelf: "flex-end", marginTop: -4, marginBottom: spacing.base },
  forgot: { color: "#A79DFF", fontSize: typography.size.sm, fontFamily: fonts.bodyBold },
  divider: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginVertical: spacing.base },
  divLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: "rgba(255,255,255,0.14)" },
  divText: { color: "rgba(226,232,255,0.45)", fontSize: 9, fontFamily: fonts.bodyBold, letterSpacing: 1.2 },
  altRow: { flexDirection: "row", gap: spacing.sm },
  altBtn: { flex: 1 },
  googleHint: { color: "rgba(226,232,255,0.42)", fontSize: 10, marginTop: spacing.sm, fontFamily: fonts.body, textAlign: "center" },
  googleSetupToggle: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5,
    marginTop: spacing.sm, paddingVertical: 4,
  },
  googleSetupLink: { color: "#A79DFF", fontSize: typography.size.xs, fontFamily: fonts.bodyBold },
  googleSetupPanel: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    gap: spacing.sm,
  },
  googleSetupTitle: { color: "#FFFFFF", fontSize: typography.size.sm, fontFamily: fonts.bodyBold },
  googleSetupHint: { color: "rgba(226,232,255,0.62)", fontSize: 10.5, lineHeight: 15, fontFamily: fonts.body },

  serverSection: {
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.12)",
  },
  serverRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  serverIcon: {
    width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.07)", borderWidth: 1, borderColor: "rgba(255,255,255,0.1)",
  },
  serverInfo: { flex: 1 },
  serverLabel: { color: "rgba(226,232,255,0.6)", fontSize: 10, letterSpacing: 0.8, textTransform: "uppercase", fontFamily: fonts.bodyBold },
  serverValue: { color: "rgba(226,232,255,0.9)", fontSize: 11, marginTop: 2, fontFamily: fonts.body },
  serverAction: { color: "#A79DFF", fontSize: typography.size.sm, fontFamily: fonts.bodyBold, padding: spacing.xs },
  serverHint: { color: "rgba(226,232,255,0.55)", fontSize: 10.5, lineHeight: 15, marginTop: spacing.sm, fontFamily: fonts.body },
  serverEdit: { marginTop: spacing.md },
  serverButtons: { flexDirection: "row", gap: spacing.sm },

  flex: { flex: 1 },
  row: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: spacing.lg, gap: spacing.xs, flexWrap: "wrap" },
  rowText: { color: "rgba(226,232,255,0.66)", fontSize: typography.size.sm, fontFamily: fonts.body },
  link: { color: "#5EEAD4", fontSize: typography.size.sm, fontFamily: fonts.bodyBold },
}));
