import React, { createContext, forwardRef, useContext, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { colors, fonts, radii, spacing, typography, createThemedStyles } from "../theme";

/**
 * Text field with label, helper text, validation and a password visibility toggle.
 * Forwards its ref to the underlying TextInput so forms can chain focus
 * (returnKeyType="next" -> ref.current.focus()) and pass keyboard / autofill props.
 *
 * AuthShell renders on a dark glass card regardless of light/dark theme mode, so
 * it wraps fields in <InputSurfaceProvider surface="dark"> for legible contrast.
 */
const InputSurfaceContext = createContext("theme");

export function InputSurfaceProvider({ surface = "dark", children }) {
  return <InputSurfaceContext.Provider value={surface}>{children}</InputSurfaceContext.Provider>;
}

const DARK_ON_CARD = {
  fieldBg: "rgba(255, 255, 255, 0.05)",
  fieldFocusBg: "rgba(255, 255, 255, 0.09)",
  border: "rgba(148, 163, 255, 0.24)",
  borderFocus: "#7C6CFF",
  label: "#A2AFCB",
  text: "#F5F7FF",
  placeholder: "#6E7CA3",
  toggle: "#A79DFF",
  error: "#FF8FA3",
  helper: "#8E9BC0",
  disabled: "rgba(255, 255, 255, 0.03)",
};

const Input = forwardRef(function Input(
  {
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
    onFocus,
    onBlur,
    autoFocus = false,
    textContentType,
    autoComplete,
    blurOnSubmit,
    selectTextOnFocus,
    ...rest
  },
  ref
) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(secureTextEntry);
  const onDark = useContext(InputSurfaceContext) === "dark";

  const fieldBg = !editable
    ? onDark ? DARK_ON_CARD.disabled : colors.surfaceSunken
    : focused
      ? onDark ? DARK_ON_CARD.fieldFocusBg : colors.surface
      : onDark ? DARK_ON_CARD.fieldBg : colors.surfaceAlt;
  const borderColor = error
    ? colors.danger
    : focused
      ? onDark ? DARK_ON_CARD.borderFocus : colors.primary
      : onDark ? DARK_ON_CARD.border : colors.border;
  const labelColor = focused
    ? onDark ? "#A79DFF" : colors.primary
    : onDark ? DARK_ON_CARD.label : colors.textMuted;
  const textColor = onDark ? DARK_ON_CARD.text : colors.text;
  const placeholderColor = onDark ? DARK_ON_CARD.placeholder : colors.textSubtle;

  return (
    <View style={[s.wrap, style]}>
      {label ? <Text style={[s.label, { color: labelColor }]}>{label}</Text> : null}
      <View
        style={[
          s.field,
          multiline && s.multiline,
          { backgroundColor: fieldBg, borderColor },
          error && s.errored,
        ]}
      >
        {icon ? <View style={s.icon}>{icon}</View> : null}
        <TextInput
          ref={ref}
          testID={testID}
          style={[s.input, { color: textColor }, multiline && s.inputMultiline, inputStyle]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={placeholderColor}
          secureTextEntry={hidden}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={autoCorrect}
          multiline={multiline}
          numberOfLines={numberOfLines}
          maxLength={maxLength}
          editable={editable}
          autoFocus={autoFocus}
          textContentType={textContentType}
          autoComplete={autoComplete}
          blurOnSubmit={blurOnSubmit}
          selectTextOnFocus={selectTextOnFocus}
          onFocus={(e) => {
            setFocused(true);
            if (onFocus) onFocus(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            if (onBlur) onBlur(e);
          }}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={returnKeyType}
          {...rest}
        />
        {secureTextEntry ? (
          <Pressable onPress={() => setHidden((h) => !h)} hitSlop={10} style={s.toggle} accessibilityRole="button" accessibilityLabel={hidden ? "Show password" : "Hide password"}>
            <Text style={[s.toggleText, { color: onDark ? DARK_ON_CARD.toggle : colors.primary }]}>
              {hidden ? "Show" : "Hide"}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text style={[s.error, { color: onDark ? DARK_ON_CARD.error : colors.danger }]}>{error}</Text>
      ) : helper ? (
        <Text style={[s.helper, { color: onDark ? DARK_ON_CARD.helper : colors.textSubtle }]}>{helper}</Text>
      ) : null}
    </View>
  );
});

export default Input;

const s = createThemedStyles(() => ({
  wrap: { marginBottom: spacing.base },
  label: {
    fontSize: typography.size.xs,
    fontWeight: typography.weight.bold,
    marginBottom: spacing.sm,
    textTransform: "uppercase",
    letterSpacing: 1.1,
    fontFamily: fonts.bodyBold,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.base,
    minHeight: 56,
  },
  multiline: { alignItems: "flex-start", paddingVertical: spacing.sm, minHeight: 116 },
  errored: { borderWidth: 1.5 },
  icon: { marginRight: spacing.sm + 2 },
  input: {
    flex: 1,
    fontSize: typography.size.base,
    paddingVertical: spacing.sm,
    fontFamily: fonts.bodyMedium,
  },
  inputMultiline: { textAlignVertical: "top", minHeight: 82 },
  toggle: { paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
  toggleText: { fontSize: typography.size.sm, fontWeight: typography.weight.bold, fontFamily: fonts.bodyBold },
  error: { fontSize: typography.size.sm, marginTop: spacing.xs, fontFamily: fonts.bodyMedium },
  helper: { fontSize: typography.size.xs, marginTop: spacing.xs + 1, lineHeight: 16, fontFamily: fonts.body },
}));
