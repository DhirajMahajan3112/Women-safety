import React, { useState } from "react";
import { Text } from "react-native";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AppHeader from "../../components/AppHeader";
import { SectionHeader } from "../../components/List";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { authApi } from "../../api/endpoints";
import { isValidEmail } from "../../utils/validation";
import { spacing, typography, createThemedStyles } from "../../theme";

export default function EditProfileScreen({ navigation }) {
  const { user, updateProfile } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [bloodGroup, setBloodGroup] = useState(user?.blood_group || "");
  const [medicalInfo, setMedicalInfo] = useState(user?.medical_info || "");
  const [emergencyNotes, setEmergencyNotes] = useState(user?.emergency_notes || "");
  const [address, setAddress] = useState(user?.address || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    if (!name.trim()) {
      setError("Your name cannot be empty.");
      return;
    }
    if (!isValidEmail(email)) {
      setError("That email address does not look right.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await updateProfile({
        name: name.trim(),
        email: email.trim() || null,
        blood_group: bloodGroup.trim() || null,
        medical_info: medicalInfo.trim() || null,
        emergency_notes: emergencyNotes.trim() || null,
        address: address.trim() || null,
      });
      toast.show("Profile updated", "success");
      navigation.goBack();
    } catch (e) {
      setError(e.message || "Could not update the profile.");
    } finally {
      setBusy(false);
    }
  };

  const resendVerification = async () => {
    try {
      await authApi.resendVerification();
      toast.show("Verification email sent (if email is configured).", "success");
    } catch (e) {
      toast.show(e.message || "Could not send verification.", "warning");
    }
  };

  return (
    <Screen>
      <AppHeader title="Edit profile" onBack={() => navigation.goBack()} />

      <Card>
        <Input label="Full name" value={name} onChangeText={(v) => { setName(v); setError(""); }} placeholder="Your name" autoCapitalize="words" />
        <Input label="Email" value={email} onChangeText={(v) => { setEmail(v); setError(""); }} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} helper={user?.email && !user?.email_verified ? "Email not verified." : "Used for account recovery and alerts."} />
        <Text style={s.phone}>Phone: {user?.phone}</Text>
        {user?.email && !user?.email_verified ? (
          <Button label="Resend verification email" variant="soft" size="sm" onPress={resendVerification} style={s.verify} />
        ) : null}
      </Card>

      <SectionHeader title="Medical & emergency info" />
      <Card>
        <Input label="Address" value={address} onChangeText={setAddress} placeholder="Home/work address (optional)" multiline numberOfLines={2} />
        <Input label="Blood group" value={bloodGroup} onChangeText={setBloodGroup} placeholder="e.g. O+, A-, B+" autoCapitalize="characters" />
        <Input label="Medical information" value={medicalInfo} onChangeText={setMedicalInfo} placeholder="Allergies, conditions, medications" multiline numberOfLines={3} />
        <Input label="Emergency notes" value={emergencyNotes} onChangeText={setEmergencyNotes} placeholder="Anything responders should know" multiline numberOfLines={2} />
        <Text style={s.hint}>This information is stored in your profile to help in emergencies. Keep it accurate.</Text>
        {error ? <Text style={s.error}>{error}</Text> : null}
        <Button label="Save changes" onPress={save} loading={busy} style={s.save} />
      </Card>
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  phone: { color: colors.textMuted, fontSize: typography.size.sm, marginBottom: spacing.sm },
  verify: { marginBottom: spacing.sm, alignSelf: "flex-start" },
  hint: { color: colors.textSubtle, fontSize: typography.size.xs, marginBottom: spacing.md, lineHeight: 16 },
  error: { color: colors.danger, fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, marginBottom: spacing.md },
  save: { marginTop: spacing.xs },
}));
