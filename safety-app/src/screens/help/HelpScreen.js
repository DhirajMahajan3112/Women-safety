import React, { useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import AppHeader from "../../components/AppHeader";
import { SectionHeader } from "../../components/List";
import { nearbyApi } from "../../api/endpoints";
import { colors, radii, spacing, typography, createThemedStyles } from "../../theme";

const FALLBACK_NUMBERS = {
  all_in_one: "112",
  police: "100",
  ambulance: "108",
  women_helpline: "1091",
  fire: "101",
};

const TIPS = [
  { icon: "walk-outline", title: "Share your route", text: "Turn on live sharing for your journey so someone knows where you are." },
  { icon: "battery-charging-outline", title: "Keep your phone charged", text: "A charged phone is your first line of defence. Carry a power bank." },
  { icon: "people-outline", title: "Trust your instincts", text: "If something feels wrong, change direction and go to a busy, well-lit place." },
  { icon: "alert-circle-outline", title: "Speak up early", text: "Make noise and ask for specific help. Call 112 if you are in immediate danger." },
  { icon: "car-outline", title: "Plan your exit", text: "Note exits, stay aware in transport, and share trip details with a trusted contact." },
  { icon: "location-outline", title: "Know nearby help", text: "Use Nearby Help to find police stations, hospitals, pharmacies and safe public places." },
];

const RIGHTS = [
  "You have the right to seek help and report harassment, abuse, or threats.",
  "You can contact emergency services (112) and local women's helplines for support.",
  "You may request a safe space, medical help, and legal assistance where available.",
  "If you feel unsafe, prioritize getting to a public, well-lit location and contacting someone you trust.",
];

const FIRST_AID = [
  "If injured, move to safety first (if possible) and call emergency services.",
  "For bleeding: apply firm pressure with a clean cloth; do not remove embedded objects.",
  "If someone is unresponsive and not breathing normally, call 112 and follow dispatcher guidance.",
  "For burns: cool with clean running water (not ice) and seek medical help for severe burns.",
];

export default function HelpScreen({ navigation }) {
  const [numbers, setNumbers] = useState(FALLBACK_NUMBERS);

  useEffect(() => {
    nearbyApi
      .helplines()
      .then((d) => setNumbers({ ...FALLBACK_NUMBERS, ...(d.numbers || d) }))
      .catch(() => setNumbers(FALLBACK_NUMBERS));
  }, []);

  const call = (num) => Linking.openURL(`tel:${num}`).catch(() => {});

  return (
    <Screen>
      <AppHeader title="Help" subtitle="Helplines and what to do in an emergency" onBack={() => navigation.goBack()} />

      <SectionHeader title="Emergency numbers" />
      <View style={s.numbers}>
        {Object.entries(numbers).map(([key, num]) => (
          <Pressable key={key} style={s.numberCard} onPress={() => call(num)}>
            <Text style={s.number}>{num}</Text>
            <Text style={s.numberLabel}>{key.replace(/_/g, " ")}</Text>
            <View style={s.callPill}>
              <Ionicons name="call" size={12} color={colors.white} />
              <Text style={s.callText}>Call</Text>
            </View>
          </Pressable>
        ))}
      </View>

      <SectionHeader title="Safety tips" />
      {TIPS.map((tip) => (
        <Card key={tip.title} style={s.tip}>
          <View style={s.tipIcon}>
            <Ionicons name={tip.icon} size={19} color={colors.primary} />
          </View>
          <View style={s.flex}>
            <Text style={s.tipTitle}>{tip.title}</Text>
            <Text style={s.tipText}>{tip.text}</Text>
          </View>
        </Card>
      ))}

      <SectionHeader title="Women's rights & support" />
      <Card style={s.resourceCard}>
        {RIGHTS.map((item, i) => (
          <View key={i} style={s.bulletRow}>
            <Text style={s.bullet}>•</Text>
            <Text style={s.bulletText}>{item}</Text>
          </View>
        ))}
      </Card>

      <SectionHeader title="First aid guidance" />
      <Card style={s.resourceCard}>
        {FIRST_AID.map((item, i) => (
          <View key={i} style={s.bulletRow}>
            <Text style={s.bullet}>•</Text>
            <Text style={s.bulletText}>{item}</Text>
          </View>
        ))}
      </Card>

      <Card variant="flat" style={s.note}>
        <Ionicons name="information-circle-outline" size={18} color={colors.textMuted} />
        <Text style={s.noteText}>
          Suraksha is a safety aid, not an emergency service. Always call 112 or the relevant helpline
          when you are in immediate danger. This information is available offline.
        </Text>
      </Card>
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
  numbers: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  numberCard: {
    flexGrow: 1,
    flexBasis: "45%",
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.lg,
    padding: spacing.base,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  number: { color: colors.dangerDark, fontSize: typography.size.xl, fontWeight: typography.weight.black },
  numberLabel: {
    color: colors.dangerDark,
    fontSize: typography.size.sm,
    textTransform: "capitalize",
    marginTop: 2,
    marginBottom: spacing.md,
  },
  callPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  callText: { color: colors.white, fontSize: typography.size.xs, fontWeight: typography.weight.bold },

  tip: { flexDirection: "row", gap: spacing.md, marginBottom: spacing.md, alignItems: "flex-start" },
  tipIcon: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  tipTitle: { fontSize: typography.size.base, fontWeight: typography.weight.bold, color: colors.text },
  tipText: { fontSize: typography.size.base, color: colors.textMuted, marginTop: 2, lineHeight: 20 },

  resourceCard: { marginBottom: spacing.base },
  bulletRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.sm },
  bullet: { color: colors.primary, fontWeight: typography.weight.bold },
  bulletText: { flex: 1, color: colors.textMuted, fontSize: typography.size.base, lineHeight: 20 },

  note: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  noteText: { flex: 1, fontSize: typography.size.sm, color: colors.textMuted, lineHeight: 18 },
}));
