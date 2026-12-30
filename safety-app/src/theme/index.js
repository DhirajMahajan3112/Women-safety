/**
 * Suraksha Nova design system (2026).
 *
 * One source of truth for colour, type, spacing, radii and elevation.
 * - Dark "midnight aurora" is the default signature theme.
 * - A luminous "daybreak glass" light palette is available from Settings.
 * - `createThemedStyles` lets existing `StyleSheet.create` sheets respond to
 *   live theme changes without rewriting every screen.
 */
import { StyleSheet } from "react-native";

const lightColors = {
  // Brand
  primary: "#5B4BFF",
  primaryDark: "#3F33D6",
  primarySoft: "#ECE9FF",
  primaryBorder: "#CFC8FF",
  accent: "#0891B2",
  accentSoft: "#DFF7FD",
  accentBorder: "#A5E4F0",
  onPrimary: "#FFFFFF",

  // Status
  danger: "#E8385C",
  dangerDark: "#BE123C",
  dangerSoft: "#FFE9EE",
  dangerBorder: "#FFC5D2",

  success: "#0D9F75",
  successDark: "#087A5B",
  successSoft: "#E1F9F1",
  successBorder: "#B4EADB",

  warning: "#D97706",
  warningDark: "#B45309",
  warningSoft: "#FFF4E0",
  warningBorder: "#FAD9A5",

  info: "#0284C7",
  infoSoft: "#E3F5FF",
  infoBorder: "#B8E4FB",

  // Neutrals & glass
  bg: "#EEF2FF",
  bgDeep: "#E3E9FF",
  surface: "#FFFFFF",
  surfaceAlt: "#F6F8FF",
  surfaceSunken: "#E5EBFA",
  glass: "rgba(255, 255, 255, 0.72)",
  glassBorder: "rgba(255, 255, 255, 0.95)",
  glassHighlight: "rgba(255, 255, 255, 0.9)",
  text: "#0B1228",
  textMuted: "#4E5D7A",
  textSubtle: "#7D8AA6",
  border: "#DCE4F4",
  borderStrong: "#C4D0E8",
  overlay: "rgba(11, 18, 40, 0.55)",
  white: "#FFFFFF",
  black: "#000000",
  orbA: "#8B7CFF",
  orbB: "#22D3EE",
  orbC: "#FF6B9A",
  gridLine: "rgba(70, 90, 180, 0.06)",
};

const darkColors = {
  // Brand
  primary: "#7C6CFF",
  primaryDark: "#A79DFF",
  primarySoft: "#1A1B45",
  primaryBorder: "#3C36A8",
  accent: "#22D3EE",
  accentSoft: "#0A2D3A",
  accentBorder: "#155E75",
  onPrimary: "#FFFFFF",

  // Status
  danger: "#FF4D6D",
  dangerDark: "#FF8FA3",
  dangerSoft: "#3A0E20",
  dangerBorder: "#7A1E3C",

  success: "#2DE2A6",
  successDark: "#6FF7CD",
  successSoft: "#07302A",
  successBorder: "#0F5E52",

  warning: "#FFB547",
  warningDark: "#FFD08A",
  warningSoft: "#3A2608",
  warningBorder: "#7A5214",

  info: "#38BDF8",
  infoSoft: "#0B2B44",
  infoBorder: "#155E86",

  // Neutrals & glass
  bg: "#060A17",
  bgDeep: "#0A1024",
  surface: "#101830",
  surfaceAlt: "#15203D",
  surfaceSunken: "#0A1124",
  glass: "rgba(19, 29, 56, 0.82)",
  glassBorder: "rgba(148, 163, 255, 0.16)",
  glassHighlight: "rgba(255, 255, 255, 0.08)",
  text: "#F5F7FF",
  textMuted: "#A2AFCB",
  textSubtle: "#71809F",
  border: "#1D2A4A",
  borderStrong: "#2C3B61",
  overlay: "rgba(2, 6, 20, 0.78)",
  white: "#FFFFFF",
  black: "#000000",
  orbA: "#6D5DFF",
  orbB: "#12B8D8",
  orbC: "#FF4D8D",
  gridLine: "rgba(124, 145, 255, 0.07)",
};

export const palettes = { light: lightColors, dark: darkColors };

// Active palette object (mutated in place so existing `colors.x` reads update).
export const colors = { ...darkColors };
let _mode = "dark";
const _listeners = new Set();

export function getThemeMode() {
  return _mode;
}

export function getColors() {
  return colors;
}

export function subscribeTheme(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

export function setThemeMode(mode) {
  _mode = mode === "light" ? "light" : "dark";
  const src = palettes[_mode];
  Object.keys(src).forEach((k) => {
    colors[k] = src[k];
  });
  syncRiskColors();
  _listeners.forEach((fn) => {
    try { fn(_mode, colors); } catch (e) { /* ignore */ }
  });
}

/**
 * Theme-aware StyleSheet proxy.
 *
 * Usage:
 *   const s = createThemedStyles((colors) => ({ card: { backgroundColor: colors.surface } }));
 *
 * The style sheet is rebuilt whenever the active palette changes, so screens
 * keep using the familiar `s.card` syntax while supporting live light/dark
 * switching.
 */
export function createThemedStyles(factory) {
  let cachedMode = null;
  let cachedSheet = null;
  const sheet = () => {
    if (cachedMode !== _mode || !cachedSheet) {
      cachedSheet = StyleSheet.create(factory(colors));
      cachedMode = _mode;
    }
    return cachedSheet;
  };
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") return undefined;
        return sheet()[prop];
      },
      has(_target, prop) {
        return prop in sheet();
      },
      ownKeys() {
        return Reflect.ownKeys(sheet());
      },
      getOwnPropertyDescriptor(_target, prop) {
        const value = sheet()[prop];
        return value === undefined
          ? undefined
          : { configurable: true, enumerable: true, value, writable: false };
      },
    }
  );
}

export const gradients = {
  primary: ["#7C5CFF", "#5B7CFF", "#22D3EE"],
  primaryCompact: ["#7C5CFF", "#5B7CFF"],
  violet: ["#9B6BFF", "#6D5DFF"],
  danger: ["#FF3D6E", "#FF6B4A"],
  dangerDeep: ["#FF2E63", "#C9184A"],
  success: ["#10B981", "#2DE2A6"],
  warning: ["#FFB547", "#FF8A3D"],
  info: ["#38BDF8", "#6366F1"],
  aurora: ["#070C1C", "#0E1538", "#0A1230"],
  auroraLight: ["#E9EEFF", "#F7F3FF", "#E6F8FF"],
  glass: ["rgba(255,255,255,0.10)", "rgba(255,255,255,0.02)"],
  glassSoft: ["rgba(255,255,255,0.06)", "rgba(255,255,255,0.0)"],
  glowFade: ["rgba(124,108,255,0.28)", "rgba(124,108,255,0)"],
};

export const riskColors = {
  Low: { fg: "", bg: "", border: "" },
  Medium: { fg: "", bg: "", border: "" },
  High: { fg: "", bg: "", border: "" },
};

function syncRiskColors() {
  riskColors.Low = { fg: colors.successDark, bg: colors.successSoft, border: colors.successBorder };
  riskColors.Medium = { fg: colors.warningDark, bg: colors.warningSoft, border: colors.warningBorder };
  riskColors.High = { fg: colors.dangerDark, bg: colors.dangerSoft, border: colors.dangerBorder };
}
syncRiskColors();

/**
 * Bundled type families (loaded once in RootNavigator via expo-font).
 * Use `fonts.*` for display / heading text. Body copy can keep system weights
 * or use `fonts.body*` for the full Manrope look.
 */
export const fonts = {
  display: "Sora_800ExtraBold",
  displayBold: "Sora_700Bold",
  heading: "Sora_600SemiBold",
  body: "Manrope_400Regular",
  bodyMedium: "Manrope_500Medium",
  bodySemiBold: "Manrope_600SemiBold",
  bodyBold: "Manrope_700Bold",
  bodyExtraBold: "Manrope_800ExtraBold",
};

export const typography = {
  fonts,
  size: {
    xs: 11,
    sm: 13,
    base: 15,
    md: 16,
    lg: 18,
    xl: 22,
    xxl: 28,
    display: 34,
    hero: 48,
  },
  weight: {
    regular: "400",
    medium: "500",
    semiBold: "600",
    bold: "700",
    extraBold: "800",
    black: "900",
  },
};

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 44,
};

export const radii = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 26,
  xxl: 34,
  pill: 999,
};

export const shadows = {
  none: {},
  card: {
    shadowColor: "#030714",
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  raised: {
    shadowColor: "#030714",
    shadowOpacity: 0.42,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 14 },
    elevation: 8,
  },
  primary: {
    shadowColor: "#6D5DFF",
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 7,
  },
  sos: {
    shadowColor: "#FF2E63",
    shadowOpacity: 0.6,
    shadowRadius: 26,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
};

/** Reusable elevation style for a given level. */
export const elevation = (level = "card") => shadows[level] || shadows.card;

export const theme = {
  colors,
  gradients,
  fonts,
  riskColors,
  typography,
  spacing,
  radii,
  shadows,
  elevation,
};

export default theme;
