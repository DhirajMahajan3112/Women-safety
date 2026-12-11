import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import Button from "../../components/Button";
import Input from "../../components/Input";
import { authApi } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { colors, radii, shadows, spacing, typography } from "../../theme";

export default function OtpSignInScreen({ navigation }) {
  const { persistSession } = useAuth();
  const toast = useToast();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const requestCode = async () => {
    if (!phone.trim()) return setError("Enter your phone number.");
    setBusy(true); setError("");
    try {
      const res = await authApi.requestOtp(phone.trim());
      setSent(true);
      toast.show(res?.message || "OTP sent. Check your SMS (or server logs in dev).", "success");
    } catch (e) {
      setError(e.message || "Could not send OTP.");
    } finally { setBusy(false); }
  };

  const verify = async () => {
    if (!code.trim()) return setError("Enter the verification code.");
    setBusy(true); setError("");
    try {
      const data = await authApi.verifyOtp({ phone: phone.trim(), code: code.trim(), name: name.trim() || undefined });
      await persistSession(data.token, data.user);
      toast.show(`Welcome, ${data.user?.name || "there"}`, "success");
    } catch (e) {
      setError(e.message || "Could not verify code.");
    } finally { setBusy(false); }
  };

  return (
    <LinearGradient colors={["#4F46E5", "#312E81"]} style={s.bg}>
      <SafeAreaView style={s.safe}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.flex}>
          <Text style={s.back} onPress={() => navigation.goBack()}>‹ Back</Text>
          <View style={s.card}>
            <View style={s.iconWrap}><Ionicons name="phone-portrait-outline" size={22} color={colors.primary} /></View>
            <Text style={s.title}>Sign in with OTP</Text>
            <Text style={s.subtitle}>Use your phone number to receive a one-time code.</Text>
            <Input label="Phone number" value={phone} onChangeText={setPhone} placeholder="9876543210" keyboardType="phone-pad" autoCapitalize="none" />
            {sent ? (
              <>
                <Input label="Your name (for new accounts)" value={name} onChangeText={setName} placeholder="Optional if you already have an account" />
                <Input label="Verification code" value={code} onChangeText={setCode} placeholder="6-digit code" keyboardType="number-pad" />
                <Button label="Verify & sign in" onPress={verify} loading={busy} />
                <Text style={s.link} onPress={requestCode}>Resend code</Text>
              </>
            ) : (
              <Button label="Send OTP" onPress={requestCode} loading={busy} />
            )}
            {error ? <Text style={s.error}>{error}</Text> : null}
            <Text style={s.note}>In development without SMS/Twilio, the OTP is logged on the server console.</Text>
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
  error: { color: colors.danger, fontSize: typography.size.sm, marginTop: spacing.sm, fontWeight: typography.weight.semiBold },
  link: { color: colors.primary, textAlign: "center", marginTop: spacing.md, fontWeight: typography.weight.bold },
  note: { color: colors.textSubtle, fontSize: typography.size.xs, marginTop: spacing.md, textAlign: "center" },
});
