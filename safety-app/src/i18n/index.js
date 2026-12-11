import allStrings from "./strings";
import { useSettings } from "../context/SettingsContext";

export function t(key, lang = "en") {
  return (allStrings[lang] && allStrings[lang][key]) || (allStrings.en && allStrings.en[key]) || key;
}

export function useT() {
  const settingsCtx = useSettings();
  const lang = settingsCtx?.settings?.language || "en";
  return (key) => t(key, lang);
}

export default useT;
