import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import Button from "../../components/Button";
import Input from "../../components/Input";
import { authApi } from "../../api/endpoints";
import { useToast } from "../../context/ToastContext";
import { colors, radii, shadows, spacing, typography } from "../../theme";

export default function ForgotPasswordScreen({ navigation }) {
  const toast = useToast();
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!phone.trim() && !email.trim()) {
      setError("Enter your registered phone number or email.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await authApi.forgotPassword({
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      });
      toast.show(res?.message || "If an account exists, reset instructions were sent.", "success");
      navigation.navigate("ResetPassword");
    } catch (e) {
      setError(e.message || "Could not start password reset.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LinearGradient colors={["#4F46E5", "#312E81"]} style={s.bg}>
      <SafeAreaView style={s.safe}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.flex}>
          <Text style={s.back} onPress={() => navigation.goBack()}>‹ Back to sign in</Text>
          <View style={s.card}>
            <View style={s.iconWrap}><Ionicons name="key-outline" size={22} color={colors.primary} /></View>
            <Text style={s.title}>Forgot password?</Text>
            <Text style={s.subtitle}>We&apos;ll send a secure reset link by email or SMS (if configured on the server).</Text>
            <Input label="Phone number" value={phone} onChangeText={setPhone} placeholder="9876543210" keyboardType="phone-pad" autoCapitalize="none" />
            <Input label="Email (optional)" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
            {error ? <Text style={s.error}>{error}</Text> : null}
            <Button label="Send reset instructions" onPress={submit} loading={busy} />
            <Text style={s.link} onPress={() => navigation.navigate("ResetPassword")}>I already have a reset token</Text>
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
  subtitle: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 4, marginBottom: spacing.lg, lineHeight: 19 },
  error: { color: colors.danger, fontSize: typography.size.sm, marginBottom: spacing.md, fontWeight: typography.weight.semiBold },
  link: { color: colors.primary, textAlign: "center", marginTop: spacing.md, fontWeight: typography.weight.bold },
});
