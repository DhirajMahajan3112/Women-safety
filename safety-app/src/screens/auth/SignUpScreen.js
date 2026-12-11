import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import Button from "../../components/Button";
import Input from "../../components/Input";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { describePassword, isValidEmail, isValidPhone, isValidPassword } from "../../utils/validation";
import { colors, shadows, spacing, typography } from "../../theme";

export default function SignUpScreen({ navigation }) {
  const { width } = useWindowDimensions();
  const { signUp } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ name: "", phone: "", email: "", password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setError("");
  };

  const submit = async () => {
    if (!form.name.trim()) return setError("Enter your full name.");
    if (!isValidPhone(form.phone)) return setError("Enter a valid phone number.");
    if (!isValidPassword(form.password)) {
      return setError(`Password needs ${describePassword(form.password).toLowerCase()}.`);
    }
    if (form.password !== form.confirm) return setError("Both passwords must match.");

    setBusy(true);
    try {
      const user = await signUp({
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        password: form.password,
      });
      toast.show(`Account created. Stay safe, ${user.name}.`, "success");
    } catch (e) {
      setError(e.message || "Could not create the account.");
    } finally {
      setBusy(false);
    }
  };

  const contentMaxWidth = Math.min(480, width - spacing.lg * 2);

  return (
    <LinearGradient colors={["#2F4766", "#3D5A80", "#4F6F94"]} style={s.bg}>
      <SafeAreaView style={s.safe}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.flex}>
          <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={[s.content, { maxWidth: contentMaxWidth }]}>
              <Text style={s.back} onPress={() => navigation.goBack()} accessibilityRole="button">
                ← Back to sign in
              </Text>

              <View style={s.card}>
                <Text style={s.title}>Create your account</Text>
                <Text style={s.subtitle}>
                  Set up your profile so trusted contacts can be reached quickly when it matters.
                </Text>

                <Input
                  label="Full name"
                  value={form.name}
                  onChangeText={set("name")}
                  placeholder="Your name"
                  autoCapitalize="words"
                  icon={<Ionicons name="person-outline" size={18} color={colors.textSubtle} />}
                />
                <Input
                  label="Phone number"
                  value={form.phone}
                  onChangeText={set("phone")}
                  placeholder="9876543210"
                  keyboardType="phone-pad"
                  autoCapitalize="none"
                  icon={<Ionicons name="call-outline" size={18} color={colors.textSubtle} />}
                />
                <Input
                  label="Email (optional)"
                  value={form.email}
                  onChangeText={set("email")}
                  placeholder="you@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  icon={<Ionicons name="mail-outline" size={18} color={colors.textSubtle} />}
                  helper={form.email && !isValidEmail(form.email) ? "That email does not look right" : undefined}
                />
                <Input
                  label="Password"
                  value={form.password}
                  onChangeText={set("password")}
                  placeholder="At least 8 characters"
                  secureTextEntry
                  autoCapitalize="none"
                  icon={<Ionicons name="lock-closed-outline" size={18} color={colors.textSubtle} />}
                  helper={describePassword(form.password)}
                />
                <Input
                  label="Confirm password"
                  value={form.confirm}
                  onChangeText={set("confirm")}
                  placeholder="Repeat your password"
                  secureTextEntry
                  autoCapitalize="none"
                  icon={<Ionicons name="checkmark-circle-outline" size={18} color={colors.textSubtle} />}
                />

                {error ? <Text style={s.error}>{error}</Text> : null}

                <Button label="Create account" onPress={submit} loading={busy} size="lg" />
                <Text style={s.terms}>
                  By continuing you agree to receive emergency alerts from your contacts.
                </Text>
              </View>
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
  back: { color: "rgba(255,255,255,0.92)", fontSize: typography.size.base, fontWeight: typography.weight.semiBold, marginBottom: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
    ...shadows.raised,
  },
  title: { fontSize: typography.size.xxl, fontWeight: typography.weight.extraBold, color: colors.text, letterSpacing: -0.4 },
  subtitle: {
    fontSize: typography.size.base,
    color: colors.textMuted,
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
    lineHeight: 22,
  },
  error: {
    color: colors.danger,
    fontSize: typography.size.sm,
    marginBottom: spacing.md,
    fontWeight: typography.weight.semiBold,
  },
  terms: {
    marginTop: spacing.md,
    fontSize: typography.size.sm,
    color: colors.textSubtle,
    textAlign: "center",
    lineHeight: 20,
  },
});
