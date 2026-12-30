import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AuthShell from "../../components/AuthShell";
import { authApi } from "../../api/endpoints";
import { useToast } from "../../context/ToastContext";
import { isValidPassword, describePassword } from "../../utils/validation";
import { fonts, spacing, typography, createThemedStyles } from "../../theme";

export default function ResetPasswordScreen({ navigation, route }) {
  const toast = useToast();
  const paramToken = route?.params?.token || route?.params?.code || "";
  const paramIdent = route?.params?.phoneOrEmail || "";
  const [token, setToken] = useState(paramToken);
  const [identifier, setIdentifier] = useState(paramIdent);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const passwordRef = useRef(null);
  const confirmRef = useRef(null);

  useEffect(() => {
    if (paramToken) setToken(String(paramToken));
  }, [paramToken]);

  useEffect(() => {
    if (paramIdent) setIdentifier(String(paramIdent));
  }, [paramIdent]);

  const submit = async () => {
    if (!token.trim()) return setError("Enter the 6-digit code or paste the reset link from your SMS/email.");
    if (!isValidPassword(password)) return setError(`Password needs ${describePassword(password).toLowerCase()}.`);
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    setError("");
    try {
      const ident = identifier.trim();
      await authApi.resetPassword({
        token: token.trim(),
        new_password: password,
        ...(ident ? (ident.includes("@") ? { email: ident } : { phone: ident }) : {}),
      });
      toast.show("Password updated. Sign in with your new password.", "success", 3600);
      navigation.navigate("SignIn");
    } catch (e) {
      setError(e.message || "Could not reset password. Check the code and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      navigation={navigation}
      backLabel="Back"
      compactHero
      heroTitle="Secure your account."
      heroSubtitle="Use the 6-digit code from SMS/email or paste the reset link."
    >
      <View style={s.iconWrap}>
        <Ionicons name="shield-checkmark-outline" size={22} color="#5EEAD4" />
      </View>
      <Text style={s.title}>Set a new password</Text>
      <Text style={s.subtitle}>Codes expire 15 minutes after they are requested.</Text>
      <Input
        label="Reset code or link"
        value={token}
        onChangeText={(v) => { setToken(v); setError(""); }}
        placeholder="6-digit code or paste reset link"
        keyboardType="default"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={512}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => passwordRef.current?.focus()}
        icon={<Ionicons name="key-outline" size={18} color="#8E9BC0" />}
      />
      <Input
        label="Account phone or email (optional)"
        value={identifier}
        onChangeText={(v) => { setIdentifier(v); setError(""); }}
        placeholder="Helps pick the right account if shared"
        keyboardType={identifier.includes("@") ? "email-address" : "default"}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => passwordRef.current?.focus()}
        icon={<Ionicons name="person-outline" size={18} color="#8E9BC0" />}
      />
      <Input
        ref={passwordRef}
        label="New password"
        value={password}
        onChangeText={(v) => { setPassword(v); setError(""); }}
        placeholder="At least 8 characters"
        secureTextEntry
        autoCapitalize="none"
        textContentType="newPassword"
        autoComplete="new-password"
        helper={describePassword(password)}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => confirmRef.current?.focus()}
        icon={<Ionicons name="lock-closed-outline" size={18} color="#8E9BC0" />}
      />
      <Input
        ref={confirmRef}
        label="Confirm password"
        value={confirm}
        onChangeText={(v) => { setConfirm(v); setError(""); }}
        placeholder="Repeat password"
        secureTextEntry
        autoCapitalize="none"
        textContentType="newPassword"
        autoComplete="new-password"
        returnKeyType="done"
        onSubmitEditing={submit}
        icon={<Ionicons name="checkmark-circle-outline" size={18} color="#8E9BC0" />}
      />
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Button label="Update password" onPress={submit} loading={busy} size="lg" />
    </AuthShell>
  );
}

const s = createThemedStyles(() => ({
  iconWrap: {
    width: 46, height: 46, borderRadius: 15, backgroundColor: "rgba(94,234,212,0.12)",
    borderWidth: 1, borderColor: "rgba(94,234,212,0.28)", alignItems: "center", justifyContent: "center", marginBottom: spacing.md,
  },
  title: { fontSize: typography.size.xxl, fontFamily: fonts.displayBold, color: "#FFFFFF", letterSpacing: -0.5 },
  subtitle: { fontSize: typography.size.sm + 0.5, color: "rgba(226,232,255,0.68)", marginTop: 6, marginBottom: spacing.lg, lineHeight: 20, fontFamily: fonts.body },
  error: { color: "#FFB3C1", fontSize: typography.size.sm, marginBottom: spacing.md, fontFamily: fonts.bodySemiBold, textAlign: "center" },
}));
