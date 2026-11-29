// In-app purchases ("Remove Ads" + optional coin packs).
//
// Native builds use cordova-plugin-purchase (works under Capacitor and covers
// both App Store and Google Play):   npm i cordova-plugin-purchase && npx cap sync
// It exposes window.CdvPurchase. If the plugin is not installed the store
// buttons report "unavailable" instead of failing. The browser preview
// simulates purchases so the flow can be tested end to end.

import { Capacitor } from '@capacitor/core';
import { IAP } from '../config.js';
import { Analytics } from './analytics.js';

const isNative = Capacitor.isNativePlatform();

export class Store {
  constructor({ onRemoveAds, onCoins }) {
    this.onRemoveAds = onRemoveAds;
    this.onCoins = onCoins;
    this.available = !isNative; // simulated on web
    this.cdv = null;
  }

  async init() {
    if (!isNative) return;
    const C = window.CdvPurchase;
    if (!C) return;
    try {
      const { store, ProductType, Platform } = C;
      const platform = Capacitor.getPlatform() === 'ios' ? Platform.APPLE_APPSTORE : Platform.GOOGLE_PLAY;
      store.register([
        { id: IAP.removeAdsProductId, type: ProductType.NON_CONSUMABLE, platform },
        ...IAP.coinPacks.map((p) => ({ id: p.id, type: ProductType.CONSUMABLE, platform })),
      ]);
      store.when()
        .approved((tx) => tx.verify())
        .verified((receipt) => receipt.finish())
        .finished((tx) => {
          for (const p of tx.products) this.grant(p.id);
        });
      await store.initialize([platform]);
      if (store.get(IAP.removeAdsProductId, platform)?.owned) this.onRemoveAds();
      this.cdv = { store, platform };
      this.available = true;
    } catch (err) {
      console.warn('[iap] init failed', err);
    }
  }

  grant(productId) {
    if (productId === IAP.removeAdsProductId) this.onRemoveAds();
    const pack = IAP.coinPacks.find((p) => p.id === productId);
    if (pack) this.onCoins(pack.coins);
    Analytics.track('iap_granted', { productId });
  }

  priceOf(productId) {
    if (!this.cdv) return productId === IAP.removeAdsProductId ? '$2.99' : null;
    return this.cdv.store.get(productId, this.cdv.platform)?.pricing?.price ?? null;
  }

  async buy(productId) {
    Analytics.track('iap_start', { productId });
    if (!isNative) {
      // Browser preview: simulate a successful purchase.
      this.grant(productId);
      return true;
    }
    if (!this.cdv) return false;
    const offer = this.cdv.store.get(productId, this.cdv.platform)?.getOffer();
    if (!offer) return false;
    const err = await offer.order();
    return !err;
  }

  async restore() {
    if (!this.cdv) return false;
    await this.cdv.store.restorePurchases();
    return true;
  }
}
