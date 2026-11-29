// Lumina — game controller: screens, game flow, economy and ad placements.

import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

import { Puzzle } from './core/puzzle.js';
import { worldFor, coinsFor, MECHANICS, LEVELS_PER_WORLD, starThresholds } from './core/difficulty.js';
import { worldSummary, worldLevels, nextToPerfect } from './core/progress.js';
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
let returnTo = 'home'; // screen the in-game back button returns to
let lsWorld = 0; // world index shown in level select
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
  $('#par-cost').textContent = ECONOMY.parBoostCost;
  refreshHintCount();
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
  if (name === 'home') { refreshHome(); applyWorld(worldFor(Save.data.level)); }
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

// ── Level select ────────────────────────────────────────────────────────────

const LOCK_SVG = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const frontierWorld = () => worldFor(Save.data.level).index;

function openLevels(worldIndex = frontierWorld()) {
  lsWorld = Math.max(0, Math.min(worldIndex, frontierWorld()));
  renderLevels();
  showScreen('levels');
}

function renderLevels(dir = 0) {
  const frontier = Save.data.level;
  const world = worldFor(lsWorld * LEVELS_PER_WORLD + 1);
  applyWorld(world);
  const sum = worldSummary(Save.data.stars, lsWorld, frontier);
  $('#ls-world-name').textContent = world.name;
  $('#ls-world-num').textContent = world.number;
  $('#ls-world-stars').textContent = `${sum.earned}/${LEVELS_PER_WORLD * 3}`;
  $('#ls-total').textContent = Save.data.totalStars.toLocaleString();
  $('#ls-prev').disabled = lsWorld === 0;
  $('#ls-next').disabled = lsWorld >= frontierWorld();

  const grid = $('#ls-grid');
  grid.innerHTML = worldLevels(lsWorld).map((L) => {
    const boss = L % LEVELS_PER_WORLD === 0 ? '<span class="boss">BOSS</span>' : '';
    if (L > frontier) return `<div class="ls-cell locked" role="listitem" aria-label="Level ${L}, locked">${LOCK_SVG}${boss}</div>`;
    if (L === frontier) return `<button class="ls-cell current" data-level="${L}" role="listitem" aria-label="Level ${L}, play">${L}<span class="play">PLAY</span>${boss}</button>`;
    const st = Save.starsFor(L);
    const stars = [0, 1, 2].map((k) => `<i class="${k < st ? 'on' : ''}"></i>`).join('');
    return `<button class="ls-cell ${st === 3 ? 'perfect' : ''}" data-level="${L}" role="listitem" aria-label="Level ${L}, ${st} stars">${L}<span class="s">${stars}</span>${boss}</button>`;
  }).join('');
  grid.classList.remove('from-left');
  if (dir) {
    grid.style.animation = 'none';
    void grid.offsetWidth;
    grid.style.animation = '';
    if (dir < 0) grid.classList.add('from-left');
  }

  // Footer: point at the next level that can still earn more stars.
  const todo = nextToPerfect(Save.data.stars, frontier);
  const btn = $('#ls-perfect');
  if (todo) {
    btn.textContent = `Improve level ${todo} · ${Save.starsFor(todo)}★ → 3★`;
    btn.dataset.level = todo;
    $('#ls-hint').textContent = 'Replay any level to beat your best rating.';
  } else {
    btn.textContent = `Continue · Level ${frontier}`;
    btn.dataset.level = frontier;
    $('#ls-hint').textContent = frontier > 1 ? 'Every level perfect so far — brilliant! ✨' : 'Your first level awaits.';
  }
}

function pageLevels(delta) {
  const next = lsWorld + delta;
  if (next < 0 || next > frontierWorld()) return;
  lsWorld = next;
  sfx.click();
  Haptic.light();
  renderLevels(delta);
}

function bindLevelSwipe() {
  const wrap = $('.ls-grid-wrap');
  let x0 = null, y0 = 0;
  wrap.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; });
  wrap.addEventListener('pointerup', (e) => {
    if (x0 == null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) pageLevels(dx < 0 ? 1 : -1);
  });
}

// ── Level flow ──────────────────────────────────────────────────────────────

function startLevel(level, from = screen === 'game' ? returnTo : screen) {
  returnTo = from === 'levels' ? 'levels' : 'home';
  puzzle = new Puzzle(level);
  // Skipping only makes sense at the frontier; replays have nothing to skip to.
  $('#btn-skip').hidden = level < Save.data.level;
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
  $('#moves-label').innerHTML = limited ? 'Moves<span class="wide-only"> left</span>' : 'Moves';
  $('#moves-val').textContent = limited ? p.movesLeft : p.moves;
  $('#moves-pill').classList.toggle('low', limited && p.movesLeft <= Math.max(3, Math.ceil(p.moveLimit * 0.15)));
  const lit = Math.round((p.poweredCount / p.size) * 100);
  $('#lit-val').textContent = `${lit}%`;
  const stars = p.stars;
  $$('#live-stars i').forEach((el, k) => el.classList.toggle('off', k >= stars));
  const t = p.thresholds;
  $('#par-target').textContent = stars === 3 ? `≤ ${t.three}` : stars === 2 ? `≤ ${t.two}` : '';
  // First time a 3★ slips away, point at the raise-par option once.
  if (stars < 3 && p.moves > 0 && !p.solved && !Save.data.seenIntros.parTip) {
    Save.update((d) => { d.seenIntros.parTip = true; });
    const pill = $('#par-btn');
    pill.classList.remove('nudge'); void pill.offsetWidth; pill.classList.add('nudge');
    toast('Tip: tap the stars to raise par with coins');
  }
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
  const replay = level < Save.data.level;
  const prev = Save.starsFor(level);
  // First clears pay in full; replays pay only for the stars they add, so
  // replaying for a better rating is rewarded but can't be farmed.
  const coins = replay ? Math.max(0, coinsFor(level, stars) - coinsFor(level, prev)) : coinsFor(level, stars);

  // Persist progress immediately so quitting mid-celebration loses nothing.
  Save.update((d) => {
    d.level = Math.max(d.level, level + 1);
    d.coins += coins;
    Save.recordStars(level, stars);
  });
  Analytics.track(replay ? 'level_replay_complete' : 'level_complete', { level, stars, prev, moves: p.moves, par: p.par, hints: p.hintsUsed });

  await sleep(ROT_SETTLE);
  const dur = board.celebrate();
  sfx.win();
  Haptic.success();
  await sleep(Math.min(dur, 1600));

  $('#win-title').textContent = ['Nice!', 'Great!', 'Brilliant!'][stars - 1];
  $('#win-sub').textContent = p.config.boss ? `Boss level ${level} cleared!` : `Level ${level} complete`;
  $('#win-coins').textContent = coins;
  $('#win-reward').hidden = coins === 0;
  const best = $('#win-best');
  best.hidden = !replay;
  best.classList.toggle('muted', stars <= prev);
  best.textContent = stars > prev ? `New best! ${prev}★ → ${stars}★` : `Your best: ${prev}★${prev < 3 ? ' — fewer moves earn more stars' : ''}`;
  $('#win-retry').hidden = stars === 3;
  const dbl = $('#win-double');
  dbl.hidden = coins === 0;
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
  startLevel(done + 1);
}

function applyHint() {
  const h = puzzle.hint();
  if (!h) return false;
  for (const { index, taps } of h.tiles) {
    board.rotate([index], taps);
    board.sparkAt(index, '#ffd166', 14);
  }
  sfx.hint();
  Haptic.medium();
  Analytics.track('hint_used', { level: puzzle.level });
  refreshHud();
  if (puzzle.solved) onSolved();
  return true;
}

// ── Hints & shop ────────────────────────────────────────────────────────────

function refreshHintCount() {
  const n = Save.data.hints;
  const badge = $('#hint-count');
  badge.textContent = n > 0 ? n : '+';
  badge.classList.toggle('empty', n <= 0);
}

function addHints(n) {
  Save.update((d) => { d.hints += n; });
  refreshHintCount();
  refreshShop();
}

/** Spend one hint from the inventory on the current puzzle. */
function useHint() {
  if (!puzzle || puzzle.solved || screen !== 'game' || Save.data.hints <= 0) return false;
  if (!applyHint()) return false;
  Save.update((d) => { d.hints -= 1; });
  refreshHintCount();
  return true;
}

let shopContext = 'coins';
function openShop(context) {
  shopContext = context;
  const outOfHints = context === 'hint';
  $('#shop-title').textContent = outOfHints ? 'Out of hints' : 'Shop';
  $('#shop-sub').textContent = outOfHints
    ? 'Grab more hints — one snaps a tile into place and locks it.'
    : 'Stock up on hints. Each one snaps a tile into place and locks it.';
  refreshShop();
  openModal('m-shop');
}

function refreshShop() {
  $('#shop-hints').textContent = Save.data.hints;
  $('#shop-coins').textContent = Save.data.coins.toLocaleString();
  const base = ECONOMY.hintPacks[0].cost / ECONOMY.hintPacks[0].hints;
  $('#shop-packs').innerHTML = ECONOMY.hintPacks
    .map((p, k) => {
      const save = Math.round((1 - p.cost / (p.hints * base)) * 100);
      const tag = save > 0 ? `<span class="tag">SAVE ${save}%</span>` : '';
      return `<button class="pack" data-pack="${k}" ${Save.data.coins < p.cost ? 'disabled' : ''}>${tag}<span class="n">💡×${p.hints}</span><span class="c"><span class="coin-ico"></span>${p.cost}</span></button>`;
    })
    .join('');
  $('#shop-ad').disabled = !ads.canShowRewarded;
}

/** After getting hints from the "out of hints" prompt, use one straight away. */
function afterShopGain() {
  if (shopContext === 'hint' && screen === 'game' && puzzle && !puzzle.solved) {
    closeModal('m-shop');
    useHint();
  }
}

// ── Raise par ───────────────────────────────────────────────────────────────

function openPar() {
  if (!puzzle || puzzle.solved) return;
  const now = puzzle.thresholds;
  const next = starThresholds(puzzle.targetPar + puzzle.parStep);
  $('#par-three-from').textContent = now.three;
  $('#par-three-to').textContent = next.three;
  $('#par-two-from').textContent = now.two;
  $('#par-two-to').textContent = next.two;
  $('#par-buy').disabled = Save.data.coins < ECONOMY.parBoostCost;
  const note = $('#par-note');
  if (puzzle.moves > next.three) {
    note.hidden = false;
    note.textContent = `You've used ${puzzle.moves} moves. Restart after raising to go for 3★. The raise stays for this level.`;
  } else if (Save.data.coins < ECONOMY.parBoostCost) {
    note.hidden = false;
    note.textContent = 'Not enough coins yet. Clear levels or open the daily gift to earn more.';
  } else {
    note.hidden = true;
  }
  openModal('m-par');
}

function buyPar() {
  if (!puzzle || puzzle.solved) return;
  if (!spendCoins(ECONOMY.parBoostCost)) return toast('Not enough coins');
  const step = puzzle.raisePar();
  Analytics.track('par_raised', { level: puzzle.level, step, bonus: puzzle.parBonus });
  closeModal('m-par');
  refreshHud();
  sfx.hint();
  Haptic.medium();
  toast(`Par raised: 3★ within ${puzzle.thresholds.three} moves`);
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
  if (screen === 'game' && !open) return returnTo === 'levels' ? openLevels(worldFor(puzzle.level).index) : showScreen('home');
  if (screen === 'levels' && !open) return showScreen('home');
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

  on('#btn-play', () => startLevel(Save.data.level, 'home'));
  on('#btn-back', () => {
    if (returnTo === 'levels') openLevels(worldFor(puzzle.level).index);
    else showScreen('home');
  });
  on('#btn-levels', () => openLevels());
  on('#btn-levels-back', () => showScreen('home'));
  on('#g-title', () => { if (!busy) openLevels(worldFor(puzzle.level).index); });
  on('#ls-prev', () => pageLevels(-1));
  on('#ls-next', () => pageLevels(1));
  on('#ls-perfect', (e) => startLevel(Number(e.currentTarget.dataset.level), 'levels'));
  $('#ls-grid').addEventListener('click', (e) => {
    const cell = e.target.closest('[data-level]');
    if (!cell) return;
    sfx.unlock();
    sfx.click();
    startLevel(Number(cell.dataset.level), 'levels');
  });
  bindLevelSwipe();
  on('#win-retry', () => { closeModal('m-win'); startLevel(puzzle.level); });
  on('#win-levels', () => { closeModal('m-win'); openLevels(worldFor(puzzle.level).index); });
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
    if (puzzle.solved || busy) return;
    if (Save.data.hints > 0) useHint();
    else openShop('hint');
  });
  $$('[data-coin-pill]').forEach((el) => el.addEventListener('click', () => { sfx.unlock(); sfx.click(); openShop('coins'); }));
  $('#shop-packs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pack]');
    if (!btn) return;
    const pack = ECONOMY.hintPacks[Number(btn.dataset.pack)];
    if (!spendCoins(pack.cost)) return toast('Not enough coins');
    addHints(pack.hints);
    sfx.coin();
    Analytics.track('hints_bought', { hints: pack.hints, cost: pack.cost });
    toast(`+${pack.hints} hint${pack.hints > 1 ? 's' : ''}`);
    afterShopGain();
  });
  on('#shop-ad', async () => {
    if (!(await rewarded('hint'))) return;
    addHints(1);
    toast('+1 hint');
    afterShopGain();
  });
  on('#par-btn', openPar);
  on('#par-buy', buyPar);
  on('#btn-skip', () => { if (!puzzle.solved) { $('#skip-ad').disabled = !ads.canShowRewarded; openModal('m-skip'); } });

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
    refreshHintCount();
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
  window.__lumina = { get puzzle() { return puzzle; }, board, Save, startLevel, handleTap, refreshHud, refreshHome, refreshCoins, refreshHintCount, ads };
}
