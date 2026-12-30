import React, { useCallback, useEffect, useState } from "react";
import { Alert, Linking, Pressable, Switch, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import Button from "../../components/Button";
import Input from "../../components/Input";
import AppHeader from "../../components/AppHeader";

import { EmptyState } from "../../components/EmptyState";
import { Divider } from "../../components/List";
import { contactsApi } from "../../api/endpoints";
import { useToast } from "../../context/ToastContext";
import { isValidPhone } from "../../utils/validation";
import { initials } from "../../utils/format";
import { colors, spacing, typography, createThemedStyles } from "../../theme";

const MAX_CONTACTS = 5;

export default function ContactsScreen({ navigation }) {
  const toast = useToast();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: "", phone: "", relation: "", is_priority: false, is_guardian: false });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    try {
      setError("");
      const data = await contactsApi.list();
      setList(data || []);
    } catch (e) {
      setError(e.message || "Could not load your contacts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const unsub = navigation.addListener("focus", load);
    return unsub;
  }, [load, navigation]);

  const startAdd = () => {
    setEditing("new");
    setForm({ name: "", phone: "", relation: "", is_priority: false, is_guardian: false });
    setFormError("");
  };

  const startEdit = (contact) => {
    setEditing(contact.id);
    setForm({
      name: contact.name, phone: contact.phone, relation: contact.relation || "",
      is_priority: !!contact.is_priority, is_guardian: !!contact.is_guardian,
    });
    setFormError("");
  };

  const reset = () => {
    setEditing(null);
    setForm({ name: "", phone: "", relation: "", is_priority: false, is_guardian: false });
    setFormError("");
  };

  const save = async () => {
    if (!form.name.trim()) return setFormError("Enter a name.");
    if (!isValidPhone(form.phone)) return setFormError("Enter a valid phone number.");
    setSaving(true);
    try {
      if (editing === "new") {
        if (list.length >= MAX_CONTACTS) {
          setFormError(`You can save up to ${MAX_CONTACTS} contacts.`);
          setSaving(false);
          return;
        }
        await contactsApi.add({
          name: form.name.trim(),
          phone: form.phone.trim(),
          relation: form.relation.trim(),
          is_priority: form.is_priority,
          is_guardian: form.is_guardian,
        });
        toast.show(`${form.name.trim()} added to your contacts`, "success");
      } else {
        await contactsApi.update(editing, {
          name: form.name.trim(),
          phone: form.phone.trim(),
          relation: form.relation.trim(),
          is_priority: form.is_priority,
          is_guardian: form.is_guardian,
        });
        toast.show("Contact updated", "success");
      }
      reset();
      load();
    } catch (e) {
      setFormError(e.message || "Could not save the contact.");
    } finally {
      setSaving(false);
    }
  };

  const remove = (contact) =>
    Alert.alert("Remove contact", `Remove ${contact.name} from your emergency contacts?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          try {
            await contactsApi.remove(contact.id);
            toast.show("Contact removed", "info");
            load();
          } catch (e) {
            toast.show(e.message || "Could not remove the contact", "error");
          }
        },
      },
    ]);

  const call = (contact) => Linking.openURL(`tel:${contact.phone}`).catch(() => {});

  const importFromDevice = async () => {
    if (list.length >= MAX_CONTACTS) {
      toast.show(`You already have ${MAX_CONTACTS} contacts.`, "warning");
      return;
    }
    let Contacts;
    try {
      Contacts = require("expo-contacts");
    } catch (e) {
      toast.show("Install expo-contacts and rebuild the app to import phone contacts.", "info");
      return;
    }
    try {
      const perm = await Contacts.requestPermissionsAsync();
      if (!perm.granted) {
        toast.show("Contacts permission is needed to import.", "warning");
        return;
      }
      const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers] });
      const picked = (data || [])
        .map((c) => ({
          name: c.name || "Contact",
          phone: (c.phoneNumbers && c.phoneNumbers[0] && c.phoneNumbers[0].number) || "",
          relation: "Imported",
        }))
        .filter((c) => c.phone)
        .slice(0, MAX_CONTACTS - list.length);
      if (!picked.length) {
        toast.show("No contacts with phone numbers found.", "warning");
        return;
      }
      const res = await contactsApi.import(picked);
      toast.show(`Imported ${res?.count ?? picked.length} contact(s).`, "success");
      load();
    } catch (e) {
      toast.show(e.message || "Could not import contacts.", "error");
    }
  };

  return (
    <Screen>
      <AppHeader
        compact
        title="Emergency contacts"
        subtitle={`${list.length} of ${MAX_CONTACTS} added`}
        onBack={() => navigation.goBack()}
        right={
          list.length < MAX_CONTACTS ? (
            <Pressable style={s.addBtn} onPress={startAdd}>
              <Ionicons name="add" size={20} color={colors.white} />
            </Pressable>
          ) : null
        }
      />

      {editing ? (
        <Card style={s.form}>
          <Text style={s.formTitle}>{editing === "new" ? "Add a contact" : "Edit contact"}</Text>
          <Input
            label="Name"
            value={form.name}
            onChangeText={(v) => {
              setForm((f) => ({ ...f, name: v }));
              setFormError("");
            }}
            placeholder="Mom, Priya, Neighbour…"
            autoCapitalize="words"
          />
          <Input
            label="Phone number"
            value={form.phone}
            onChangeText={(v) => {
              setForm((f) => ({ ...f, phone: v }));
              setFormError("");
            }}
            placeholder="9876543210"
            keyboardType="phone-pad"
            autoCapitalize="none"
          />
          <Input
            label="Relationship (optional)"
            value={form.relation}
            onChangeText={(v) => setForm((f) => ({ ...f, relation: v }))}
            placeholder="Mother, Friend, Colleague"
          />
          <View style={s.toggleRow}>
            <View style={s.flex}><Text style={s.toggleLabel}>Priority contact</Text><Text style={s.toggleSub}>Notify first / highlight</Text></View>
            <Switch value={form.is_priority} onValueChange={(v) => setForm((f) => ({ ...f, is_priority: v }))} />
          </View>
          <View style={s.toggleRow}>
            <View style={s.flex}><Text style={s.toggleLabel}>Trusted guardian</Text><Text style={s.toggleSub}>Family/friend who receives alerts</Text></View>
            <Switch value={form.is_guardian} onValueChange={(v) => setForm((f) => ({ ...f, is_guardian: v }))} />
          </View>
          {formError ? <Text style={s.formError}>{formError}</Text> : null}
          <View style={s.formActions}>
            <Button
              label="Cancel"
              variant="secondary"
              size="sm"
              fullWidth={false}
              style={s.flex}
              onPress={reset}
            />
            <Button
              label="Save"
              size="sm"
              fullWidth={false}
              style={s.flex}
              loading={saving}
              onPress={save}
            />
          </View>
        </Card>
      ) : null}

      {error ? (
        <Card variant="danger">
          <Text style={s.errorTitle}>Could not load contacts</Text>
          <Text style={s.errorBody}>{error}</Text>
          <View style={s.formActions}>
            <Button label="Retry" variant="secondary" size="sm" fullWidth={false} onPress={load} />
          </View>
        </Card>
      ) : null}

      {!loading && !list.length && !error ? (
        <EmptyState
          icon={<Ionicons name="people-outline" size={40} color={colors.primary} />}
          title="No emergency contacts yet"
          message="Add up to 5 people. They will be called and messaged the moment you press SOS."
          actionLabel="Add your first contact"
          onAction={startAdd}
        />
      ) : null}

      {list.map((c, index) => (
        <Card key={c.id} style={s.contact} padded={false}>
          {index > 0 ? <Divider /> : null}
          <View style={s.contactRow}>
            <View style={s.avatar}>
              <Text style={s.avatarText}>{initials(c.name)}</Text>
            </View>
            <View style={s.contactText}>
              <Text style={s.name}>{c.name}{c.is_priority ? " ★" : ""}</Text>
              <Text style={s.meta}>
                {c.phone}
                {c.relation ? `  ·  ${c.relation}` : ""}
                {c.is_guardian ? "  ·  Guardian" : ""}
              </Text>
            </View>
            <View style={s.contactActions}>
              <Pressable onPress={() => call(c)} style={s.iconBtn}>
                <Ionicons name="call-outline" size={18} color={colors.success} />
              </Pressable>
              <Pressable onPress={() => startEdit(c)} style={s.iconBtn}>
                <Ionicons name="create-outline" size={18} color={colors.primary} />
              </Pressable>
              <Pressable onPress={() => remove(c)} style={s.iconBtn}>
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
              </Pressable>
            </View>
          </View>
        </Card>
      ))}

      {list.length < MAX_CONTACTS && !editing ? (
        <>
          <Button
            label="Add emergency contact"
            variant="soft"
            icon={<Ionicons name="person-add-outline" size={18} color={colors.primaryDark} />}
            onPress={startAdd}
            style={s.addMore}
          />
          <Button
            label="Import from phone contacts"
            variant="secondary"
            icon={<Ionicons name="download-outline" size={18} color={colors.text} />}
            onPress={importFromDevice}
            style={s.addMore}
          />
        </>
      ) : null}

      {list.length >= MAX_CONTACTS ? (
        <Text style={s.limitNote}>
          You have reached the limit of {MAX_CONTACTS} emergency contacts. Remove one to add another.
        </Text>
      ) : null}
    </Screen>
  );
}

const s = createThemedStyles((colors) => ({
  flex: { flex: 1 },
  addBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  form: { marginBottom: spacing.base, borderColor: colors.primaryBorder },
  formTitle: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.text, marginBottom: spacing.base },
  formActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs },
  formError: { color: colors.danger, fontSize: typography.size.sm, marginBottom: spacing.sm, fontWeight: typography.weight.semiBold },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  toggleLabel: { fontSize: typography.size.base, fontWeight: typography.weight.semiBold, color: colors.text },
  toggleSub: { fontSize: typography.size.xs, color: colors.textSubtle },

  contact: { marginBottom: spacing.md, paddingVertical: spacing.xs },
  contactRow: { flexDirection: "row", alignItems: "center", padding: spacing.base, gap: spacing.md },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.primaryDark, fontWeight: typography.weight.bold },
  contactText: { flex: 1 },
  name: { fontSize: typography.size.base, fontWeight: typography.weight.semiBold, color: colors.text },
  meta: { fontSize: typography.size.sm, color: colors.textMuted, marginTop: 2 },
  contactActions: { flexDirection: "row", gap: spacing.sm },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  addMore: { marginTop: spacing.xs },
  limitNote: { marginTop: spacing.md, color: colors.textSubtle, fontSize: typography.size.sm, textAlign: "center" },
  errorTitle: { color: colors.dangerDark, fontWeight: typography.weight.bold, fontSize: typography.size.md },
  errorBody: { color: colors.dangerDark, marginTop: spacing.xs, fontSize: typography.size.base },
}));
