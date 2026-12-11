/**
 * Siren and flashlight/SOS-flash helpers.
 * Uses device vibration as a reliable fallback when no audio asset is available.
 */
import { Vibration } from "react-native";

let sirenActive = false;

export async function startSiren() {
  if (sirenActive) return true;
  sirenActive = true;
  // Repeating vibration pattern as an attention signal
  Vibration.vibrate([0, 500, 200, 500, 200, 500], true);
  return true;
}

export async function stopSiren() {
  sirenActive = false;
  Vibration.cancel();
}

export function isSirenActive() {
  return sirenActive;
}

// SOS morse-like flash pattern timings (ms): dot=200, dash=600, gap=200, letter gap=600
export const SOS_FLASH_PATTERN = [
  200, 200, 200, 200, 200, 600, // S: ...
  600, 200, 600, 200, 600, 600, // O: ---
  200, 200, 200, 200, 200, 1200 // S: ...
];
