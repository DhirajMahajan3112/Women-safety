/**
 * Loud looping siren + vibration helpers (#8) — foreground, manual-only.
 *
 * Plays a real bundled siren WAV (assets/siren.wav) with expo-audio, overrides
 * the hardware silent switch on iOS (`playsInSilentMode: true`), vibrates in a
 * repeating SOS pattern, and falls back to a Web Audio oscillator on web (or
 * vibration-only if audio is blocked by the OS/browser).
 *
 * The siren NEVER starts automatically and NEVER plays in the background:
 *  - startSiren() refuses to run unless the app/tab is in the foreground;
 *  - `shouldPlayInBackground` is false and AppState `background` stops it;
 *  - hiding/closing the web tab or hot-reloading this module also stops it;
 *  - subscribeSiren() immediately emits current state so a remounted screen
 *    can never show "Sound siren" while audio is still playing.
 */
import { AppState, Platform, Vibration } from "react-native";
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";

const RUNTIME_KEY = "__surakshaSirenRuntimeV1";

function createRuntime() {
  return {
    sirenActive: false,
    audioConfirmed: false,
    player: null,
    webAudioCtx: null,
    webOscillator: null,
    webLfo: null,
    generation: 0,
    playerSubscription: null,
    listeners: new Set(),
    teardownLifecycle: null,
  };
}

// Shared across Fast Refresh / hot reload so a playing player or oscillator can
// never be orphaned behind a fresh module-level `sirenActive = false`.
const runtime = globalThis[RUNTIME_KEY] || (globalThis[RUNTIME_KEY] = createRuntime());

function emit() {
  const status = getSirenStatus();
  runtime.listeners.forEach((fn) => {
    try {
      fn(status);
    } catch (e) {
      /* listener cleanup */
    }
  });
}

export function getSirenStatus() {
  return {
    active: runtime.sirenActive,
    audio: runtime.audioConfirmed,
    vibrationOnly: runtime.sirenActive && !runtime.audioConfirmed,
    mode: !runtime.sirenActive ? "off" : runtime.audioConfirmed ? "audio" : "vibration",
  };
}

export function subscribeSiren(listener) {
  runtime.listeners.add(listener);
  // Push current state immediately so remounted screens (e.g. after navigation
  // or Fast Refresh) sync to the real siren state instead of defaulting to off.
  try {
    listener(getSirenStatus());
  } catch (e) {
    /* listener cleanup */
  }
  return () => runtime.listeners.delete(listener);
}

function isForeground() {
  try {
    if (AppState.currentState && AppState.currentState !== "active") return false;
  } catch (e) {
    /* ignore */
  }
  const doc = globalThis.document;
  if (doc && doc.visibilityState === "hidden") return false;
  return true;
}

function stopWebOscillator() {
  try {
    if (runtime.webLfo) {
      runtime.webLfo.stop();
      runtime.webLfo.disconnect();
      runtime.webLfo = null;
    }
    if (runtime.webOscillator) {
      runtime.webOscillator.stop();
      runtime.webOscillator.disconnect();
      runtime.webOscillator = null;
    }
    if (runtime.webAudioCtx) {
      runtime.webAudioCtx.close().catch(() => {});
      runtime.webAudioCtx = null;
    }
  } catch (e) {
    runtime.webOscillator = null;
    runtime.webLfo = null;
    runtime.webAudioCtx = null;
  }
}

/** Synchronously halts every audio/vibration source without touching listeners. */
function haltAudioNow() {
  try {
    Vibration.cancel();
  } catch (e) {
    /* ignore */
  }
  const sub = runtime.playerSubscription;
  runtime.playerSubscription = null;
  if (sub) {
    try {
      if (typeof sub.remove === "function") sub.remove();
    } catch (e) {
      /* ignore */
    }
  }
  const p = runtime.player;
  runtime.player = null;
  if (p) {
    try {
      p.pause();
    } catch (e) {
      /* ignore */
    }
    try {
      if (typeof p.clearLockScreenControls === "function") p.clearLockScreenControls();
      else if (typeof p.setActiveForLockScreen === "function") p.setActiveForLockScreen(false);
    } catch (e) {
      /* ignore */
    }
    // Remove/release destroys the underlying looping media element so a late
    // `play()` promise or lock-screen control can never resume it afterwards.
    try {
      if (typeof p.remove === "function") p.remove();
      else if (typeof p.release === "function") p.release();
    } catch (e) {
      /* ignore */
    }
  }
  stopWebOscillator();
}

function startWebOscillator() {
  if (runtime.webOscillator) return true;
  const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioCtx) return false;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const master = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = 950;
    lfo.type = "sine";
    lfo.frequency.value = 0.55; // sweep rate
    lfoGain.gain.value = 450; // sweep depth (+/- 450 Hz around 950 Hz)
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    master.gain.value = 0.6;
    osc.connect(master);
    master.connect(ctx.destination);
    osc.start();
    lfo.start();
    if (ctx.state === "suspended" && ctx.resume) ctx.resume().catch(() => {});
    runtime.webAudioCtx = ctx;
    runtime.webOscillator = osc;
    runtime.webLfo = lfo;
    return true;
  } catch (e) {
    stopWebOscillator();
    return false;
  }
}

export async function startSiren() {
  // Never start (or resume) the siren while the app or browser tab is backgrounded.
  if (!isForeground()) {
    await stopSiren();
    return false;
  }

  if (runtime.sirenActive) {
    // Already on: re-assert playback if the OS paused it, and notify subscribers
    // so a screen that missed an earlier emit cannot stay out of sync.
    try {
      if (runtime.player && runtime.player.paused) runtime.player.play();
    } catch (e) {
      /* ignore */
    }
    emit();
    return true;
  }

  const token = ++runtime.generation;
  runtime.sirenActive = true;
  runtime.audioConfirmed = false;
  emit();

  try {
    Vibration.vibrate([0, 500, 200, 500, 200, 500], true);
  } catch (e) {
    /* web or unsupported device */
  }

  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      allowsRecording: false,
      shouldPlayInBackground: false,
    });
  } catch (e) {
    /* audio mode change is best-effort; still try to play in foreground */
  }

  // If stopSiren() (or a newer start) ran while setAudioModeAsync was awaiting,
  // never start playback afterwards — that used to cause phantom sirens playing
  // while `active` was false.
  if (!runtime.sirenActive || runtime.generation !== token) return false;
  if (!isForeground()) {
    await stopSiren();
    return false;
  }

  try {
    if (!runtime.player) {
      runtime.player = createAudioPlayer(require("../../assets/siren.wav"), {
        allowsExternalPlayback: false,
      });
      const p = runtime.player;
      // Handle async playback failures (e.g. web autoplay rejection, which
      // expo-audio reports via playbackStatusUpdate rather than rejecting play()).
      if (typeof p.addListener === "function") {
        runtime.playerSubscription = p.addListener("playbackStatusUpdate", (st) => {
          if (!runtime.sirenActive || runtime.generation !== token) return;
          if (st && (st.error || (Platform.OS === "web" && st.playing === false && !runtime.webOscillator))) {
            if (Platform.OS === "web" && isForeground()) {
              runtime.audioConfirmed = startWebOscillator();
            } else {
              runtime.audioConfirmed = false;
            }
            emit();
          }
        });
      }
    }
    const p = runtime.player;
    try { p.loop = true; } catch (e) { /* older player */ }
    try { p.volume = 1.0; } catch (e) { /* ignore */ }
    try {
      const seek = p.seekTo(0);
      if (seek && typeof seek.catch === "function") seek.catch(() => {});
    } catch (e) {
      /* fresh player is already at 0 */
    }
    if (!runtime.sirenActive || runtime.generation !== token || !isForeground()) {
      await stopSiren();
      return false;
    }
    const res = p.play();
    if (res && typeof res.catch === "function") {
      res.catch(() => {});
    }
    if (!runtime.sirenActive || runtime.generation !== token) return false;
    runtime.audioConfirmed = true;
  } catch (e) {
    if (runtime.generation !== token) return false;
    runtime.audioConfirmed = false;
  }

  // Web fallback oscillator (also useful if HTMLAudio play was rejected).
  if (!runtime.audioConfirmed && Platform.OS === "web" && runtime.sirenActive && runtime.generation === token) {
    runtime.audioConfirmed = startWebOscillator();
  }

  emit();
  return runtime.sirenActive;
}

export async function stopSiren() {
  // Invalidate any startSiren() currently awaiting setAudioModeAsync so it
  // cannot start playback after this stop completes.
  runtime.generation += 1;
  runtime.sirenActive = false;
  runtime.audioConfirmed = false;
  haltAudioNow();
  emit();
}

export function isSirenActive() {
  return runtime.sirenActive;
}

// Stop the siren automatically whenever the app/tab leaves the foreground.
try {
  if (runtime.teardownLifecycle) {
    runtime.teardownLifecycle();
    runtime.teardownLifecycle = null;
  }
  const appSub = AppState.addEventListener("change", (next) => {
    if (next !== "active" && runtime.sirenActive) void stopSiren();
  });
  const doc = globalThis.document;
  const win = globalThis.window;
  const onVisibility = () => {
    if (doc && doc.visibilityState === "hidden" && runtime.sirenActive) void stopSiren();
  };
  const onPageHide = () => {
    if (runtime.sirenActive) void stopSiren();
  };
  if (doc && typeof doc.addEventListener === "function") {
    doc.addEventListener("visibilitychange", onVisibility);
  }
  if (win && typeof win.addEventListener === "function") {
    win.addEventListener("pagehide", onPageHide);
    win.addEventListener("beforeunload", onPageHide);
  }
  runtime.teardownLifecycle = () => {
    try {
      if (appSub && typeof appSub.remove === "function") appSub.remove();
    } catch (e) {
      /* ignore */
    }
    try {
      if (doc && typeof doc.removeEventListener === "function") {
        doc.removeEventListener("visibilitychange", onVisibility);
      }
    } catch (e) {
      /* ignore */
    }
    try {
      if (win && typeof win.removeEventListener === "function") {
        win.removeEventListener("pagehide", onPageHide);
        win.removeEventListener("beforeunload", onPageHide);
      }
    } catch (e) {
      /* ignore */
    }
  };
} catch (e) {
  /* lifecycle hooks are best-effort in non-React runtimes */
}

// Never leave audio running when this module itself is hot-reloaded.
if (typeof module !== "undefined" && module.hot && typeof module.hot.dispose === "function") {
  module.hot.dispose(() => {
    runtime.generation += 1;
    runtime.sirenActive = false;
    runtime.audioConfirmed = false;
    haltAudioNow();
    if (runtime.teardownLifecycle) {
      runtime.teardownLifecycle();
      runtime.teardownLifecycle = null;
    }
    emit();
  });
}

// SOS morse-like flash pattern timings (ms): dot=200, dash=600, gap=200, letter gap=600
export const SOS_FLASH_PATTERN = [
  200, 200, 200, 200, 200, 600, // S: ...
  600, 200, 600, 200, 600, 600, // O: ---
  200, 200, 200, 200, 200, 1200 // S: ...
];
