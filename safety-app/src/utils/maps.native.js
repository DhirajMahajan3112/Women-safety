/**
 * Map provider helper.
 *
 * iOS uses Apple Maps by default (no API key needed); Android uses Google Maps.
 */
import { Platform } from "react-native";
import { PROVIDER_DEFAULT, PROVIDER_GOOGLE } from "react-native-maps";

export const MAP_PROVIDER = Platform.OS === "ios" ? PROVIDER_DEFAULT : PROVIDER_GOOGLE;

/** Default region used before the real position is known. */
export const FALLBACK_REGION = {
  latitude: 28.6139,
  longitude: 77.209,
  latitudeDelta: 0.05,
  longitudeDelta: 0.05,
};
