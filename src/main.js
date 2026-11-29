// Lumina — game controller: screens, game flow, economy and ad placements.

import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

import { Puzzle } from './core/puzzle.js';
import { worldFor, coinsFor, MECHANICS, LEVELS_PER_WORLD } from './core/difficulty.js';
import { BoardRenderer } from './render/board.js';
import { Ambient } from './render/ambient.js';
import { Save } from './services/storage.js';
import { Sfx } from './services/audio.js';
import { Haptic } from './services/haptics.js';
import { AdManager } from './services/ads.js';
import { Store } from './services/iap.js';
import { Analytics } from './services/analytics.js';
import { AD_RULES, ECONOMY, IAP, APP } from './config.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sfx = new Sfx();
const ambient = new Ambient($('#ambient'));
const board = new BoardRenderer($('#board'), { onTap: handleTap });

let puzzle = null;
let screen = 'home';
let busy = false; // an ad or transition is in progress
const ROT_SETTLE = 180; // let the last tile finish turning before the win wave

const ads = new AdManager({
  save: Save,
  onBannerHeight: (h) => {
    document.documentElement.style.setProperty('--banner-h', `${Math.round(h)}px`);
    requestAnimationFrame(() => board.resize());
  },
  onAdOpen: () => { busy = true; sfx.ctx?.suspend(); },
  onAdClose: () => { busy = false; if (Save.data.sound) sfx.ctx?.resume(); },
});

const store = new Store({
  onRemoveAds: () => {
    if (Save.data.adsRemoved) return;
    Save.update((d) => { d.adsRemoved = true; });
    ads.onAdsRemoved();
    refreshNoAdsButtons();
    toast('Ads removed — thank you! ✨');
  },
  onCoins: (n) => addCoins(n),
});

// ── Boot ────────────────────────────────────────────────────────────────────

async function boot() {
  await Save.load();
  sfx.enabled = Save.data.sound;
  Haptic.enabled = Save.data.haptics;
  applyWorld(worldFor(Save.data.level));
  refreshHome();
  refreshCoins(false);
  refreshNoAdsButtons();
  $('#set-version').textContent = `${APP.name} v${APP.version}`;
  $('#hint-cost').textContent = ECONOMY.hintCost;
  $('#fail-cost').textContent = ECONOMY.extraMovesCost;

  bindUi();
  requestAnimationFrame(loop);

  if (Capacitor.isNativePlatform()) {
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    if (Capacitor.getPlatform() === 'android') StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
    App.addListener('backButton', onBackButton);
    App.addListener('appStateChange', ({ isActive }) => { if (isActive) refreshHome(); });
    SplashScreen.hide().catch(() => {});
  }

  await ads.init();
  await store.init();
  $('#set-privacy').hidden = !ads.privacyOptionsRequired;
  maybeShowBanner();
}

// ── Render loop ─────────────────────────────────────────────────────────────

let last = performance.now();
let paused = false;
function loop(now) {
  const dt = Math.min(50, now - last);
  last = now;
  if (!paused) {
    ambient.frame(now, dt);
    if (screen === 'game') board.frame(now, dt);
  }
  requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => { paused = document.hidden; last = performance.now(); });
window.addEventListener('resize', () => { ambient.resize(); board.resize(); });

// ── Screens & theming ───────────────────────────────────────────────────────

function applyWorld(world) {
  const root = document.documentElement.style;
  root.setProperty('--accent', world.accent);
  root.setProperty('--accent2', world.accent2);
  document.querySelector('meta[name=theme-color]').setAttribute('content', world.bg[0]);
  ambient.setWorld(world);
}

function showScreen(name) {
  screen = name;
  $$('.screen').forEach((el) => el.classList.toggle('active', el.id === name));
  if (name === 'home') refreshHome();
  maybeShowBanner();
}

function maybeShowBanner() {
  if (Save.data.level >= AD_RULES.bannerFirstLevel) ads.showBanner();
}

function refreshHome() {
  const d = Save.data;
  const world = worldFor(d.level);
  $('#home-level').textContent = d.level;
  $('#home-world').textContent = world.name;
  $('#home-world-num').textContent = world.number;
  $('#home-world-bar').style.width = `${(((d.level - 1) % LEVELS_PER_WORLD) / LEVELS_PER_WORLD) * 100}%`;
  $('#home-stars').textContent = d.totalStars;
  $('#home-best').textContent = d.level;
  $('#daily-dot').classList.toggle('on', canClaimDaily());
}

function refreshCoins(bump = true) {
  $$('[data-coin-pill]').forEach((el) => {
    el.querySelector('.coin-val').textContent = Save.data.coins.toLocaleString();
    if (bump) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  });
}

function addCoins(n) {
  Save.update((d) => { d.coins += n; });
  refreshCoins();
  sfx.coin();
}

function spendCoins(n) {
  if (Save.data.coins < n) return false;
  Save.update((d) => { d.coins -= n; });
  refreshCoins();
  return true;
}

function refreshNoAdsButtons() {
  const removed = Save.data.adsRemoved;
  $('#btn-noads').hidden = removed;
  $('#set-noads').hidden = removed;
  const price = store.priceOf(IAP.removeAdsProductId);
  if (price) $('#noads-price').textContent = price;
}

let toastTimer = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// ── Modals ──────────────────────────────────────────────────────────────────

function openModal(id) {
  $(`#${id}`).hidden = false;
  board.inputEnabled = false;
}

function closeModal(id) {
  $(`#${id}`).hidden = true;
  if (!$$('.modal').some((m) => !m.hidden) && puzzle && !puzzle.solved) board.inputEnabled = true;
}

function openModalId() {
  return $$('.modal').find((m) => !m.hidden)?.id;
}

// ── Level flow ──────────────────────────────────────────────────────────────

function startLevel(level) {
  puzzle = new Puzzle(level);
  const world = worldFor(level);
  applyWorld(world);
  $('#g-level').textContent = level;
  const wEl = $('#g-world');
  wEl.textContent = puzzle.config.boss ? `★ Boss · ${world.name}` : world.name;
  wEl.classList.toggle('boss', puzzle.config.boss);
  showScreen('game');
  requestAnimationFrame(() => {
    board.setPuzzle(puzzle, world);
    board.inputEnabled = true;
  });
  refreshHud();
  showIntro(level);
  Analytics.track('level_start', { level, cols: puzzle.cols, rows: puzzle.rows, par: puzzle.par });
}

function restartLevel() {
  puzzle.reset();
  board.setPuzzle(puzzle, worldFor(puzzle.level));
  board.inputEnabled = true;
  refreshHud();
}

function refreshHud() {
  const p = puzzle;
  const limited = p.moveLimit != null;
  $('#moves-label').textContent = limited ? 'Moves left' : 'Moves';
  $('#moves-val').textContent = limited ? p.movesLeft : p.moves;
  $('#moves-pill').classList.toggle('low', limited && p.movesLeft <= Math.max(3, Math.ceil(p.moveLimit * 0.15)));
  const lit = Math.round((p.poweredCount / p.size) * 100);
  $('#lit-val').textContent = `${lit}%`;
  const stars = p.stars;
  $$('#live-stars i').forEach((el, k) => el.classList.toggle('off', k >= stars));
}

let introTimer = 0;
function showIntro(level) {
  const intros = {
    1: 'Tap tiles to rotate them.<br>Light up <b>every node</b> from the core.',
    [MECHANICS.moveLimit]: 'New: <b>move limit</b>. Fewer moves earn more stars.',
    [MECHANICS.fog]: 'New: <b>fog tiles</b>. They reveal themselves when light points at them.',
    [MECHANICS.links]: 'New: <b>linked tiles</b>. Tiles with matching rings rotate together.',
  };
  let html = null;
  if (intros[level] && !Save.data.seenIntros[level]) {
    html = intros[level];
    Save.update((d) => { d.seenIntros[level] = true; });
  } else if (puzzle.config.boss) {
    html = '<b>Boss level!</b> Bigger board, bonus coins.';
  }
  const el = $('#intro-toast');
  clearTimeout(introTimer);
  if (!html) { el.hidden = true; return; }
  el.innerHTML = html;
  el.hidden = false;
  introTimer = setTimeout(() => { el.hidden = true; }, level === 1 ? 7000 : 4500);
}

function handleTap(i) {
  if (busy || !puzzle || puzzle.solved) return;
  sfx.unlock();
  if (puzzle.tiles[i].locked) {
    sfx.blocked();
    return;
  }
  const res = puzzle.tap(i);
  if (!res) return;
  board.rotate(res.rotated, 1, i);
  sfx.tap();
  Haptic.light();
  if (res.newlyPowered > 0) {
    sfx.connect(Math.floor((puzzle.poweredCount / puzzle.size) * 14));
    for (const k of res.rotated) if (puzzle.powered[k]) board.sparkAt(k, worldFor(puzzle.level).accent, 4);
  }
  if (puzzle.level === 1 && puzzle.moves >= 3) $('#intro-toast').hidden = true;
  refreshHud();
  if (puzzle.solved) onSolved();
  else if (puzzle.outOfMoves) onOutOfMoves();
}

async function onSolved() {
  const p = puzzle;
  const level = p.level;
  board.inputEnabled = false;
  $('#intro-toast').hidden = true;
  const stars = p.stars;
  const coins = coinsFor(level, stars);

  // Persist progress immediately so quitting mid-celebration loses nothing.
  Save.update((d) => {
    d.level = Math.max(d.level, level + 1);
    d.coins += coins;
    Save.recordStars(level, stars);
  });
  Analytics.track('level_complete', { level, stars, moves: p.moves, par: p.par, hints: p.hintsUsed });

  await sleep(ROT_SETTLE);
  const dur = board.celebrate();
  sfx.win();
  Haptic.success();
  await sleep(Math.min(dur, 1600));

  $('#win-title').textContent = ['Nice!', 'Great!', 'Brilliant!'][stars - 1];
  $('#win-sub').textContent = p.config.boss ? `Boss level ${level} cleared!` : `Level ${level} complete`;
  $('#win-coins').textContent = coins;
  const dbl = $('#win-double');
  dbl.disabled = !ads.canShowRewarded;
  dbl.innerHTML = '<span class="ad-badge">AD</span> Double coins';
  dbl.dataset.coins = coins;
  $$('#win-stars i').forEach((el) => el.classList.remove('on'));
  openModal('m-win');
  refreshCoins();
  $$('#win-stars i').forEach((el, k) => {
    if (k < stars) setTimeout(() => { el.classList.add('on'); sfx.tone?.(880 + k * 220, 0.25, { vol: 0.06 }); Haptic.light(); }, 250 + k * 220);
  });
  maybeShowBanner();
}

async function onOutOfMoves() {
  board.inputEnabled = false;
  await sleep(450);
  sfx.fail();
  Haptic.warning();
  Analytics.track('level_fail', { level: puzzle.level, lit: puzzle.poweredCount / puzzle.size });
  const n = extraMovesAmount();
  $$('.fail-n').forEach((el) => { el.textContent = n; });
  $('#fail-lit').textContent = `${Math.round((puzzle.poweredCount / puzzle.size) * 100)}%`;
  $('#fail-ad').disabled = !ads.canShowRewarded;
  openModal('m-fail');
}

function extraMovesAmount() {
  return Math.max(ECONOMY.extraMovesMin, Math.ceil(puzzle.par * 0.25));
}

async function nextLevel() {
  if (busy) return;
  closeModal('m-win');
  const done = puzzle.level;
  await ads.onLevelComplete(done);
  startLevel(Save.data.level);
}

function applyHint() {
  const h = puzzle.hint();
  if (!h) return;
  for (const { index, taps } of h.tiles) {
    board.rotate([index], taps);
    board.sparkAt(index, '#ffd166', 14);
  }
  sfx.hint();
  Haptic.medium();
  Analytics.track('hint_used', { level: puzzle.level });
  refreshHud();
  if (puzzle.solved) onSolved();
}

// ── Daily gift ──────────────────────────────────────────────────────────────

const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
function canClaimDaily() {
  return Save.data.daily.last !== dayKey();
}
function nextStreak() {
  const { last, streak } = Save.data.daily;
  const y = new Date();
  y.setDate(y.getDate() - 1);
  return last === dayKey(y) ? streak + 1 : 1;
}
function dailyAmount(streak) {
  const list = ECONOMY.dailyRewards;
  return list[(streak - 1) % list.length];
}

function openDaily() {
  const claimable = canClaimDaily();
  const streak = claimable ? nextStreak() : Save.data.daily.streak;
  const todayIdx = (streak - 1) % 7;
  $('#daily-grid').innerHTML = ECONOMY.dailyRewards
    .map((amt, k) => {
      const cls = k < todayIdx || (!claimable && k === todayIdx) ? 'done' : k === todayIdx ? 'today' : '';
      return `<div class="daily-day ${cls}">Day ${k + 1}<b><span class="coin-ico"></span> ${amt}</b></div>`;
    })
    .join('');
  $('#daily-claim').disabled = !claimable;
  $('#daily-double').disabled = !claimable || !ads.canShowRewarded;
  $('#daily-claim').textContent = claimable ? `Claim ${dailyAmount(streak)}` : 'Come back tomorrow';
  openModal('m-daily');
}

function claimDaily(multiplier) {
  const streak = nextStreak();
  const amount = dailyAmount(streak) * multiplier;
  Save.update((d) => { d.daily = { last: dayKey(), streak }; });
  addCoins(amount);
  toast(`+${amount} coins · Day ${streak} streak`);
  closeModal('m-daily');
  refreshHome();
}

// ── Android back button ─────────────────────────────────────────────────────

function onBackButton() {
  const open = openModalId();
  if (open && open !== 'm-win' && open !== 'm-fail') return closeModal(open);
  if (screen === 'game' && !open) return showScreen('home');
  if (screen === 'home' && !open) App.minimizeApp();
}

// ── UI bindings ─────────────────────────────────────────────────────────────

async function rewarded(placement) {
  if (busy) return false;
  const ok = await ads.showRewarded(placement);
  if (!ok) toast('No reward — the video didn’t finish');
  return ok;
}

function bindUi() {
  const on = (sel, fn) => $(sel).addEventListener('click', (e) => { sfx.unlock(); fn(e); });
  document.addEventListener('pointerdown', () => sfx.unlock(), { once: true });
  $$('.btn, .icon-btn, .tool').forEach((b) => b.addEventListener('click', () => sfx.click()));
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.closest('.modal').id)));

  on('#btn-play', () => startLevel(Save.data.level));
  on('#btn-back', () => showScreen('home'));
  on('#btn-settings', () => {
    $('#set-sound').checked = Save.data.sound;
    $('#set-haptics').checked = Save.data.haptics;
    $('#set-reset').textContent = 'Reset progress';
    openModal('m-settings');
  });
  on('#btn-daily', openDaily);
  on('#btn-noads', () => openModal('m-noads'));
  on('#set-noads', () => { closeModal('m-settings'); openModal('m-noads'); });

  on('#btn-restart', () => { if (!puzzle.solved) restartLevel(); });
  on('#btn-hint', () => {
    if (puzzle.solved) return;
    $('#hint-coins').disabled = Save.data.coins < ECONOMY.hintCost;
    $('#hint-ad').disabled = !ads.canShowRewarded;
    openModal('m-hint');
  });
  on('#btn-skip', () => { if (!puzzle.solved) { $('#skip-ad').disabled = !ads.canShowRewarded; openModal('m-skip'); } });

  on('#hint-coins', () => {
    if (!spendCoins(ECONOMY.hintCost)) return toast('Not enough coins');
    closeModal('m-hint');
    applyHint();
  });
  on('#hint-ad', async () => {
    if (await rewarded('hint')) { closeModal('m-hint'); applyHint(); }
  });
  on('#skip-ad', async () => {
    if (!(await rewarded('skip'))) return;
    closeModal('m-skip');
    Analytics.track('level_skip', { level: puzzle.level });
    Save.update((d) => { d.level = Math.max(d.level, puzzle.level + 1); });
    startLevel(Save.data.level);
  });

  on('#win-next', nextLevel);
  on('#win-double', async (e) => {
    const btn = e.currentTarget;
    const coins = Number(btn.dataset.coins || 0);
    if (await rewarded('double_coins')) {
      addCoins(coins);
      $('#win-coins').textContent = coins * 2;
      btn.disabled = true;
      btn.textContent = 'Doubled! ✓';
    }
  });

  on('#fail-ad', async () => {
    if (!(await rewarded('extra_moves'))) return;
    puzzle.addMoves(extraMovesAmount());
    closeModal('m-fail');
    refreshHud();
  });
  on('#fail-coins', () => {
    if (!spendCoins(ECONOMY.extraMovesCost)) return toast('Not enough coins');
    puzzle.addMoves(extraMovesAmount());
    closeModal('m-fail');
    refreshHud();
  });
  on('#fail-retry', () => { closeModal('m-fail'); restartLevel(); });

  on('#daily-claim', () => claimDaily(1));
  on('#daily-double', async () => { if (await rewarded('daily_double')) claimDaily(2); });

  on('#noads-buy', async () => {
    const ok = await store.buy(IAP.removeAdsProductId);
    if (ok) closeModal('m-noads');
    else if (!store.available) toast('Store unavailable right now');
  });
  on('#set-restore', async () => {
    toast((await store.restore()) ? 'Purchases restored' : 'Store unavailable right now');
  });
  on('#set-privacy', () => ads.showPrivacyOptions());
  on('#set-reset', (e) => {
    const btn = e.currentTarget;
    if (btn.dataset.armed !== '1') {
      btn.dataset.armed = '1';
      btn.textContent = 'Tap again to confirm';
      setTimeout(() => { btn.dataset.armed = ''; btn.textContent = 'Reset progress'; }, 3000);
      return;
    }
    btn.dataset.armed = '';
    Save.reset();
    refreshHome();
    refreshCoins();
    applyWorld(worldFor(1));
    closeModal('m-settings');
    toast('Progress reset');
  });

  $('#set-sound').addEventListener('change', (e) => {
    Save.update((d) => { d.sound = e.target.checked; });
    sfx.enabled = Save.data.sound;
  });
  $('#set-haptics').addEventListener('change', (e) => {
    Save.update((d) => { d.haptics = e.target.checked; });
    Haptic.enabled = Save.data.haptics;
    Haptic.light();
  });
}

boot();

// Dev-only hook for automated play-testing (stripped from production builds).
if (import.meta.env.DEV) {
  window.__lumina = { get puzzle() { return puzzle; }, board, Save, startLevel, handleTap, refreshHud, refreshHome, refreshCoins, ads };
}
