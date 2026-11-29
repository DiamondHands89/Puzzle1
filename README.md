# Lumina: Connect the Light

An endless, glowing, tile-rotation puzzle game for **iOS and Android**, built with web tech and shipped natively through [Capacitor](https://capacitorjs.com). Monetised with **AdMob** (banner, interstitial, rewarded) and a **Remove Ads** in-app purchase.

<p align="center">
  <img src="store/screenshots/iphone-6.7/1-home.png" width="200" />
  <img src="store/screenshots/iphone-6.7/3-fog.png" width="200" />
  <img src="store/screenshots/iphone-6.7/4-boss.png" width="200" />
</p>

## The game

Rotate tiles to route light from the glowing **core** to every **node** on the board. A level is solved when every conduit connects and nothing is left dangling.

- **Infinite levels.** Each level is generated procedurally from its number as a random spanning tree, then scrambled. Every level is guaranteed solvable, and level *N* is the same board for every player.
- **Difficulty creep** (`src/core/difficulty.js`):

  | Level | What ramps up |
  |---|---|
  | 1+ | Board grows from 3×4 to 8×11; the network gets more branchy |
  | 6+ | **Move limit** starts generous and tightens toward 1.1× par |
  | 12+ | **Fog tiles** hide their shape until light points at them (up to about 58% of the board) |
  | 22+ | **Linked tiles** rotate together (up to 8 pairs) |
  | every 10th | **Boss level**: harder and bigger, with bonus coins |

  Every knob rises forever but approaches a ceiling, so level 100,000 is still playable on a phone. Each 10-level *world* has a saw-tooth: it opens with an easier level and ends with a boss. Worlds cycle through 8 colour themes (Aurora, Nebula, Ember, Lagoon, …, then Aurora II).
- **Look and feel:** glass tiles, pre-rendered glow sprites (60fps on 88-tile boards), a ripple win wave from the core, particles, an animated colour-shifting backdrop per world, procedural WebAudio sound effects (no audio files), and haptics.
- **Retention:** star ratings, coins, a 7-day daily-gift streak, and mechanic intro tips.

## Monetisation

| Placement | Type | When |
|---|---|---|
| Home and game screens | Adaptive **banner** | From level 3 |
| Between levels | **Interstitial** | Level 6+, at most every 3 levels and every 75s, with a 45s grace period after a rewarded ad |
| Hint (snap a tile into place) | **Rewarded**, or 40 coins | Any time |
| Out of moves (extra moves) | **Rewarded**, or 60 coins | On fail |
| Level complete | **Rewarded** ×2 coins | Every win |
| Skip level | **Rewarded** | Any time |
| Daily gift | **Rewarded** ×2 | Daily |
| Remove Ads | **IAP** (non-consumable) | Home and settings |

Everything is tuned in **`src/config.js`**. See [`docs/MONETIZATION.md`](docs/MONETIZATION.md) for the reasoning and post-launch tuning tips. GDPR/US-state consent (Google UMP) and iOS App Tracking Transparency are handled in `src/services/ads.js`.

## Project layout

```
src/
  core/         pure game logic (unit-tested, no DOM)
    rng.js          seeded RNG
    difficulty.js   infinite difficulty curve, worlds, stars, coins
    generator.js    spanning-tree level generator + exact par
    puzzle.js       taps, light propagation, fog, hints, win/fail
  render/
    board.js        canvas board renderer (sprites, animation, particles)
    ambient.js      animated background
  services/
    ads.js          AdMob + browser ad simulation + frequency caps
    iap.js          Remove Ads / coin packs (cordova-plugin-purchase)
    storage.js      save game (localStorage + native Preferences)
    audio.js        procedural sound effects
    haptics.js      Capacitor Haptics
    analytics.js    analytics hook
  config.js       ★ ad unit IDs, ad frequency, economy, IAP ids
  main.js         screens and game flow
scripts/          icon/splash/feature-graphic renderer, store screenshots
resources/        source art for `capacitor-assets`
store/            generated store screenshots
docs/             monetisation, store listing, privacy policy template
```

## Develop

```bash
npm install
npm run dev        # http://localhost:5173 (simulated, clearly labelled ads)
npm test           # generator/solver tests over 300+ levels
npm run build      # production web bundle → dist/
```

## Ship to the stores

### 1. Native projects

```bash
npm run cap:add    # builds and creates ./android and ./ios
npm run assets     # icons + splash for every density (from resources/)
```

Set your bundle id in `capacitor.config.json` (`appId`) **before** `cap:add`.

### 2. AdMob

1. Create the app twice (iOS and Android) at [apps.admob.com](https://apps.admob.com), with one Banner, one Interstitial and one Rewarded unit each.
2. Paste the unit IDs into `PRODUCTION_UNITS` in `src/config.js` and set `USE_TEST_ADS = false` for release builds. Never click your own live ads; use test devices.
3. **Android:** in `android/app/src/main/AndroidManifest.xml`, inside `<application>`:
   ```xml
   <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID"
              android:value="ca-app-pub-XXXXXXXXXXXXXXXX~NNNNNNNNNN"/>
   ```
4. **iOS:** in `ios/App/App/Info.plist`:
   ```xml
   <key>GADApplicationIdentifier</key>
   <string>ca-app-pub-XXXXXXXXXXXXXXXX~NNNNNNNNNN</string>
   <key>NSUserTrackingUsageDescription</key>
   <string>This lets us show ads that are more relevant to you and keeps Lumina free.</string>
   ```
   Also add Google's `SKAdNetworkItems` list ([current list](https://developers.google.com/admob/ios/privacy/strategies)).
5. In AdMob → *Privacy & messaging*, create a **GDPR** message and a **US states** message. The app shows them automatically through UMP.
6. Upload `public/app-ads.txt` (with your publisher id) to the root of the developer website listed in your store pages.

### 3. Remove Ads IAP

```bash
npm i cordova-plugin-purchase && npx cap sync
```

Create a **non-consumable** product `lumina_remove_ads` in App Store Connect and Play Console. If you use different ids, change them in `src/config.js`. Without the plugin installed, the buttons say the store is unavailable instead of crashing.

### 4. Build and submit

```bash
npm run android    # opens Android Studio → Build → Generate Signed Bundle (.aab)
npm run ios        # opens Xcode → Product → Archive → Distribute
```

Store copy, keywords, age-rating answers and data-safety answers are in [`docs/STORE_LISTING.md`](docs/STORE_LISTING.md). A privacy policy template, which both stores require for apps with ads, is in [`docs/PRIVACY_POLICY.md`](docs/PRIVACY_POLICY.md). Screenshots are in `store/screenshots/`. Regenerate them with `npm run dev` and then `npm run screenshots`.

## Regenerating art

`npm run assets` renders `public/icon.svg` into `resources/*.png` and runs `capacitor-assets`. It needs Playwright (`npm i -D playwright && npx playwright install chromium`).
