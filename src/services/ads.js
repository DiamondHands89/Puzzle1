// Ad manager: AdMob on iOS/Android, simulated ads in the browser preview.
//
// Placements
//   • Banner        — adaptive, bottom of home + game screens.
//   • Interstitial  — between levels, frequency-capped (see AD_RULES).
//   • Rewarded      — opt-in: free hint, extra moves, double coins,
//                     double daily reward, skip level.
//
// Rewarded ads are the main earner in puzzle games (high eCPM, no player
// resentment because they are opt-in), so every "stuck" or "reward" moment in
// the game offers one. Interstitials are kept polite to protect retention.

import { Capacitor } from '@capacitor/core';
import {
  AdMob,
  BannerAdPosition,
  BannerAdSize,
  BannerAdPluginEvents,
  RewardAdPluginEvents,
  InterstitialAdPluginEvents,
  AdmobConsentStatus,
} from '@capacitor-community/admob';
import { AD_UNITS, AD_RULES, USE_TEST_ADS } from '../config.js';
import { Analytics } from './analytics.js';

const platform = Capacitor.getPlatform();
const isNative = Capacitor.isNativePlatform();
const units = AD_UNITS[platform] || AD_UNITS.android;

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export class AdManager {
  constructor({ save, onBannerHeight, onAdOpen, onAdClose }) {
    this.save = save;
    this.onBannerHeight = onBannerHeight || (() => {});
    this.onAdOpen = onAdOpen || (() => {});
    this.onAdClose = onAdClose || (() => {});
    this.ready = false;
    this.interstitialReady = false;
    this.rewardedReady = false;
    this.bannerVisible = false;
    this.privacyOptionsRequired = false;
    this.mode = isNative ? 'admob' : AD_RULES.simulateOnWeb ? 'simulated' : 'none';
  }

  get adsRemoved() {
    return !!this.save.data.adsRemoved;
  }

  async init() {
    if (this.mode !== 'admob') {
      this.ready = true;
      this.rewardedReady = true;
      this.interstitialReady = true;
      return;
    }
    try {
      await AdMob.initialize({ initializeForTesting: USE_TEST_ADS });

      // GDPR / US-state privacy consent via Google's UMP SDK. Must run before
      // ads are requested in regulated regions.
      let consent = await AdMob.requestConsentInfo();
      if (consent.isConsentFormAvailable && consent.status === AdmobConsentStatus.REQUIRED) {
        consent = await AdMob.showConsentForm();
      }
      this.privacyOptionsRequired = consent.privacyOptionsRequirementStatus === 'REQUIRED';

      // iOS App Tracking Transparency (personalised ads earn noticeably more).
      if (platform === 'ios') {
        const { status } = await AdMob.trackingAuthorizationStatus();
        if (status === 'notDetermined') await AdMob.requestTrackingAuthorization();
      }

      AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => {
        this.onBannerHeight(this.bannerVisible ? size.height : 0);
      });
      AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => {
        this.interstitialReady = false;
        this.onAdClose();
        this.prepareInterstitial();
      });
      AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, () => {
        this.interstitialReady = false;
        setTimeout(() => this.prepareInterstitial(), 30000);
      });
      AdMob.addListener(RewardAdPluginEvents.FailedToLoad, () => {
        this.rewardedReady = false;
        setTimeout(() => this.prepareRewarded(), 20000);
      });

      this.ready = consent.canRequestAds !== false;
      if (this.ready) {
        this.prepareRewarded();
        if (!this.adsRemoved) this.prepareInterstitial();
      }
    } catch (err) {
      console.warn('[ads] init failed', err);
      this.ready = false;
    }
  }

  // ── Banner ────────────────────────────────────────────────────────────────

  async showBanner() {
    if (!AD_RULES.showBanner || this.adsRemoved || !this.ready || this.bannerVisible) return;
    this.bannerVisible = true;
    if (this.mode === 'simulated') {
      simulatedBanner(true);
      this.onBannerHeight(56);
      return;
    }
    try {
      await AdMob.showBanner({
        adId: units.banner,
        adSize: BannerAdSize.ADAPTIVE_BANNER,
        position: BannerAdPosition.BOTTOM_CENTER,
        margin: 0,
        isTesting: USE_TEST_ADS,
      });
    } catch (err) {
      this.bannerVisible = false;
      console.warn('[ads] banner failed', err);
    }
  }

  async hideBanner() {
    if (!this.bannerVisible) return;
    this.bannerVisible = false;
    this.onBannerHeight(0);
    if (this.mode === 'simulated') return simulatedBanner(false);
    try { await AdMob.removeBanner(); } catch { /* ignore */ }
  }

  // ── Interstitial ──────────────────────────────────────────────────────────

  async prepareInterstitial() {
    if (this.mode !== 'admob' || this.adsRemoved || !this.ready) return;
    try {
      await AdMob.prepareInterstitial({ adId: units.interstitial, isTesting: USE_TEST_ADS });
      this.interstitialReady = true;
    } catch {
      this.interstitialReady = false;
    }
  }

  /** Call after each completed level; shows an interstitial if the caps allow. */
  async onLevelComplete(level) {
    const a = this.save.data.ads;
    a.levelsSinceInterstitial++;
    this.save.save();
    if (this.adsRemoved || !this.ready) return false;
    const now = Date.now();
    const due =
      level >= AD_RULES.interstitialFirstLevel &&
      a.levelsSinceInterstitial >= AD_RULES.interstitialEveryNLevels &&
      now - a.lastInterstitialAt >= AD_RULES.interstitialMinSeconds * 1000 &&
      now - a.lastRewardedAt >= AD_RULES.interstitialAfterRewardedSec * 1000;
    if (!due || !this.interstitialReady) return false;

    a.levelsSinceInterstitial = 0;
    a.lastInterstitialAt = now;
    this.save.save();
    Analytics.track('ad_interstitial_show', { level });

    if (this.mode === 'simulated') {
      this.onAdOpen();
      await simulatedFullscreen({ kind: 'interstitial', seconds: 3 });
      this.onAdClose();
      return true;
    }
    try {
      this.onAdOpen();
      await AdMob.showInterstitial();
      return true;
    } catch {
      this.onAdClose();
      return false;
    }
  }

  // ── Rewarded ──────────────────────────────────────────────────────────────

  async prepareRewarded() {
    if (this.mode !== 'admob' || !this.ready) return;
    try {
      await AdMob.prepareRewardVideoAd({ adId: units.rewarded, isTesting: USE_TEST_ADS });
      this.rewardedReady = true;
    } catch {
      this.rewardedReady = false;
    }
  }

  get canShowRewarded() {
    return this.mode !== 'none' && this.ready;
  }

  /**
   * Show a rewarded ad. Resolves true only if the player earned the reward.
   * Rewarded ads still play for players who bought "Remove Ads" — they are
   * opt-in, and that is standard (and expected) on both stores.
   */
  async showRewarded(placement) {
    if (!this.canShowRewarded) return false;
    Analytics.track('ad_rewarded_request', { placement });
    this.onAdOpen();
    let earned = false;
    try {
      if (this.mode === 'simulated') {
        earned = await simulatedFullscreen({ kind: 'rewarded', seconds: 4 });
      } else {
        if (!this.rewardedReady) await withTimeout(this.prepareRewarded(), 8000).catch(() => {});
        if (!this.rewardedReady) return false;
        earned = await new Promise((resolve) => {
          let done = false;
          const handles = [];
          const finish = (v) => {
            if (done) return;
            done = true;
            handles.forEach((h) => h.then((x) => x.remove()).catch(() => {}));
            resolve(v);
          };
          let got = false;
          handles.push(AdMob.addListener(RewardAdPluginEvents.Rewarded, () => { got = true; }));
          handles.push(AdMob.addListener(RewardAdPluginEvents.Dismissed, () => finish(got)));
          handles.push(AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => finish(false)));
          AdMob.showRewardVideoAd()
            .then((item) => { if (item && item.amount != null) got = true; setTimeout(() => finish(got), 1500); })
            .catch(() => finish(false));
        });
        this.rewardedReady = false;
        this.prepareRewarded();
      }
    } finally {
      this.onAdClose();
    }
    if (earned) {
      this.save.data.ads.lastRewardedAt = Date.now();
      this.save.save();
      Analytics.track('ad_rewarded_earned', { placement });
    }
    return earned;
  }

  // ── Privacy ───────────────────────────────────────────────────────────────

  async showPrivacyOptions() {
    if (this.mode !== 'admob') return false;
    try { await AdMob.showPrivacyOptionsForm(); return true; } catch { return false; }
  }

  async onAdsRemoved() {
    await this.hideBanner();
    this.interstitialReady = false;
  }
}

// ── Browser-preview simulation ──────────────────────────────────────────────

function simulatedBanner(show) {
  let el = document.getElementById('sim-banner');
  if (show && !el) {
    el = document.createElement('div');
    el.id = 'sim-banner';
    el.innerHTML = '<span class="sim-tag">AD</span> Banner placement · adaptive 320×50';
    document.body.appendChild(el);
  } else if (!show && el) {
    el.remove();
  }
}

function simulatedFullscreen({ kind, seconds }) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'sim-ad';
    const rewarded = kind === 'rewarded';
    el.innerHTML = `
      <div class="sim-ad-card">
        <div class="sim-tag">SIMULATED ${rewarded ? 'REWARDED' : 'INTERSTITIAL'} AD</div>
        <div class="sim-ad-art"></div>
        <p>${rewarded ? 'Watch to the end to earn your reward.' : 'Interstitial placement between levels.'}</p>
        <p class="sim-ad-note">Real AdMob ads appear in the iOS / Android build.</p>
        <button class="sim-ad-close" disabled>${seconds}</button>
      </div>`;
    document.body.appendChild(el);
    const btn = el.querySelector('.sim-ad-close');
    let left = seconds;
    const timer = setInterval(() => {
      left--;
      if (left > 0) { btn.textContent = String(left); return; }
      clearInterval(timer);
      btn.disabled = false;
      btn.textContent = rewarded ? 'Collect reward ✓' : 'Close ✕';
    }, 1000);
    btn.addEventListener('click', () => {
      el.remove();
      resolve(true);
    });
    if (rewarded) {
      const skip = document.createElement('button');
      skip.className = 'sim-ad-skip';
      skip.textContent = 'Close early (no reward)';
      skip.addEventListener('click', () => { clearInterval(timer); el.remove(); resolve(false); });
      el.querySelector('.sim-ad-card').appendChild(skip);
    }
  });
}
