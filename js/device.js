/**
 * Small wrappers around browser device APIs: haptics, fullscreen, screen wake lock and the
 * service worker. Each one checks that the API exists and swallows errors, because every one
 * of them is optional: the game plays the same without them.
 */

/** Vibration patterns (milliseconds on, off, on, ...) for game events. */
export const HAPTICS = {
  place: [8],
  deny: [25, 40, 25],
  fire: [35],
  boom: [70],
  break: [20],
  stolen: [60, 50, 60],
  returned: [40],
  capture: [25],
  sudden: [150],
  win: [60, 60, 60, 60, 160],
  lose: [200],
};

/**
 * Vibrate the phone with the pattern for a game event.
 * Needs the Vibration API (Android browsers; iOS Safari does not have it) and a recent tap.
 * @param {string} name A key of HAPTICS.
 */
export function haptic(name) {
  if (HAPTICS[name]) navigator.vibrate?.(HAPTICS[name]);
}

// ---------- Fullscreen ----------

const root = document.documentElement;
const requestFs = root.requestFullscreen?.bind(root) ?? root.webkitRequestFullscreen?.bind(root);

/** True when the browser can show the page fullscreen (not the case on iPhone Safari). */
export const canFullscreen = Boolean(requestFs) && document.fullscreenEnabled !== false;

/** Enter fullscreen, or leave it if the page is already fullscreen. */
export async function toggleFullscreen() {
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.());
    else await requestFs();
  } catch {
    // refused (for example, not triggered by a tap): nothing to do
  }
}

// ---------- Screen Wake Lock ----------

let lock = null;
let wanted = false;

async function acquire() {
  try {
    lock = await navigator.wakeLock?.request('screen');
    lock?.addEventListener('release', () => (lock = null));
  } catch {
    lock = null; // low battery or hidden page: the browser refuses, which is fine
  }
}

/**
 * Keep the screen on while a match is running, so the phone does not dim in the middle of a battle.
 * The browser drops the lock whenever the page is hidden, so it is taken again on return.
 * @param {boolean} on True during a match, false in menus.
 */
export function keepAwake(on) {
  wanted = on;
  if (on && !lock) acquire();
  else if (!on && lock) {
    lock.release();
    lock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (wanted && !lock && document.visibilityState === 'visible') acquire();
});

// ---------- Service worker (offline play and installing the game) ----------

/** Register sw.js so the game loads without a network once it has been opened once. */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
