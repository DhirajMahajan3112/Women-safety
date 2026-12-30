import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AuthShell from "../../components/AuthShell";
import { authApi } from "../../api/endpoints";
import { useToast } from "../../context/ToastContext";
import { sendCodeByPhoneSms, showSmsResultToast } from "../../utils/phoneCodeSms";
import { fonts, radii, spacing, typography, createThemedStyles } from "../../theme";

export default function ForgotPasswordScreen({ navigation }) {
  const toast = useToast();
  const [mode, setMode] = useState("phone"); // phone | email
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const [smsOpening, setSmsOpening] = useState(false);
  const [smsNote, setSmsNote] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const onChangeIdent = (v) => {
    setIdentifier(v);
    setError("");
    setResult(null);
    if (v.includes("@") && mode !== "email") setMode("email");
  };

  const submit = async () => {
    const ident = identifier.trim();
    if (!ident) {
      setError(mode === "phone" ? "Enter your registered phone number." : "Enter your registered email address.");
      return;
    }
    if (mode === "phone" && ident.replace(/\D/g, "").length < 10) {
      setError("Enter a valid 10-digit mobile number (or include country code).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload = ident.includes("@") ? { email: ident } : { phone: ident };
      const res = await authApi.forgotPassword(payload);
      setResult(res);
    } catch (e) {
      setError(e.message || "Could not start password reset.");
    } finally {
      setBusy(false);
    }
  };

  const goToReset = (prefillCode) => {
    navigation.navigate("ResetPassword", {
      ...(prefillCode ? { token: prefillCode } : {}),
      phoneOrEmail: identifier.trim(),
    });
  };

  const receiveBySms = async () => {
    setSmsOpening(true);
    const res = await sendCodeByPhoneSms(identifier, result?.dev_code, "reset");
    setSmsOpening(false);
    if (res.ok) setSmsNote("SMS sent from your phone — check your Messages inbox for the reset code.");
    else setSmsNote(res.reason || "");
    showSmsResultToast(toast, res);
  };

  const delivered = !!(result?.sms_sent || result?.email_sent);

  return (
    <AuthShell
      navigation={navigation}
      backLabel="Sign in"
      compactHero
      heroTitle="Recover your access."
      heroSubtitle="Get a 6-digit reset code by SMS or email, or use your reset link."
    >
      <View style={s.iconWrap}>
        <Ionicons name="key-outline" size={22} color="#A79DFF" />
      </View>
      <Text style={s.title}>Forgot password?</Text>
      <Text style={s.subtitle}>
        Enter the phone number or email linked to your account. Reset codes expire in 15 minutes.
      </Text>

      <View style={s.modeRow}>
        {[
          { value: "phone", label: "Phone / SMS", icon: "call-outline" },
          { value: "email", label: "Email", icon: "mail-outline" },
        ].map((opt) => {
          const active = mode === opt.value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => {
                setMode(opt.value);
                setError("");
                setResult(null);
              }}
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
        label={mode === "phone" ? "Phone number" : "Email address"}
        value={identifier}
        onChangeText={onChangeIdent}
        placeholder={mode === "phone" ? "9876543210 (10-digit mobile)" : "you@example.com"}
        keyboardType={mode === "phone" ? "phone-pad" : "email-address"}
        autoCapitalize="none"
        autoComplete={mode === "phone" ? "tel" : "email"}
        textContentType={mode === "phone" ? "telephoneNumber" : "emailAddress"}
        returnKeyType="send"
        onSubmitEditing={submit}
        icon={<Ionicons name={mode === "phone" ? "call-outline" : "mail-outline"} size={18} color="#8E9BC0" />}
      />

      {error ? <Text style={s.error}>{error}</Text> : null}

      {result ? (
        <View style={[s.resultCard, delivered ? s.resultOk : s.resultWarn]}>
          <View style={s.resultHead}>
            <Ionicons
              name={delivered ? "checkmark-circle" : "information-circle"}
              size={20}
              color={delivered ? "#5EEAD4" : "#FFB547"}
            />
            <Text style={[s.resultTitle, { color: delivered ? "#5EEAD4" : "#FFD08A" }]}>
              {delivered
                ? result.sms_sent && result.email_sent
                  ? "Code sent by SMS and email"
                  : result.sms_sent
                    ? "Code sent by SMS"
                    : "Code sent to your email"
                : "Code not delivered by SMS/email"}
            </Text>
          </View>
          <Text style={s.resultBody}>
            {delivered
              ? result.delivery || "Check your messages and enter the 6-digit code below."
              : result.sms_configured === false
                ? "This server does not have an SMS gateway (Twilio / Fast2SMS / MSG91) or email SMTP configured yet, so no text message could be sent to your phone."
                : result.delivery || "The SMS/email provider could not deliver the message. Check the number and server configuration."}
          </Text>
          {result.dev_code ? (
            <Pressable onPress={() => goToReset(result.dev_code)} style={s.devCodeBox} accessibilityRole="button">
              <Text style={s.devCodeLabel}>RESET CODE (tap to use)</Text>
              <Text style={s.devCode}>{result.dev_code}</Text>
            </Pressable>
          ) : null}
          {result.dev_code && !delivered && identifier.replace(/\D/g, "").length >= 10 ? (
            <View>
              <Button
                label="Send reset code to my phone (SMS)"
                onPress={receiveBySms}
                loading={smsOpening}
                variant="secondary"
                size="md"
                style={{ marginTop: spacing.sm }}
                icon={<Ionicons name="chatbubble-ellipses-outline" size={16} color="#A79DFF" />}
              />
              {smsNote ? <Text style={s.resultBody}>{smsNote}</Text> : null}
            </View>
          ) : null}
          <Button
            label={delivered || result.dev_code ? "Enter reset code" : "Enter a code / link manually"}
            onPress={() => goToReset(result.dev_code || null)}
            variant={delivered || result.dev_code ? "primary" : "secondary"}
            size="md"
            style={{ marginTop: spacing.md }}
            textStyle={!(delivered || result.dev_code) ? { color: "#E8EDFF" } : undefined}
          />
        </View>
      ) : null}

      {!result || !delivered ? (
        <Button
          label={result ? "Try sending again" : "Send reset code"}
          onPress={submit}
          loading={busy}
          size="lg"
          variant={result ? "secondary" : "primary"}
          textStyle={result ? { color: "#E8EDFF" } : undefined}
        />
      ) : null}

      <Pressable onPress={() => goToReset(null)} hitSlop={8} accessibilityRole="link">
        <Text style={s.link}>I already have a reset code or link</Text>
      </Pressable>
    </AuthShell>
  );
}

const s = createThemedStyles(() => ({
  iconWrap: {
    width: 46, height: 46, borderRadius: 15, backgroundColor: "rgba(124,108,255,0.14)",
    borderWidth: 1, borderColor: "rgba(124,108,255,0.3)", alignItems: "center", justifyContent: "center", marginBottom: spacing.md,
  },
  title: { fontSize: typography.size.xxl, fontFamily: fonts.displayBold, color: "#FFFFFF", letterSpacing: -0.5 },
  subtitle: { fontSize: typography.size.sm + 0.5, color: "rgba(226,232,255,0.68)", marginTop: 6, marginBottom: spacing.lg, lineHeight: 20, fontFamily: fonts.body },
  modeRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.base },
  modeChip: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    paddingVertical: 9, borderRadius: radii.pill,
    backgroundColor: "rgba(255,255,255,0.06)", borderWidth: 1, borderColor: "rgba(255,255,255,0.12)",
  },
  modeChipActive: { backgroundColor: "#5B4BFF", borderColor: "#5B4BFF" },
  modeText: { color: "#B8C4EC", fontSize: typography.size.xs, fontFamily: fonts.bodyBold },
  modeTextActive: { color: "#FFFFFF" },
  error: { color: "#FFB3C1", fontSize: typography.size.sm, marginBottom: spacing.md, fontFamily: fonts.bodySemiBold },
  resultCard: {
    borderRadius: radii.lg, padding: spacing.base, marginBottom: spacing.md,
    borderWidth: 1,
  },
  resultOk: { backgroundColor: "rgba(45,226,166,0.08)", borderColor: "rgba(45,226,166,0.3)" },
  resultWarn: { backgroundColor: "rgba(255,181,71,0.08)", borderColor: "rgba(255,181,71,0.3)" },
  resultHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.xs },
  resultTitle: { fontSize: typography.size.sm + 0.5, fontFamily: fonts.bodyBold, flex: 1 },
  resultBody: { color: "rgba(226,232,255,0.8)", fontSize: typography.size.xs + 0.5, lineHeight: 19, fontFamily: fonts.body },
  devCodeBox: {
    marginTop: spacing.md, borderRadius: radii.md, padding: spacing.md,
    backgroundColor: "rgba(255,181,71,0.14)", borderWidth: 1, borderColor: "rgba(255,181,71,0.4)",
    alignItems: "center",
  },
  devCodeLabel: { color: "#FFD08A", fontSize: 10, letterSpacing: 1.2, fontFamily: fonts.bodyBold },
  devCode: { color: "#FFFFFF", fontSize: 28, letterSpacing: 6, marginTop: 4, fontFamily: fonts.displayBold },
  link: { color: "#A79DFF", textAlign: "center", marginTop: spacing.md, fontFamily: fonts.bodyBold },
}));
