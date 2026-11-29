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
- **Difficulty creep** (`src/core/difficulty.js`), deliberately slow:

  | Levels | What ramps up |
  |---|---|
  | 1–500 | **Gentle phase.** Small boards (3×3 → 3×4 at 11 → 4×4 at 61 → 4×5 at 201) with long, winding paths. No move limit, fog or linked tiles |
  | 501+ | Boards grow toward 8×11 (reached around level 2,300) and networks get branchier |
  | 620+ | **Move limit** starts generous and tightens toward 1.1× par |
  | 860+ | **Fog tiles** hide their shape until light points at them |
  | 1260+ | **Linked tiles** rotate together |
  | every 10th | **Boss level**: one step harder, with bonus coins |

  Every knob keeps rising but approaches a ceiling, so level 100,000 is still playable on a phone. Worlds of 10 levels cycle through 8 colour themes (Aurora, Nebula, Ember, Lagoon, …, then Aurora II).
- **Look and feel:** glass tiles, pre-rendered glow sprites (60fps on 88-tile boards), a ripple win wave from the core, particles, an animated colour-shifting backdrop per world, procedural WebAudio sound effects (no audio files), and haptics.
- **Hints and par:** players carry a hint inventory (3 to start). Packs of 1, 3 or 10 can be bought with coins, and watching an ad gives one free. Tapping the stars in-game lets players spend coins to **raise par** for that level, which makes 3★ easier; the raise lasts through restarts. Tapping the coin counter opens the shop.
- **Retention:** star ratings, coins, a 7-day daily-gift streak, and mechanic intro tips.
- **Level select:** browse every unlocked level one world at a time (arrows or swipe) and see your best stars on each. Replay any level to beat your rating. Replays pay coins only for stars you add, so they can't be farmed. An "Improve level N" shortcut jumps to the next level that isn't 3★ yet.

## Monetisation

| Placement | Type | When |
|---|---|---|
| Home and game screens | Adaptive **banner** | From level 3 |
| Between levels | **Interstitial** | Level 6+, at most every 3 levels and every 75s, with a 45s grace period after a rewarded ad |
| Hint (snap a tile into place) | **Rewarded** +1 hint, or coin packs (1/40, 3/100, 10/280) | When out of hints, or from the shop |
| Raise par (easier 3★) | 30 coins | Tap the stars in-game |
| Out of moves (extra moves) | **Rewarded**, or 60 coins | On fail (move limits start at level 620) |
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
npm test           # generator/solver/progress tests over 300+ levels
npm run build      # production web bundle → dist/
```

## Play on the web (GitHub Pages)

`.github/workflows/pages.yml` runs the tests, builds the site, and publishes `dist/` on every push to `main`.

**One-time setup:** go to repo **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**. Don't use "Deploy from a branch". That option serves the raw source files, and the page then loads without its CSS or JavaScript, because the source must be built by Vite first. The site then lives at `https://<user>.github.io/<repo>/`.

On the web build, ads are simulated and clearly labelled, and purchases are simulated too.

## Ship to the stores

### 1. Native projects

**Android is already set up** in `./android`. It's configured with:

- AdMob app ID wiring: debug builds use Google's test ID, and release builds take yours from a Gradle property (see step 2)
- portrait lock and a dark launch theme, so there's no white flash
- Android 12+ system splash and adaptive icons for every density
- release signing read from `android/keystore.properties`

The current app id is the placeholder **`com.yourstudio.lumina`**. It can't be changed after you publish, so set your own before the first upload. Change it in `capacitor.config.json` (`appId`), and in `android/app/build.gradle` (`namespace` and `applicationId`). Then move `android/app/src/main/java/com/yourstudio/lumina/MainActivity.java` to the matching package path and update its `package` line.

Every time you change web code, sync it into the native project:

```bash
npm run sync               # vite build + copy into android/ (and ios/)
```

To build from the command line, you need JDK 21 and the Android SDK (`ANDROID_HOME`, or `sdk.dir` in `android/local.properties`):

```bash
cd android
./gradlew assembleDebug                      # → app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
./gradlew bundleRelease -PADMOB_APP_ID=ca-app-pub-XXXXXXXXXXXXXXXX~NNNNNNNNNN
                                             # → app/build/outputs/bundle/release/app-release.aab
```

For signed release builds, copy `android/keystore.properties.example` to `android/keystore.properties`. The comments in that file explain how to create the key. The properties file and `*.jks` keys are git-ignored. Use **Play App Signing** so that losing your upload key isn't fatal.

**iOS** (needs a Mac with Xcode): run `npx cap add ios && npm run assets`, then follow step 2.

To regenerate icons and splash screens after changing the art, run `npm run assets`.

### 2. AdMob

1. Create the app twice (iOS and Android) at [apps.admob.com](https://apps.admob.com), with one Banner, one Interstitial and one Rewarded unit each.
2. Paste the unit IDs into `PRODUCTION_UNITS` in `src/config.js` and set `USE_TEST_ADS = false` for release builds. Never click your own live ads; use test devices.
3. **Android:** the manifest is already wired up. Give release builds your AdMob **app** ID (the one with `~`) in one of these ways:
   - `./gradlew bundleRelease -PADMOB_APP_ID=ca-app-pub-…~…`
   - add `ADMOB_APP_ID=ca-app-pub-…~…` to `android/gradle.properties` or `~/.gradle/gradle.properties`

   If you don't, release builds fall back to Google's test app ID, which serves no paid ads.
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
npm run android    # opens Android Studio (or use ./gradlew bundleRelease, above)
npm run ios        # opens Xcode → Product → Archive → Distribute
```

Store copy, keywords, age-rating answers and data-safety answers are in [`docs/STORE_LISTING.md`](docs/STORE_LISTING.md). A privacy policy template, which both stores require for apps with ads, is in [`docs/PRIVACY_POLICY.md`](docs/PRIVACY_POLICY.md). Screenshots are in `store/screenshots/`. Regenerate them with `npm run dev` and then `npm run screenshots`.

## Regenerating art

`npm run assets` renders `public/icon.svg` into `resources/*.png` and runs `capacitor-assets`. It needs Playwright (`npm i -D playwright && npx playwright install chromium`).
