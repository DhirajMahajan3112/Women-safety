import React, { useState } from "react";
import { Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AuthShell from "../../components/AuthShell";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { describePassword, isValidEmail, isValidPhone, isValidPassword } from "../../utils/validation";
import { colors, fonts, radii, spacing, typography, createThemedStyles } from "../../theme";

export default function SignUpScreen({ navigation }) {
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

  return (
    <AuthShell
      navigation={navigation}
      backLabel="Sign in"
      compactHero
      maxWidth={480}
      heroTitle="Build your safety circle."
      heroSubtitle="A few details and your trusted network is ready when you need it."
    >
      <Text style={s.eyebrow}>GET STARTED</Text>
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
        icon={<Ionicons name="person-outline" size={18} color="#8E9BC0" />}
      />
      <Input
        label="Phone number"
        value={form.phone}
        onChangeText={set("phone")}
        placeholder="9876543210"
        keyboardType="phone-pad"
        autoCapitalize="none"
        icon={<Ionicons name="call-outline" size={18} color="#8E9BC0" />}
      />
      <Input
        label="Email (optional)"
        value={form.email}
        onChangeText={set("email")}
        placeholder="you@example.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        icon={<Ionicons name="mail-outline" size={18} color="#8E9BC0" />}
        helper={form.email && !isValidEmail(form.email) ? "That email does not look right" : undefined}
      />
      <Input
        label="Password"
        value={form.password}
        onChangeText={set("password")}
        placeholder="At least 8 characters"
        secureTextEntry
        autoCapitalize="none"
        icon={<Ionicons name="lock-closed-outline" size={18} color="#8E9BC0" />}
        helper={describePassword(form.password)}
      />
      <Input
        label="Confirm password"
        value={form.confirm}
        onChangeText={set("confirm")}
        placeholder="Repeat your password"
        secureTextEntry
        autoCapitalize="none"
        icon={<Ionicons name="checkmark-circle-outline" size={18} color="#8E9BC0" />}
      />

      {error ? (
        <View style={s.errorBox}>
          <Ionicons name="alert-circle" size={16} color="#FF8FA3" />
          <Text style={s.error}>{error}</Text>
        </View>
      ) : null}

      <Button
        label="Create account"
        onPress={submit}
        loading={busy}
        size="lg"
        icon={<Ionicons name="sparkles-outline" size={18} color={colors.white} />}
      />
      <Text style={s.terms}>
        By continuing you agree to receive emergency alerts from your contacts.
      </Text>

      <View style={s.row}>
        <Text style={s.rowText}>Already have an account?</Text>
        <Text style={s.link} onPress={() => navigation.navigate("SignIn")} accessibilityRole="link">
          Sign in
        </Text>
      </View>
    </AuthShell>
  );
}

const s = createThemedStyles(() => ({
  eyebrow: { color: "#5EEAD4", fontSize: 10, letterSpacing: 1.8, fontFamily: fonts.bodyBold, marginBottom: 6 },
  title: { fontSize: typography.size.xxl, fontFamily: fonts.displayBold, color: "#FFFFFF", letterSpacing: -0.6 },
  subtitle: {
    fontSize: typography.size.sm + 0.5, color: "rgba(226,232,255,0.68)",
    marginTop: 6, marginBottom: spacing.lg, lineHeight: 20, fontFamily: fonts.body,
  },
  errorBox: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: "rgba(255,77,109,0.12)", borderWidth: 1, borderColor: "rgba(255,77,109,0.3)",
    borderRadius: radii.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.md,
  },
  error: { flex: 1, color: "#FFB3C1", fontSize: typography.size.sm, fontFamily: fonts.bodySemiBold },
  terms: {
    marginTop: spacing.md, fontSize: typography.size.xs, color: "rgba(226,232,255,0.5)",
    textAlign: "center", lineHeight: 18, fontFamily: fonts.body,
  },
  row: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: spacing.lg, gap: spacing.xs, flexWrap: "wrap" },
  rowText: { color: "rgba(226,232,255,0.66)", fontSize: typography.size.sm, fontFamily: fonts.body },
  link: { color: "#5EEAD4", fontSize: typography.size.sm, fontFamily: fonts.bodyBold },
}));
