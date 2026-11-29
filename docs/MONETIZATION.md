# Monetisation design

Casual puzzle games earn most of their revenue from **rewarded video**. Players choose to watch it, so it pays the highest eCPMs and causes no churn. Interstitials come second, and banners bring in a small, steady amount. Lumina is designed around that order.

## Rewarded moments (opt-in, high value)

Every point where a player is **stuck** or **pleased** offers a rewarded video:

| Moment | Offer | Why it converts |
|---|---|---|
| Out of hints | +1 hint | Frustration is the strongest motivator |
| Out of moves (level 620+) | +N moves (N = max(5, 25% of par)) | Loss aversion: "so close, 87% lit" |
| Level won | ×2 coins | A happy moment with a small ask |
| Daily gift | ×2 claim | Builds the habit and starts the session with an ad |
| Hopelessly stuck | Skip level | Keeps players who would otherwise quit |

Each rewarded offer has a coin alternative. Coins are earned by playing, so non-watchers still progress, but the coin cost (40–60) is high enough that watching is the attractive option.

## Coin sinks

Coins need somewhere to go, or rewards stop meaning anything. There are three sinks:

- **Hint packs:** 1 for 40, 3 for 100, 10 for 280. Bigger packs are discounted, which encourages saving up.
- **Raise par:** 30 coins makes the star targets on the current level easier, for players chasing 3★. This pairs with level-select replays.
- **Extra moves:** 60 coins, from level 620 on.

The gentle first 500 levels mean most early sessions are about collecting stars rather than getting stuck. Hints and par raises are the main early sinks, and the out-of-moves offer appears later.

## Interstitials (capped)

`AD_RULES` in `src/config.js`:

- none before level 6, so new players get hooked first (this protects D1 retention)
- at most one every 3 completed levels **and** every 75 seconds
- none within 45 seconds of a rewarded view, so the game doesn't feel greedy
- only *between* levels, never mid-puzzle

Boss levels (every 10th) tend to take longer, so an interstitial is usually due right after one.

## Banner

An adaptive banner sits at the bottom of the home and game screens from level 3. The layout reserves its height (`--banner-h`), so it never covers the board.

## Remove Ads IAP

A non-consumable that removes banners and interstitials. Rewarded ads stay available because they are opt-in, which both stores and players expect. A good starting price is $2.99–$4.99.

## After launch: what to tune

Analytics hooks fire for `level_start`, `level_complete`, `level_fail`, `level_skip`, `hint_used`, `ad_*` and `iap_*` (`src/services/analytics.js`). Connect them to Firebase or GameAnalytics and watch:

1. **Level funnel drop-off.** Steep drops mean the difficulty curve is too sharp there. Tune `difficultyFor()`.
2. **Rewarded views per DAU.** Aim for 2–4. If it's lower, raise coin costs slightly or show offers more prominently.
3. **D1 / D7 retention vs. interstitial frequency.** Lower `interstitialEveryNLevels` only while retention holds.
4. **Remove Ads conversion.** It's usually 0.5–2% of payers. Try showing the offer after the first interstitial.

## Increasing eCPM

- Turn on **AdMob mediation** (AppLovin, Unity Ads, ironSource, Meta, Liftoff, and others). It typically adds 20–50% revenue.
- Publish `app-ads.txt`. Without it, many buyers won't bid.
- On iOS, a clear ATT prompt raises opt-in. The pre-prompt text is in `Info.plist`.
- Set up GDPR/US-state consent messages in AdMob so the EU/UK and US states can serve ads.
