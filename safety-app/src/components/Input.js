import React, { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors, radii, spacing, typography } from "../theme";

/**
 * Text field with label, helper text, validation message and password toggle.
 */
export default function Input({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry = false,
  keyboardType = "default",
  autoCapitalize = "sentences",
  autoCorrect = false,
  multiline = false,
  numberOfLines = 4,
  error,
  helper,
  icon = null,
  maxLength,
  editable = true,
  style,
  inputStyle,
  onSubmitEditing,
  returnKeyType,
  testID,
}) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(secureTextEntry);

  return (
    <View style={[s.wrap, style]}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View
        style={[
          s.field,
          multiline && s.multiline,
          focused && s.focused,
          error && s.errored,
          !editable && s.disabled,
        ]}
      >
        {icon ? <View style={s.icon}>{icon}</View> : null}
        <TextInput
          testID={testID}
          style={[s.input, multiline && s.inputMultiline, inputStyle]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textSubtle}
          secureTextEntry={hidden}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={autoCorrect}
          multiline={multiline}
          numberOfLines={numberOfLines}
          maxLength={maxLength}
          editable={editable}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={returnKeyType}
        />
        {secureTextEntry ? (
          <Pressable onPress={() => setHidden((h) => !h)} hitSlop={10} style={s.toggle}>
            <Text style={s.toggleText}>{hidden ? "Show" : "Hide"}</Text>
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text style={s.error}>{error}</Text>
      ) : helper ? (
        <Text style={s.helper}>{helper}</Text>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.base },
  label: {
    fontSize: typography.size.sm,
    fontWeight: typography.weight.semiBold,
    color: colors.textMuted,
    marginBottom: spacing.xs,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    minHeight: 52,
  },
  multiline: { alignItems: "flex-start", paddingVertical: spacing.sm, minHeight: 104 },
  focused: { borderColor: colors.primary, backgroundColor: colors.surface },
  errored: { borderColor: colors.danger },
  disabled: { backgroundColor: colors.surfaceSunken },
  icon: { marginRight: spacing.sm },
  input: {
    flex: 1,
    fontSize: typography.size.base,
    color: colors.text,
    paddingVertical: spacing.sm,
  },
  inputMultiline: { textAlignVertical: "top", minHeight: 72 },
  toggle: { paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
  toggleText: { color: colors.primary, fontSize: typography.size.sm, fontWeight: typography.weight.bold },
  error: { color: colors.danger, fontSize: typography.size.sm, marginTop: spacing.xs },
  helper: { color: colors.textSubtle, fontSize: typography.size.sm, marginTop: spacing.xs },
});
