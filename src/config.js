// ─────────────────────────────────────────────────────────────────────────────
//  Monetisation & app configuration — the one file to edit before release.
// ─────────────────────────────────────────────────────────────────────────────
//
//  1. Create the app in AdMob (https://apps.admob.com) for iOS and Android.
//  2. Create one Banner, one Interstitial and one Rewarded unit per platform.
//  3. Paste the unit IDs below and set USE_TEST_ADS = false for release builds.
//  4. Put the AdMob *App* IDs in AndroidManifest.xml / Info.plist (see README).
//
//  Until then Google's official test units are used, which always fill and
//  never generate invalid-traffic strikes against your account.

export const USE_TEST_ADS = true;

const GOOGLE_TEST_UNITS = {
  android: {
    banner: 'ca-app-pub-3940256099942544/9214589741',
    interstitial: 'ca-app-pub-3940256099942544/1033173712',
    rewarded: 'ca-app-pub-3940256099942544/5224354917',
  },
  ios: {
    banner: 'ca-app-pub-3940256099942544/2435281174',
    interstitial: 'ca-app-pub-3940256099942544/4411468910',
    rewarded: 'ca-app-pub-3940256099942544/1712485313',
  },
};

const PRODUCTION_UNITS = {
  android: {
    banner: 'ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN',
    interstitial: 'ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN',
    rewarded: 'ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN',
  },
  ios: {
    banner: 'ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN',
    interstitial: 'ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN',
    rewarded: 'ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN',
  },
};

export const AD_UNITS = USE_TEST_ADS ? GOOGLE_TEST_UNITS : PRODUCTION_UNITS;

export const AD_RULES = {
  // Interstitials: shown between levels, never mid-puzzle.
  interstitialFirstLevel: 6,        // let new players get hooked first
  interstitialEveryNLevels: 3,      // at most once per N completed levels
  interstitialMinSeconds: 75,       // and at most once per this many seconds
  interstitialAfterRewardedSec: 45, // grace period after a rewarded view
  // Banner on the home and game screens, from this level on.
  showBanner: true,
  bannerFirstLevel: 3,
  // Web builds (browser preview) show clearly-labelled simulated ads.
  simulateOnWeb: true,
};

export const ECONOMY = {
  startingCoins: 120,
  startingHints: 3,
  // Hint packs bought with coins (bigger packs are cheaper per hint).
  hintPacks: [
    { hints: 1, cost: 40 },
    { hints: 3, cost: 100 },
    { hints: 10, cost: 280 },
  ],
  // Raising par: each purchase adds max(3, 25% of par) moves to the star
  // targets for the current level.
  parBoostCost: 30,
  extraMovesCost: 60,
  extraMovesMin: 5,      // rewarded/purchased extra moves: max(min, 25% of par)
  dailyRewards: [20, 30, 40, 60, 80, 100, 150],
};

export const IAP = {
  // Non-consumable product, created in App Store Connect and Play Console.
  removeAdsProductId: 'lumina_remove_ads',
  // Optional coin packs (consumables).
  coinPacks: [
    { id: 'lumina_coins_small', coins: 500 },
    { id: 'lumina_coins_large', coins: 3000 },
  ],
};

export const APP = {
  name: 'Lumina',
  version: '1.0.0',
  privacyPolicyUrl: 'https://example.com/lumina/privacy',
};
