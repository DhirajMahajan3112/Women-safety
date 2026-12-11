/**
 * Suraksha design system.
 * One source of truth for colour, type, spacing, radii and elevation.
 * Supports light/dark palettes; `colors` remains the active (mutable) palette
 * for backward compatibility with existing imports.
 */

const lightColors = {
  // Brand
  primary: "#3D5A80",
  primaryDark: "#2F4766",
  primarySoft: "#EAF0F7",
  primaryBorder: "#C9D7E8",

  // Status
  danger: "#D64545",
  dangerDark: "#A83232",
  dangerSoft: "#FCEAEA",
  dangerBorder: "#F2C7C7",

  success: "#2E9C7A",
  successDark: "#23745C",
  successSoft: "#E8F6F1",
  successBorder: "#BFE3D6",

  warning: "#D98E1E",
  warningDark: "#A76A10",
  warningSoft: "#FFF4E3",
  warningBorder: "#F0D7AA",

  info: "#3A7BD5",
  infoSoft: "#EAF3FF",
  infoBorder: "#C6DAF7",

  // Neutrals
  bg: "#F6F7F9",
  surface: "#FFFFFF",
  surfaceAlt: "#FBFBFC",
  surfaceSunken: "#EEF1F5",
  text: "#17212B",
  textMuted: "#5E6B7A",
  textSubtle: "#8A97A6",
  border: "#E3E7EC",
  borderStrong: "#CDD5DF",
  overlay: "rgba(23, 33, 43, 0.5)",
  white: "#FFFFFF",
  black: "#000000",
};

const darkColors = {
  primary: "#818CF8",
  primaryDark: "#6366F1",
  primarySoft: "#1E1B4B",
  primaryBorder: "#3730A3",

  danger: "#F87171",
  dangerDark: "#FCA5A5",
  dangerSoft: "#450A0A",
  dangerBorder: "#7F1D1D",

  success: "#34D399",
  successDark: "#6EE7B7",
  successSoft: "#052E2B",
  successBorder: "#065F46",

  warning: "#FBBF24",
  warningDark: "#FCD34D",
  warningSoft: "#451A03",
  warningBorder: "#92400E",

  info: "#60A5FA",
  infoSoft: "#172554",
  infoBorder: "#1E40AF",

  bg: "#0B1020",
  surface: "#141B2D",
  surfaceAlt: "#182038",
  surfaceSunken: "#0F172A",
  text: "#F8FAFC",
  textMuted: "#B6C2D9",
  textSubtle: "#7C8AA5",
  border: "#24304A",
  borderStrong: "#334155",
  overlay: "rgba(2, 6, 23, 0.72)",
  white: "#FFFFFF",
  black: "#000000",
};

export const palettes = { light: lightColors, dark: darkColors };

// Active palette object (mutated in place so existing `colors.x` reads update).
export const colors = { ...lightColors };
let _mode = "light";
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
  _mode = mode === "dark" ? "dark" : "light";
  const src = palettes[_mode];
  Object.keys(src).forEach((k) => {
    colors[k] = src[k];
  });
  // keep risk colors in sync
  syncRiskColors();
  _listeners.forEach((fn) => {
    try { fn(_mode, colors); } catch (e) { /* ignore */ }
  });
}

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

export const typography = {
  size: {
    xs: 11,
    sm: 13,
    base: 15,
    md: 16,
    lg: 18,
    xl: 21,
    xxl: 26,
    display: 32,
    hero: 44,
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
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
};

export const shadows = {
  none: {},
  card: {
    shadowColor: "#0B1020",
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  raised: {
    shadowColor: "#0B1020",
    shadowOpacity: 0.12,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  sos: {
    shadowColor: "#B72A2F",
    shadowOpacity: 0.38,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
};

/** Reusable elevation style for a given level. */
export const elevation = (level = "card") => shadows[level] || shadows.card;

export const theme = {
  colors,
  riskColors,
  typography,
  spacing,
  radii,
  shadows,
  elevation,
};

export default theme;
