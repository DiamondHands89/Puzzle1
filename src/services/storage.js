// Save game. localStorage is the synchronous working copy; on native builds
// it is mirrored to Capacitor Preferences (UserDefaults / SharedPreferences),
// which the OS will not evict under storage pressure the way it may evict
// WebView storage.

import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { ECONOMY } from '../config.js';
import { getStars, setStars, totalStars, fromMap } from '../core/progress.js';

const KEY = 'lumina.save.v1';

const defaults = () => ({
  level: 1,
  coins: ECONOMY.startingCoins,
  hints: ECONOMY.startingHints,
  totalStars: 0,
  stars: '',              // best stars per level, one char per level (see core/progress.js)
  sound: true,
  haptics: true,
  adsRemoved: false,
  daily: { last: null, streak: 0 },
  ads: { levelsSinceInterstitial: 0, lastInterstitialAt: 0, lastRewardedAt: 0 },
  seenIntros: {},
  installedAt: Date.now(),
});

function merge(base, extra) {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object'
      ? { ...base[k], ...v }
      : v;
  }
  return out;
}

export const Save = {
  data: defaults(),

  async load() {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* corrupt */ }
    let native = null;
    if (Capacitor.isNativePlatform()) {
      try {
        const { value } = await Preferences.get({ key: KEY });
        native = value ? JSON.parse(value) : null;
      } catch { /* ignore */ }
    }
    // Prefer whichever copy has progressed further.
    const pick = [local, native].filter(Boolean).sort((a, b) => (b.level || 0) - (a.level || 0))[0];
    this.data = merge(defaults(), pick);
    // Migrate the v1.0 { level: stars } map.
    if (this.data.bestStars) {
      if (!this.data.stars) this.data.stars = fromMap(this.data.bestStars);
      delete this.data.bestStars;
    }
    this.data.totalStars = totalStars(this.data.stars);
    return this.data;
  },

  save() {
    const json = JSON.stringify(this.data);
    try { localStorage.setItem(KEY, json); } catch { /* quota / private mode */ }
    if (Capacitor.isNativePlatform()) Preferences.set({ key: KEY, value: json }).catch(() => {});
  },

  update(fn) {
    fn(this.data);
    this.save();
  },

  starsFor(level) {
    return getStars(this.data.stars, level);
  },

  /** Records a result; returns the previous best. */
  recordStars(level, stars) {
    const prev = getStars(this.data.stars, level);
    this.data.stars = setStars(this.data.stars, level, stars);
    this.data.totalStars = totalStars(this.data.stars);
    return prev;
  },

  reset() {
    const keep = { sound: this.data.sound, haptics: this.data.haptics, adsRemoved: this.data.adsRemoved };
    this.data = { ...defaults(), ...keep };
    this.save();
  },
};
