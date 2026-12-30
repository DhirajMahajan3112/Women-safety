import React, { useEffect, useState } from "react";
import { Image, Switch, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AppHeader from "../../components/AppHeader";
import { useAlert } from "../../context/AlertContext";
import { useToast } from "../../context/ToastContext";
import { incidentsApi } from "../../api/endpoints";
import { getCurrentPosition } from "../../utils/location";
import { colors, radii, spacing, typography, createThemedStyles } from "../../theme";

export default function ReportScreen({ navigation }) {
  const { activeAlert } = useAlert();
  const toast = useToast();
  const [description, setDescription] = useState("");
  const [media, setMedia] = useState(null);
  const [coords, setCoords] = useState(null);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const pos = await getCurrentPosition();
      if (pos) setCoords(pos);
    })();
  }, []);

  const pickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      toast.show("Photo access is needed to attach evidence", "warning");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.7,
      allowsEditing: true,
    });
    if (!result.canceled && result.assets && result.assets.length) {
      setMedia(result.assets[0]);
      setError("");
    }
  };

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      toast.show("Camera access is needed to take evidence photos", "warning");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!result.canceled && result.assets && result.assets.length) {
      setMedia(result.assets[0]);
      setError("");
    }
  };

  const submit = async () => {
    if (!description.trim() && !media) {
      setError("Describe what happened or attach a photo.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (media) {
        await incidentsApi.upload({
          file: media,
          alertId: activeAlert?.alert_id,
          description: description.trim(),
          lat: coords?.lat,
          lng: coords?.lng,
          isAnonymous,
        });
      } else {
        await incidentsApi.create({
          description: description.trim(),
          alert_id: activeAlert?.alert_id || null,
          lat: coords?.lat,
          lng: coords?.lng,
          is_anonymous: isAnonymous,
        });
      }
      toast.show("Report saved", "success");
      setDescription("");
      setMedia(null);
      navigation.goBack();
    } catch (e) {
      setError(e.message || "Could not save the report.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <AppHeader
        title="Report an incident"
        subtitle="Record what happened and attach evidence"
        onBack={() => navigation.goBack()}
      />

      <Card style={s.card}>
        <Text style={s.cardTitle}>What happened?</Text>
        <Input
          value={description}
          onChangeText={(v) => {
            setDescription(v);
            setError("");
          }}
          placeholder="Describe the incident, time, place and people involved"
          multiline
          numberOfLines={6}
          maxLength={2000}
        />
        <View style={s.linkNote}>
          <Ionicons name="location-outline" size={14} color={coords ? colors.success : colors.textSubtle} />
          <Text style={[s.linkText, !coords && { color: colors.textSubtle }]}>
            {coords ? `GPS attached: ${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}` : "Capturing GPS location… (optional)"}
          </Text>
        </View>
        {activeAlert ? (
          <View style={[s.linkNote, { marginTop: 6 }]}>
            <Ionicons name="link" size={14} color={colors.primary} />
            <Text style={s.linkText}>This report will be linked to the active alert.</Text>
          </View>
        ) : null}
        <View style={s.anonRow}>
          <View style={s.flex}>
            <Text style={s.anonTitle}>Submit anonymously</Text>
            <Text style={s.anonSub}>Your identity is hidden from public/admin views where supported.</Text>
          </View>
          <Switch value={isAnonymous} onValueChange={setIsAnonymous} />
        </View>
      </Card>

      <Card style={s.card}>
        <Text style={s.cardTitle}>Photo evidence</Text>
        {media ? (
          <View style={s.previewWrap}>
            <Image source={{ uri: media.uri }} style={s.preview} />
            <Button
              label="Remove photo"
              variant="secondary"
              size="sm"
              onPress={() => setMedia(null)}
              style={s.removeBtn}
            />
          </View>
        ) : (
          <View style={s.actions}>
            <Button
              label="Choose from gallery"
              variant="secondary"
              size="sm"
              onPress={pickImage}
              icon={<Ionicons name="images-outline" size={17} color={colors.text} />}
            />
            <View style={s.gap} />
            <Button
              label="Take a photo"
              variant="secondary"
              size="sm"
              onPress={takePhoto}
              icon={<Ionicons name="camera-outline" size={17} color={colors.text} />}
            />
          </View>
        )}
        <Text style={s.note}>
          Evidence is stored privately in a secure bucket and is only visible to you.
        </Text>
      </Card>

      {error ? <Text style={s.error}>{error}</Text> : null}

      <Button label="Save report" onPress={submit} loading={busy} />
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
  gap: { height: spacing.sm },
  card: { marginBottom: spacing.base },
  cardTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text, marginBottom: spacing.md },
  linkNote: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  linkText: { color: colors.primary, fontSize: typography.size.sm, fontWeight: typography.weight.semiBold },
  actions: { gap: spacing.sm },
  previewWrap: { gap: spacing.md },
  preview: { width: "100%", height: 200, borderRadius: radii.md, backgroundColor: colors.surfaceSunken },
  removeBtn: { alignSelf: "flex-start" },
  anonRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  anonTitle: { fontSize: typography.size.base, fontWeight: typography.weight.semiBold, color: colors.text },
  anonSub: { fontSize: typography.size.xs, color: colors.textSubtle, marginTop: 2 },
  note: { marginTop: spacing.md, fontSize: typography.size.xs, color: colors.textSubtle, lineHeight: 16 },
  error: { color: colors.danger, fontSize: typography.size.sm, fontWeight: typography.weight.semiBold, marginBottom: spacing.md },
}));
