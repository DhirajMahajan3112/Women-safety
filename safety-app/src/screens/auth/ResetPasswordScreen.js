import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import Button from "../../components/Button";
import Input from "../../components/Input";
import { authApi } from "../../api/endpoints";
import { useToast } from "../../context/ToastContext";
import { isValidPassword, describePassword } from "../../utils/validation";
import { colors, radii, shadows, spacing, typography } from "../../theme";

export default function ResetPasswordScreen({ navigation, route }) {
  const toast = useToast();
  const [token, setToken] = useState(route?.params?.token || "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!token.trim()) return setError("Paste the reset token from your email or SMS.");
    if (!isValidPassword(password)) return setError(`Password needs ${describePassword(password).toLowerCase()}.`);
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    setError("");
    try {
      await authApi.resetPassword(token.trim(), password);
      toast.show("Password updated. Please sign in.", "success");
      navigation.navigate("SignIn");
    } catch (e) {
      setError(e.message || "Could not reset password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LinearGradient colors={["#4F46E5", "#312E81"]} style={s.bg}>
      <SafeAreaView style={s.safe}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.flex}>
          <Text style={s.back} onPress={() => navigation.goBack()}>‹ Back</Text>
          <View style={s.card}>
            <View style={s.iconWrap}><Ionicons name="shield-checkmark-outline" size={22} color={colors.primary} /></View>
            <Text style={s.title}>Set a new password</Text>
            <Text style={s.subtitle}>Enter the reset token and choose a strong password.</Text>
            <Input label="Reset token" value={token} onChangeText={setToken} placeholder="Paste token" autoCapitalize="none" />
            <Input label="New password" value={password} onChangeText={setPassword} placeholder="At least 8 characters" secureTextEntry helper={describePassword(password)} />
            <Input label="Confirm password" value={confirm} onChangeText={setConfirm} placeholder="Repeat password" secureTextEntry />
            {error ? <Text style={s.error}>{error}</Text> : null}
            <Button label="Update password" onPress={submit} loading={busy} />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  bg: { flex: 1 }, safe: { flex: 1 }, flex: { flex: 1, padding: spacing.lg, justifyContent: "center" },
  back: { color: colors.white, fontWeight: typography.weight.semiBold, marginBottom: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.lg, ...shadows.raised },
  iconWrap: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: spacing.md },
  title: { fontSize: typography.size.xl, fontWeight: typography.weight.extraBold, color: colors.text },
  subtitle: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 4, marginBottom: spacing.lg },
  error: { color: colors.danger, fontSize: typography.size.sm, marginBottom: spacing.md, fontWeight: typography.weight.semiBold },
});
