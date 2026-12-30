import React, { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AuthShell from "../../components/AuthShell";
import { authApi } from "../../api/endpoints";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { sendCodeByPhoneSms, showSmsResultToast } from "../../utils/phoneCodeSms";
import { fonts, radii, spacing, typography, createThemedStyles } from "../../theme";

export default function OtpSignInScreen({ navigation }) {
  const { persistSession } = useAuth();
  const toast = useToast();
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [sent, setSent] = useState(false);
  const [otpInfo, setOtpInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [smsOpening, setSmsOpening] = useState(false);
  const [smsNote, setSmsNote] = useState("");
  const [error, setError] = useState("");
  const codeRef = useRef(null);

  const delivered = Boolean(otpInfo?.sms_sent || otpInfo?.email_sent);
  // Older backend builds returned only {ok, message} and never sent SMS or a
  // dev code, which left users stuck with no way to sign in.
  const legacyServer = Boolean(
    otpInfo &&
    otpInfo.ok &&
    otpInfo.sms_sent === undefined &&
    otpInfo.email_sent === undefined &&
    !otpInfo.dev_code
  );
  const deliveryParts = [];
  if (otpInfo?.sms_sent) {
    deliveryParts.push(otpInfo?.sms_provider ? `SMS via ${otpInfo.sms_provider}` : "SMS");
  }
  if (otpInfo?.email_sent) deliveryParts.push("email");

  const requestCode = async () => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10) return setError("Enter a valid 10-digit mobile number.");
    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return setError("Enter a valid email address, or leave it blank.");
    }
    setBusy(true);
    setError("");
    try {
      const res = await authApi.requestOtp(phone.trim(), cleanEmail || undefined);
      setSent(true);
      setOtpInfo(res || null);
      const legacy = Boolean(
        res && res.ok && res.sms_sent === undefined && res.email_sent === undefined && !res.dev_code
      );
      if (res?.sms_sent || res?.email_sent) {
        toast.show(res.message || "OTP sent.", "success");
      } else if (res?.dev_code) {
        toast.show("SMS/email not configured — code shown on screen.", "warning", 4000);
      } else if (legacy) {
        toast.show("This backend server is outdated — no OTP was sent.", "warning", 4200);
      } else {
        toast.show(res?.message || "Code could not be delivered.", "warning", 4200);
      }
      setTimeout(() => codeRef.current?.focus(), 250);
    } catch (e) {
      setError(e.message || "Could not send OTP.");
    } finally {
      setBusy(false);
    }
  };

  const receiveBySms = async () => {
    setSmsOpening(true);
    const res = await sendCodeByPhoneSms(phone, otpInfo?.dev_code, "otp");
    setSmsOpening(false);
    if (res.ok) setSmsNote("SMS sent from your phone — check your Messages inbox for the code.");
    else setSmsNote(res.reason || "");
    showSmsResultToast(toast, res);
  };

  const verify = async () => {
    if (!code.trim()) return setError("Enter the verification code.");
    setBusy(true);
    setError("");
    try {
      const data = await authApi.verifyOtp({ phone: phone.trim(), code: code.trim(), name: name.trim() || undefined });
      await persistSession(data.token, data.user);
      toast.show(`Welcome, ${data.user?.name || "there"}`, "success");
    } catch (e) {
      setError(e.message || "Could not verify code.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      navigation={navigation}
      backLabel="Sign in"
      compactHero
      heroTitle="Passwordless, instantly."
      heroSubtitle="We send a 6-digit one-time code to verify it's really you."
    >
      <View style={s.iconWrap}>
        <Ionicons name="phone-portrait-outline" size={22} color="#5EEAD4" />
      </View>
      <Text style={s.title}>Sign in with OTP</Text>
      <Text style={s.subtitle}>Enter your mobile number to receive a one-time code by SMS. Email delivery is used as a backup when available.</Text>
      <Input
        label="Phone number"
        value={phone}
        onChangeText={(v) => { setPhone(v); setError(""); }}
        placeholder="9876543210"
        keyboardType="phone-pad"
        autoCapitalize="none"
        autoComplete="tel"
        textContentType="telephoneNumber"
        returnKeyType="done"
        onSubmitEditing={sent ? undefined : requestCode}
        icon={<Ionicons name="call-outline" size={18} color="#8E9BC0" />}
      />
      <Input
        label="Email for code delivery (optional)"
        value={email}
        onChangeText={(v) => { setEmail(v); setError(""); }}
        placeholder="you@example.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="done"
        onSubmitEditing={sent ? undefined : requestCode}
        icon={<Ionicons name="mail-outline" size={18} color="#8E9BC0" />}
      />
      {sent ? (
        <>
          {delivered ? (
            <View style={[s.banner, s.bannerOk]}>
              <Ionicons name="checkmark-circle" size={18} color="#5EEAD4" />
              <Text style={s.bannerOkText}>
                {`Code sent by ${deliveryParts.join(" and ")}. Enter the 6-digit code below.`}
              </Text>
            </View>
          ) : null}

          {otpInfo?.dev_code ? (
            <Pressable onPress={() => setCode(String(otpInfo.dev_code))} style={[s.banner, s.bannerWarn]} accessibilityRole="button">
              <Text style={s.warnTitle}>Code not delivered automatically</Text>
              <Text style={s.warnBody}>
                No SMS/email delivery channel is configured or delivery failed on the server. For local testing, tap the code below to fill it in:
              </Text>
              <Text style={s.devCode}>{otpInfo.dev_code}</Text>
              <Text style={s.warnHint}>To send this code as a real SMS to your phone now, tap below (uses your own Messages app — no API key needed). For automatic server SMS, add Twilio / Fast2SMS / MSG91 keys to the backend .env.</Text>
            </Pressable>
          ) : null}

          {otpInfo?.dev_code && !delivered ? (
            <View>
              <Button
                label="Send code to my phone (SMS)"
                onPress={receiveBySms}
                loading={smsOpening}
                variant="secondary"
                size="md"
                icon={<Ionicons name="chatbubble-ellipses-outline" size={16} color="#A79DFF" />}
              />
              {smsNote ? <Text style={s.warnHint}>{smsNote}</Text> : null}
            </View>
          ) : null}

          {!delivered && !otpInfo?.dev_code ? (
            <View style={[s.banner, s.bannerWarn]}>
              <Text style={s.warnTitle}>{legacyServer ? "This backend server is outdated" : "Code not delivered"}</Text>
              <Text style={s.warnBody}>
                {legacyServer
                  ? "The server at this address did not send a code and is running an older Suraksha backend. Open Backend server on the Sign in screen and point the app at your local server (for example http://<your PC IP>:8000), or redeploy the updated backend."
                  : (otpInfo?.delivery || "The server could not deliver the code by SMS or email. Ask the admin to configure an SMS gateway (Twilio / Fast2SMS / MSG91) or SMTP email on the server.")}
              </Text>
              {legacyServer ? (
                <Text style={s.bannerLink} onPress={() => navigation.navigate("SignIn")}>
                  Open Sign in to change backend server
                </Text>
              ) : null}
            </View>
          ) : null}

          <Input label="Your name (for new accounts)" value={name} onChangeText={setName} placeholder="Optional if you already have an account" icon={<Ionicons name="person-outline" size={18} color="#8E9BC0" />} />
          <Input
            ref={codeRef}
            label="Verification code"
            value={code}
            onChangeText={(v) => { setCode(v); setError(""); }}
            placeholder="6-digit code"
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            maxLength={6}
            returnKeyType="done"
            onSubmitEditing={verify}
            icon={<Ionicons name="key-outline" size={18} color="#8E9BC0" />}
          />
          <Button label="Verify & sign in" onPress={verify} loading={busy} size="lg" />
          <Text style={s.link} onPress={busy ? undefined : requestCode}>{busy ? "Please wait..." : "Resend code"}</Text>
        </>
      ) : (
        <Button label="Send OTP" onPress={requestCode} loading={busy} size="lg" />
      )}
      {error ? <Text style={s.error}>{error}</Text> : null}
      <Text style={s.link} onPress={() => navigation.navigate("SignIn")}>
        Sign in with password or change backend server
      </Text>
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
  banner: { borderRadius: radii.md, padding: spacing.md, marginBottom: spacing.base, borderWidth: 1 },
  bannerOk: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: "rgba(45,226,166,0.1)", borderColor: "rgba(45,226,166,0.3)" },
  bannerOkText: { flex: 1, color: "#99F6E4", fontSize: typography.size.sm, fontFamily: fonts.bodySemiBold, lineHeight: 19 },
  bannerWarn: { backgroundColor: "rgba(255,181,71,0.1)", borderColor: "rgba(255,181,71,0.35)" },
  warnTitle: { color: "#FFD08A", fontSize: typography.size.sm, fontFamily: fonts.bodyBold, marginBottom: 4 },
  warnBody: { color: "rgba(237,242,255,0.85)", fontSize: typography.size.xs + 0.5, lineHeight: 18, fontFamily: fonts.body },
  devCode: { color: "#FFFFFF", fontSize: 30, letterSpacing: 8, textAlign: "center", marginVertical: spacing.sm, fontFamily: fonts.displayBold },
  warnHint: { color: "#B8C4EC", fontSize: 11, lineHeight: 16, textAlign: "center", fontFamily: fonts.body },
  bannerLink: { color: "#A79DFF", fontSize: typography.size.sm, fontFamily: fonts.bodyBold, marginTop: spacing.sm },
  error: { color: "#FFB3C1", fontSize: typography.size.sm, marginTop: spacing.sm, fontFamily: fonts.bodySemiBold, textAlign: "center" },
  link: { color: "#A79DFF", textAlign: "center", marginTop: spacing.md, fontFamily: fonts.bodyBold },
}));
