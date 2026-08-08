/* YT Clipmaker frontend ------------------------------------------------ */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const state = {
  player: null,
  ready: false,
  playing: false,
  video: null,          // { id, title, duration, fps, heights, chapters, ... }
  fps: 30,
  duration: 0,
  current: 0,
  inPoint: 0,
  outPoint: 0,
  view: { start: 0, end: 0 },   // visible slice of the timeline
  loop: false,
  muted: false,
  settings: null,
  segments: [],
  containers: {},
  dragging: null,
};

/* ------------------------------------------------------------ time helpers */

function fmtTC(sec, withMs = true) {
  sec = Math.max(0, sec || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  const base = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return withMs ? `${base}.${String(ms).padStart(3, '0')}` : base;
}

function fmtShort(sec) {
  sec = Math.max(0, sec || 0);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(3).padStart(6, '0')}`;
}

function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Accepts "83", "1:23", "1:23.5", "00:01:23.500", "1m23s" */
function parseTC(text) {
  if (!text) return null;
  const t = String(text).trim().replace(',', '.');
  const compact = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?$/i);
  if (compact && (compact[1] || compact[2] || compact[3])) {
    return (+compact[1] || 0) * 3600 + (+compact[2] || 0) * 60 + (+compact[3] || 0);
  }
  const parts = t.split(':').map((p) => parseFloat(p));
  if (parts.some((p) => isNaN(p))) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* ------------------------------------------------------------ themes */

const THEMES = [
  { id: 'orange-dark',  labelKey: 'theme.orangeDark',  dots: ['#ff7a35', '#101319'] },
  { id: 'orange-light', labelKey: 'theme.orangeLight', dots: ['#d95c0c', '#ffffff'] },
  { id: 'green-dark',   labelKey: 'theme.greenDark',   dots: ['#1bd96a', '#1e2026'] },
  { id: 'green-light',  labelKey: 'theme.greenLight',  dots: ['#009f52', '#ffffff'] },
];

function applyTheme(id) {
  const theme = THEMES.some((th) => th.id === id) ? id : 'orange-dark';
  document.documentElement.dataset.theme = theme;
  renderThemePicker();
}

function renderThemePicker() {
  const grid = $('#theme-grid');
  if (!grid) return;
  const active = document.documentElement.dataset.theme;
  grid.innerHTML = '';

  for (const theme of THEMES) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'theme-card' + (theme.id === active ? ' active' : '');
    card.innerHTML = `<span class="theme-dots">
        <i style="background:${theme.dots[0]}"></i><i style="background:${theme.dots[1]}"></i>
      </span><span></span>`;
    card.lastElementChild.textContent = t(theme.labelKey);
    card.addEventListener('click', () => {
      applyTheme(theme.id);
      saveSettings({ theme: theme.id }, true);
      toast(t('toast.themeChanged'), 'ok');
    });
    grid.appendChild(card);
  }
}

/* ------------------------------------------------------------ undo / redo

   One snapshot per edit: the in/out points plus the segment list. View and
   zoom deliberately stay out of it - undoing a zoom would be noise.        */

const editHistory = { stack: [], index: -1, muted: false };

const snapshot = () => ({
  in: state.inPoint,
  out: state.outPoint,
  segments: state.segments.map((s) => ({ ...s })),
});

function resetHistory() {
  editHistory.stack = [{ ...snapshot(), labelKey: null }];
  editHistory.index = 0;
  updateHistoryButtons();
}

function pushHistory(labelKey) {
  if (editHistory.muted) return;
  editHistory.stack = editHistory.stack.slice(0, editHistory.index + 1);
  editHistory.stack.push({ ...snapshot(), labelKey });
  if (editHistory.stack.length > 100) editHistory.stack.shift();
  editHistory.index = editHistory.stack.length - 1;
  updateHistoryButtons();
}

function applySnapshot(snap) {
  editHistory.muted = true;
  state.inPoint = snap.in;
  state.outPoint = snap.out;
  state.segments = snap.segments.map((s) => ({ ...s }));
  syncInOutUI();
  renderSegments();
  editHistory.muted = false;
  updateHistoryButtons();
}

function undo() {
  if (editHistory.index <= 0) return toast(t('toast.undoEmpty'));
  const undone = editHistory.stack[editHistory.index].labelKey;
  editHistory.index--;
  applySnapshot(editHistory.stack[editHistory.index]);
  toast(t('toast.undo', { what: undone ? t(undone) : '—' }));
}

function redo() {
  if (editHistory.index >= editHistory.stack.length - 1) return toast(t('toast.redoEmpty'));
  editHistory.index++;
  const snap = editHistory.stack[editHistory.index];
  applySnapshot(snap);
  toast(t('toast.redo', { what: snap.labelKey ? t(snap.labelKey) : '—' }));
}

function updateHistoryButtons() {
  $('#undo-btn').disabled = editHistory.index <= 0;
  $('#redo-btn').disabled = editHistory.index >= editHistory.stack.length - 1;
}

/* ------------------------------------------------------------ toasts / api */

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .3s, transform .3s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 320);
  }, kind === 'error' ? 6000 : 2600);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
  return data;
}

/* ------------------------------------------------------------ combo box with favourites */

class Combo {
  constructor(rootSel, { favKey, onChange }) {
    this.root = $(rootSel);
    this.favKey = favKey;
    this.onChange = onChange;
    this.options = [];
    this.value = null;

    this.root.innerHTML = `
      <button type="button" class="combo-btn">
        <span class="combo-value"></span>
        <span class="combo-fav hidden">★</span>
        <span class="combo-caret">▼</span>
      </button>
      <div class="combo-menu hidden"></div>`;

    this.btn = this.root.querySelector('.combo-btn');
    this.menu = this.root.querySelector('.combo-menu');
    this.valueEl = this.root.querySelector('.combo-value');
    this.favEl = this.root.querySelector('.combo-fav');

    this.btn.addEventListener('click', () => this.toggle());
    document.addEventListener('pointerdown', (e) => {
      if (!this.root.contains(e.target)) this.close();
    });
  }

  get favs() {
    return (state.settings?.[this.favKey] || []).map(String);
  }

  toggle() { this.root.classList.contains('open') ? this.close() : this.open(); }
  open() { this.root.classList.add('open'); this.menu.classList.remove('hidden'); }
  close() { this.root.classList.remove('open'); this.menu.classList.add('hidden'); }

  setOptions(options, keepValue = true) {
    this.options = options;
    if (!keepValue || !options.some((o) => String(o.value) === String(this.value))) {
      this.value = options[0]?.value ?? null;
    }
    this.render();
  }

  setValue(value, notify = false) {
    this.value = value;
    this.render();
    if (notify) this.onChange?.(value);
  }

  toggleFav(value) {
    const favs = this.favs;
    const idx = favs.indexOf(String(value));
    idx >= 0 ? favs.splice(idx, 1) : favs.push(String(value));
    const stored = this.favKey === 'fav_resolutions' ? favs.map(Number) : favs;
    saveSettings({ [this.favKey]: stored }, true);
    this.render();
  }

  render() {
    const favs = this.favs;
    const isFav = (o) => favs.includes(String(o.value));
    const current = this.options.find((o) => String(o.value) === String(this.value));

    this.valueEl.textContent = current?.label ?? '—';
    this.favEl.classList.toggle('hidden', !current || !isFav(current));

    const starred = this.options.filter(isFav);
    const rest = this.options.filter((o) => !isFav(o));
    this.menu.innerHTML = '';

    const addGroup = (labelKey, items) => {
      if (!items.length) return;
      if (starred.length && rest.length) {
        const g = document.createElement('div');
        g.className = 'combo-group';
        g.textContent = t(labelKey);
        this.menu.appendChild(g);
      }
      for (const opt of items) this.menu.appendChild(this.renderItem(opt, isFav(opt)));
    };

    addGroup('combo.favs', starred);
    if (starred.length && rest.length) {
      const sep = document.createElement('div');
      sep.className = 'combo-sep';
      this.menu.appendChild(sep);
    }
    addGroup('combo.others', rest);
  }

  renderItem(opt, fav) {
    const row = document.createElement('div');
    row.className = 'combo-item' + (String(opt.value) === String(this.value) ? ' selected' : '');
    row.innerHTML = `<span class="combo-label"></span>
      <button class="combo-star${fav ? ' is-fav' : ''}" title="${fav ? t('combo.unstar') : t('combo.star')}">${fav ? '★' : '☆'}</button>`;
    row.querySelector('.combo-label').textContent = opt.label;

    row.addEventListener('click', (e) => {
      if (e.target.closest('.combo-star')) return;
      this.setValue(opt.value, true);
      this.close();
    });
    row.querySelector('.combo-star').addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleFav(opt.value);
    });
    return row;
  }
}

let comboRes, comboFmt;

/* ------------------------------------------------------------ settings */

async function loadSettings() {
  const s = await api('/api/settings');
  state.settings = s;
  state.containers = s.containers;
  setLang(s.language || 'en');
  applyTheme(s.theme || 'orange-dark');

  $('#set-language').value = s.language || 'en';
  $('#set-resolution').value = String(s.resolution);
  $('#set-output').value = s.output_dir;
  $('#set-h264').checked = s.prefer_h264;
  $('#set-keyframes').checked = s.force_keyframes;
  $('#set-restrict').checked = s.restrict_filenames;
  $('#set-frames').checked = s.show_frames;
  $('#set-fragments').value = s.concurrent_fragments;
  $('#frag-value').textContent = s.concurrent_fragments;
  $('#volume').value = s.volume;

  const defaults = $('#set-container');
  defaults.innerHTML = '';
  for (const key of Object.keys(s.containers)) defaults.appendChild(new Option(containerLabel(key), key));
  defaults.value = s.container;

  comboFmt.setOptions(Object.keys(s.containers).map((k) => ({ value: k, label: containerLabel(k) })), false);
  comboFmt.setValue(s.container);
  fillResolutions(state.video?.heights);
  updateContainerHint();
}

function containerLabel(key) {
  const localized = t(`fmt.${key}`);
  return localized === `fmt.${key}` ? (state.containers[key] || key) : localized;
}

let saveTimer = null;
function saveSettings(patch, immediate = false) {
  Object.assign(state.settings, patch);
  const run = () => api('/api/settings', { method: 'POST', body: JSON.stringify(patch) }).catch(() => {});
  if (immediate) return run();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(run, 400);
}

function fillResolutions(heights) {
  const wanted = Number(comboRes.value) || state.settings?.resolution || 1080;
  const list = heights?.length ? heights : [2160, 1440, 1080, 720, 480, 360];
  comboRes.setOptions(list.map((h) => ({
    value: h,
    label: h >= 2160 ? `${h}p (4K)` : h >= 1440 ? `${h}p (2K)` : `${h}p`,
  })), false);

  const pick = list.includes(wanted) ? wanted : list.find((h) => h <= wanted) ?? list[list.length - 1];
  comboRes.setValue(pick);
  if (heights?.length && pick !== wanted) toast(t('toast.resFallback', { wanted, pick }));
}

function updateContainerHint() {
  $('#container-hint').textContent = t(`hint.${comboFmt.value}`);
}

/* ------------------------------------------------------------ YouTube player */

let ytApiReady = false;
const pendingLoads = [];
window.onYouTubeIframeAPIReady = () => {
  ytApiReady = true;
  while (pendingLoads.length) pendingLoads.shift()();
};

function createPlayer(videoId) {
  if (!ytApiReady) return pendingLoads.push(() => createPlayer(videoId));
  if (state.player) return state.player.loadVideoById(videoId);

  state.player = new YT.Player('player', {
    videoId,
    playerVars: {
      controls: 0, disablekb: 1, modestbranding: 1, rel: 0,
      iv_load_policy: 3, playsinline: 1, fs: 0,
    },
    events: {
      onReady: (e) => {
        state.ready = true;
        e.target.setVolume((state.settings?.volume ?? 0.85) * 100);
        tick();
      },
      onStateChange: (e) => {
        state.playing = e.data === YT.PlayerState.PLAYING;
        $('#play-btn').textContent = state.playing ? '❚❚' : '▶';
      },
      onError: () => toast(t('toast.embedError'), 'error'),
    },
  });
}

/* ------------------------------------------------------------ load video */

async function loadVideo(url) {
  const btn = $('#load-btn');
  btn.disabled = true;
  btn.textContent = t('btn.loading');
  try {
    const info = await api('/api/info', { method: 'POST', body: JSON.stringify({ url }) });
    state.video = info;
    state.duration = info.duration;
    state.fps = info.fps || 30;
    state.current = 0;
    state.inPoint = 0;
    state.outPoint = info.duration;
    state.view = { start: 0, end: info.duration };

    $('#empty-state').classList.add('hidden');
    $('#meta-title').textContent = info.title;
    $('#meta-sub').textContent = info.uploader || '';
    if (info.thumbnail) {
      $('#meta-thumb').src = info.thumbnail;
      $('#meta-thumb').classList.remove('hidden');
    }
    renderBadges();
    fillResolutions(info.heights);
    createPlayer(info.id);
    renderChapters();
    syncInOutUI();
    $('#export-btn').disabled = false;
    $('#queue-btn').disabled = false;
    resetHistory();
    $('#url-input').blur();
    state.settings.recents = [
      { id: info.id, title: info.title, duration: info.duration, thumb: info.thumbnail },
      ...(state.settings.recents || []).filter((r) => r.id !== info.id),
    ].slice(0, 12);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = t('btn.load');
  }
}

function renderBadges() {
  const info = state.video;
  if (!info) return;
  $('#meta-badges').innerHTML = [
    `<span class="chip chip-quiet">${fmtClock(info.duration)}</span>`,
    `<span class="chip chip-quiet">${info.fps} fps</span>`,
    `<span class="chip chip-quiet">max ${info.heights[0] || '?'}p</span>`,
    info.chapters.length
      ? `<span class="chip chip-quiet">${t('side.chapters', { n: info.chapters.length })}</span>`
      : '',
  ].join('');
}

/* ------------------------------------------------------------ playback */

function seek(t2, allowAhead = true) {
  if (!state.ready) return;
  const target = clamp(t2, 0, state.duration);
  state.player.seekTo(target, allowAhead);
  state.current = target;
  renderPlayhead();
}

function togglePlay() {
  if (!state.ready) return;
  state.playing ? state.player.pauseVideo() : state.player.playVideo();
}

function stepFrames(n) {
  if (!state.ready) return;
  state.player.pauseVideo();
  seek(state.current + n / state.fps);
}

const nudge = (seconds) => seek(state.current + seconds);

function tick() {
  if (state.ready && state.player.getCurrentTime) {
    state.current = state.player.getCurrentTime() || 0;
    if (state.loop && state.playing && state.current >= state.outPoint - 0.03) seek(state.inPoint);

    // keep the playhead inside the visible slice while playing
    if (state.playing && (state.current < state.view.start || state.current > state.view.end)) {
      const span = viewSpan();
      setView(state.current - span * 0.25, state.current + span * 0.75);
    }
    renderPlayhead();
  }
  requestAnimationFrame(tick);
}

/* ------------------------------------------------------------ view / zoom */

const viewSpan = () => Math.max(0.001, state.view.end - state.view.start);
const tToPct = (t2) => ((t2 - state.view.start) / viewSpan()) * 100;
const pctToT = (p) => state.view.start + (p / 100) * viewSpan();
const minSpan = () => Math.min(state.duration || 1, Math.max(0.25, 10 / state.fps));

function setView(start, end) {
  const dur = state.duration || 1;
  const span = clamp(end - start, minSpan(), dur);
  const s = clamp(start, 0, Math.max(0, dur - span));
  state.view = { start: s, end: s + span };
  renderTimeline();
}

function zoomAt(factor, anchor) {
  const span = viewSpan();
  const newSpan = clamp(span / factor, minSpan(), state.duration || 1);
  const frac = clamp((anchor - state.view.start) / span, 0, 1);
  setView(anchor - frac * newSpan, anchor - frac * newSpan + newSpan);
}

function zoomToSelection() {
  if (!state.duration) return;
  const pad = Math.max((state.outPoint - state.inPoint) * 0.12, 0.3);
  setView(state.inPoint - pad, state.outPoint + pad);
}

const fitAll = () => setView(0, state.duration || 1);

/* ------------------------------------------------------------ rendering */

function renderPlayhead() {
  const p = tToPct(state.current);
  const head = $('#tl-playhead');
  const visible = p >= -1 && p <= 101;
  head.classList.toggle('hidden', !visible);
  if (visible) {
    head.style.left = p + '%';
    $('#playhead-flag').textContent = fmtTC(state.current, false);
  }

  const played = clamp(tToPct(state.current), 0, 100);
  $('#tl-played').style.width = played + '%';
  $('#tc-current').textContent = fmtTC(state.current);
  $('#tc-frame').textContent = 'F ' + Math.round(state.current * state.fps);
  $('#tc-frame').classList.toggle('hidden', !state.settings?.show_frames);
  $('#mm-playhead').style.left = (state.duration ? (state.current / state.duration) * 100 : 0) + '%';

  if (state.ready && state.player.getVideoLoadedFraction) {
    const frac = state.player.getVideoLoadedFraction();
    $('#tl-buffer').style.width = clamp(tToPct(frac * state.duration), 0, 100) + '%';
  }
}

function renderTimeline() {
  const a = tToPct(state.inPoint);
  const b = tToPct(state.outPoint);
  const left = clamp(a, 0, 100);
  const right = clamp(b, 0, 100);
  const sel = $('#tl-selection');
  sel.style.left = left + '%';
  sel.style.width = Math.max(0, right - left) + '%';
  sel.style.borderLeftWidth = a >= 0 ? '2px' : '0';
  sel.style.borderRightWidth = b <= 100 ? '2px' : '0';

  const hIn = $('#handle-in');
  const hOut = $('#handle-out');
  hIn.style.left = a + '%';
  hOut.style.left = b + '%';
  hIn.classList.toggle('off-view', a < 0 || a > 100);
  hOut.classList.toggle('off-view', b < 0 || b > 100);

  renderChapters();
  renderRuler();
  renderMinimap();
  renderPlayhead();

  const zoom = (state.duration || 1) / viewSpan();
  $('#zoom-level').textContent = zoom.toFixed(1) + '×';
  $('#zoom-out').disabled = zoom <= 1.001;
}

function renderChapters() {
  const box = $('#tl-chapters');
  box.innerHTML = '';
  for (const ch of state.video?.chapters || []) {
    if (!ch.start) continue;
    const p = tToPct(ch.start);
    if (p < 0 || p > 100) continue;
    const i = document.createElement('i');
    i.style.left = p + '%';
    i.title = ch.title;
    box.appendChild(i);
  }
}

function niceStep(span) {
  const steps = [0.04, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  const ideal = span / 7;
  return steps.find((s) => s >= ideal) ?? 3600;
}

function renderRuler() {
  const ruler = $('#tl-ruler');
  ruler.innerHTML = '';
  if (!state.duration) return;

  const span = viewSpan();
  const step = niceStep(span);
  const first = Math.ceil(state.view.start / step) * step;

  for (let time = first; time <= state.view.end + 1e-6; time += step) {
    const p = tToPct(time);
    if (p < -0.5 || p > 100.5) continue;
    const el = document.createElement('i');
    el.style.left = clamp(p, 0, 100) + '%';
    el.textContent = step < 1 ? fmtTC(time).slice(3) : fmtClock(time);
    if (p < 4) el.style.transform = 'translateX(0)';
    if (p > 96) el.style.transform = 'translateX(-100%)';
    ruler.appendChild(el);
  }
}

function renderMinimap() {
  const dur = state.duration || 1;
  const toPct = (v) => clamp((v / dur) * 100, 0, 100);
  $('#mm-selection').style.left = toPct(state.inPoint) + '%';
  $('#mm-selection').style.width = Math.max(0.4, toPct(state.outPoint) - toPct(state.inPoint)) + '%';
  $('#mm-window').style.left = toPct(state.view.start) + '%';
  $('#mm-window').style.width = Math.max(1, toPct(state.view.end) - toPct(state.view.start)) + '%';
}

function syncInOutUI() {
  state.inPoint = clamp(state.inPoint, 0, state.duration);
  state.outPoint = clamp(state.outPoint, 0, state.duration);
  if (state.outPoint <= state.inPoint) {
    state.outPoint = Math.min(state.duration, state.inPoint + 1 / state.fps);
  }

  if (document.activeElement !== $('#in-input')) $('#in-input').value = fmtTC(state.inPoint);
  if (document.activeElement !== $('#out-input')) $('#out-input').value = fmtTC(state.outPoint);

  const dur = Math.max(0, state.outPoint - state.inPoint);
  $('#selection-duration').textContent = fmtShort(dur);
  $('#selection-frames').textContent = t('io.frames', { n: Math.round(dur * state.fps) });
  $('#tc-duration').textContent = fmtTC(state.duration);
  renderTimeline();
}

/* ------------------------------------------------------------ timeline interaction */

const timeline = $('#timeline');

function timeFromEvent(e, el = timeline) {
  const rect = el.getBoundingClientRect();
  const frac = clamp((e.clientX - rect.left) / rect.width, 0, 1);
  return el === timeline ? pctToT(frac * 100) : frac * state.duration;
}

timeline.addEventListener('pointerdown', (e) => {
  if (!state.duration) return;
  const handle = e.target.closest('.tl-handle');
  state.dragging = handle ? (handle.id === 'handle-in' ? 'in' : 'out') : 'playhead';
  if (handle) handle.classList.add('dragging');
  timeline.setPointerCapture(e.pointerId);
  handleDrag(e);
});

timeline.addEventListener('pointermove', (e) => {
  if (state.duration) {
    const t2 = timeFromEvent(e);
    const hover = $('#tl-hover');
    hover.classList.remove('hidden');
    hover.style.left = clamp(tToPct(t2), 0, 100) + '%';
    $('#tl-hover-label').textContent = viewSpan() < 20 ? fmtTC(t2).slice(3) : fmtClock(t2);
  }
  if (state.dragging) handleDrag(e);
});

timeline.addEventListener('pointerleave', () => $('#tl-hover').classList.add('hidden'));

timeline.addEventListener('pointerup', (e) => {
  if (state.dragging === 'in' || state.dragging === 'out') {
    pushHistory(state.dragging === 'in' ? 'hist.in' : 'hist.out');
  }
  state.dragging = null;
  $$('.tl-handle').forEach((h) => h.classList.remove('dragging'));
  timeline.releasePointerCapture(e.pointerId);
});

function handleDrag(e) {
  const t2 = timeFromEvent(e);
  if (state.dragging === 'in') {
    state.inPoint = Math.min(t2, state.outPoint - 1 / state.fps);
    seek(state.inPoint);
  } else if (state.dragging === 'out') {
    state.outPoint = Math.max(t2, state.inPoint + 1 / state.fps);
    seek(state.outPoint);
  } else {
    seek(t2);
  }
  syncInOutUI();
}

timeline.addEventListener('wheel', (e) => {
  if (!state.duration) return;
  e.preventDefault();
  if (e.shiftKey) {
    const delta = (e.deltaY / 400) * viewSpan();
    setView(state.view.start + delta, state.view.end + delta);
  } else {
    zoomAt(e.deltaY < 0 ? 1.3 : 1 / 1.3, timeFromEvent(e));
  }
}, { passive: false });

/* --- minimap panning --- */
const minimap = $('#minimap');
let mmDrag = null;

minimap.addEventListener('pointerdown', (e) => {
  if (!state.duration) return;
  if (!e.target.closest('.mm-window')) {
    const center = timeFromEvent(e, minimap);
    const span = viewSpan();
    setView(center - span / 2, center + span / 2);
  }
  mmDrag = { x: e.clientX, start: state.view.start, end: state.view.end };
  minimap.setPointerCapture(e.pointerId);
});

minimap.addEventListener('pointermove', (e) => {
  if (!mmDrag) return;
  const rect = minimap.getBoundingClientRect();
  const delta = ((e.clientX - mmDrag.x) / rect.width) * state.duration;
  setView(mmDrag.start + delta, mmDrag.end + delta);
});

minimap.addEventListener('pointerup', (e) => {
  mmDrag = null;
  minimap.releasePointerCapture(e.pointerId);
});

$('#undo-btn').addEventListener('click', undo);
$('#redo-btn').addEventListener('click', redo);
$('#zoom-in').addEventListener('click', () => zoomAt(1.6, state.current));
$('#zoom-out').addEventListener('click', () => zoomAt(1 / 1.6, state.current));
$('#zoom-sel').addEventListener('click', zoomToSelection);
$('#zoom-fit').addEventListener('click', fitAll);

/* ------------------------------------------------------------ in/out controls */

function setIn(t2 = state.current) {
  state.inPoint = clamp(t2, 0, state.duration);
  if (state.outPoint <= state.inPoint) state.outPoint = state.duration;
  syncInOutUI();
  pushHistory('hist.in');
}

function setOut(t2 = state.current) {
  state.outPoint = clamp(t2, 0, state.duration);
  if (state.inPoint >= state.outPoint) state.inPoint = 0;
  syncInOutUI();
  pushHistory('hist.out');
}

$$('[data-set]').forEach((btn) =>
  btn.addEventListener('click', () => (btn.dataset.set === 'in' ? setIn() : setOut()))
);
$$('[data-goto]').forEach((btn) =>
  btn.addEventListener('click', () => seek(btn.dataset.goto === 'in' ? state.inPoint : state.outPoint))
);

for (const [id, setter] of [['#in-input', setIn], ['#out-input', setOut]]) {
  const input = $(id);
  input.addEventListener('change', () => {
    const parsed = parseTC(input.value);
    parsed === null ? toast(t('toast.badTimecode'), 'error') : setter(parsed);
    syncInOutUI();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { input.blur(); e.stopPropagation(); }
  });
}

/* ------------------------------------------------------------ export */

function currentExportSpec() {
  return {
    url: state.video.url,
    start: +state.inPoint.toFixed(3),
    end: +state.outPoint.toFixed(3),
    title: state.video.title,
    resolution: Number(comboRes.value),
    container: comboFmt.value,
  };
}

async function exportClip(spec) {
  try {
    await api('/api/jobs', { method: 'POST', body: JSON.stringify(spec) });
    toast(t('toast.exportStarted'), 'ok');
    refreshJobs();
  } catch (err) {
    toast(err.message, 'error');
  }
}

$('#export-btn').addEventListener('click', () => {
  if (state.video) exportClip(currentExportSpec());
});

/* ------------------------------------------------------------ segments */

function addSegment() {
  if (!state.video) return;
  if (state.outPoint - state.inPoint < 0.05) return toast(t('toast.segmentShort'), 'error');
  state.segments.push({ ...currentExportSpec(), id: Math.random().toString(36).slice(2, 8) });
  renderSegments();
  pushHistory('hist.segAdd');
  toast(t('toast.segmentSaved'));
}

function renderSegments() {
  const card = $('#segments-card');
  const list = $('#segments-list');
  card.hidden = state.segments.length === 0;
  $('#segment-count').textContent = state.segments.length;
  list.innerHTML = '';

  state.segments.forEach((seg, idx) => {
    const li = document.createElement('li');
    li.className = 'segment';
    li.innerHTML = `
      <span class="segment-tc">${fmtTC(seg.start, false)} → ${fmtTC(seg.end, false)}</span>
      <span class="segment-dur">${fmtShort(seg.end - seg.start)}</span>
      <button class="icon-btn icon-btn-sm" data-act="load" title="${t('side.segLoad')}">↺</button>
      <button class="icon-btn icon-btn-sm" data-act="del" title="${t('side.segDel')}">✕</button>`;
    li.querySelector('[data-act=load]').onclick = () => {
      state.inPoint = seg.start;
      state.outPoint = seg.end;
      syncInOutUI();
      seek(seg.start);
      pushHistory('hist.segLoad');
    };
    li.querySelector('[data-act=del]').onclick = () => {
      state.segments.splice(idx, 1);
      renderSegments();
      pushHistory('hist.segDel');
    };
    list.appendChild(li);
  });
}

$('#queue-btn').addEventListener('click', addSegment);
$('#segments-export').addEventListener('click', async () => {
  for (const seg of state.segments) {
    const { id, ...spec } = seg;
    await exportClip(spec);
  }
  state.segments = [];
  renderSegments();
  pushHistory('hist.segClear');
});

/* ------------------------------------------------------------ jobs */

let jobTimer = null;
let lastJobs = [];

async function refreshJobs() {
  try {
    ({ jobs: lastJobs } = await api('/api/jobs'));
  } catch { return; }
  renderJobs();

  const anyActive = lastJobs.some((j) => ['downloading', 'converting', 'queued'].includes(j.status));
  clearTimeout(jobTimer);
  if (anyActive) jobTimer = setTimeout(refreshJobs, 600);
}

function renderJobs() {
  const list = $('#jobs-list');
  if (!lastJobs.length) {
    list.innerHTML = `<li class="empty-row">${t('side.noDownloads')}</li>`;
    return;
  }
  list.innerHTML = '';

  for (const job of lastJobs) {
    const li = document.createElement('li');
    li.className = 'job';
    const active = job.status === 'downloading' || job.status === 'converting';
    li.innerHTML = `
      <div class="job-top">
        <span class="job-title" title="${escapeHtml(job.title)}">${escapeHtml(job.title)}</span>
        <span class="job-status ${job.status}">${t('job.' + job.phase_key)}</span>
      </div>
      <div class="job-bar"><i style="width:${job.progress}%"></i></div>
      <div class="job-meta">
        <span>${fmtClock(job.start)} → ${fmtClock(job.end)} · ${job.resolution}p</span>
        <span>${active ? `${job.progress.toFixed(0)}% ${job.speed} ${job.eta ? '· ' + job.eta : ''}` : ''}</span>
      </div>
      ${job.error ? `<div class="job-error">${escapeHtml(job.error)}</div>` : ''}
      <div class="job-actions"></div>`;

    const actions = li.querySelector('.job-actions');
    if (active || job.status === 'queued') {
      actions.appendChild(makeBtn(t('job.cancel'), () =>
        api(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).then(refreshJobs)));
    }
    if (job.status === 'done' && job.file) {
      actions.appendChild(makeBtn(t('job.reveal'), () =>
        api('/api/reveal', { method: 'POST', body: JSON.stringify({ path: job.file }) })));
      actions.appendChild(makeBtn(t('job.copyPath'), () => {
        navigator.clipboard.writeText(job.file);
        toast(t('toast.pathCopied'), 'ok');
      }));
    }
    if (!active) {
      const del = makeBtn('✕', () => api(`/api/jobs/${job.id}`, { method: 'DELETE' }).then(refreshJobs));
      del.title = t('job.remove');
      actions.appendChild(del);
    }
    list.appendChild(li);
  }
}

function makeBtn(label, onClick) {
  const b = document.createElement('button');
  b.className = 'btn btn-ghost btn-sm';
  b.textContent = label;
  b.onclick = onClick;
  return b;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------------------------------------ CLI export */

$('#cmd-btn').addEventListener('click', () => {
  if (!state.video) return toast(t('toast.loadFirst'), 'error');
  const s = state.settings;
  const h = comboRes.value;
  const cmd = [
    'yt-dlp',
    `--download-sections "*${fmtTC(state.inPoint)}-${fmtTC(state.outPoint)}"`,
    s.force_keyframes ? '--force-keyframes-at-cuts' : '',
    `-f "bv*[vcodec^=avc1][height<=${h}]+ba[ext=m4a]/bv*[height<=${h}]+ba/b"`,
    '--merge-output-format mp4',
    `-P "${s.output_dir.replace(/\\/g, '/')}"`,
    `"${state.video.url}"`,
  ].filter(Boolean).join(' ');
  navigator.clipboard.writeText(cmd);
  toast(t('toast.cliCopied'), 'ok');
});

/* ------------------------------------------------------------ transport UI */

$('#play-btn').addEventListener('click', togglePlay);
$('#step-back').addEventListener('click', () => stepFrames(-1));
$('#step-fwd').addEventListener('click', () => stepFrames(1));
$('#click-shield').addEventListener('click', togglePlay);
$('#click-shield').addEventListener('dblclick', () => {
  const shell = $('#player-shell');
  document.fullscreenElement ? document.exitFullscreen() : shell.requestFullscreen?.();
});

$('#rate-select').addEventListener('change', (e) => {
  if (state.ready) state.player.setPlaybackRate(Number(e.target.value));
});

$('#volume').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  state.muted = false;
  $('#mute-btn').textContent = v === 0 ? '🔇' : '🔊';
  if (state.ready) state.player.setVolume(v * 100);
  saveSettings({ volume: v });
});

function toggleMute() {
  if (!state.ready) return;
  state.muted = !state.muted;
  state.muted ? state.player.mute() : state.player.unMute();
  $('#mute-btn').textContent = state.muted ? '🔇' : '🔊';
}
$('#mute-btn').addEventListener('click', toggleMute);

function toggleLoop() {
  state.loop = !state.loop;
  $('#loop-badge').classList.toggle('hidden', !state.loop);
  $('#loop-btn').classList.toggle('btn-primary', state.loop);
  if (state.loop) {
    seek(state.inPoint);
    state.player?.playVideo();
  }
}
$('#loop-btn').addEventListener('click', toggleLoop);

function changeRate(dir) {
  const sel = $('#rate-select');
  const rates = Array.from(sel.options).map((o) => Number(o.value));
  const idx = clamp(rates.indexOf(Number(sel.value)) + dir, 0, rates.length - 1);
  sel.value = String(rates[idx]);
  sel.dispatchEvent(new Event('change'));
  toast(t('toast.rate', { rate: rates[idx] }));
}

/* ------------------------------------------------------------ modals */

const openModal = (id) => $(id).classList.remove('hidden');
const closeModals = () => $$('.modal').forEach((m) => m.classList.add('hidden'));

$$('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModals));
$$('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModals(); }));

$('#settings-btn').addEventListener('click', async () => {
  openModal('#settings-modal');
  try {
    const h = await api('/api/health');
    $('#health').innerHTML =
      `yt-dlp: ${h.yt_dlp ? escapeHtml(h.yt_dlp) : '<span style="color:var(--danger)">—</span>'}<br>` +
      `ffmpeg: ${h.ffmpeg ? escapeHtml(h.ffmpeg) : '<span style="color:var(--danger)">—</span>'}`;
  } catch {}
});
$('#help-btn').addEventListener('click', () => openModal('#help-modal'));

/* ------------------------------------------------------------ recents */

function renderRecents() {
  const list = $('#recents-list');
  const recents = state.settings?.recents || [];
  list.innerHTML = '';
  if (!recents.length) {
    list.innerHTML = `<li class="empty-row">${t('rec.empty')}</li>`;
    return;
  }
  for (const r of recents) {
    const li = document.createElement('li');
    li.innerHTML = `
      <img src="${escapeHtml(r.thumb || '')}" alt="" />
      <div class="r-body">
        <div class="r-title">${escapeHtml(r.title)}</div>
        <div class="r-sub">${fmtClock(r.duration)} · ${escapeHtml(r.id)}</div>
      </div>
      <button class="icon-btn icon-btn-sm r-del" title="${t('rec.remove')}">✕</button>`;

    li.querySelector('.r-body').onclick = () => {
      closeModals();
      $('#url-input').value = `https://www.youtube.com/watch?v=${r.id}`;
      loadVideo(r.id);
    };
    li.querySelector('.r-del').onclick = async (e) => {
      e.stopPropagation();
      const { recents: left } = await api(`/api/recents/${r.id}`, { method: 'DELETE' });
      state.settings.recents = left;
      renderRecents();
    };
    list.appendChild(li);
  }
}

$('#recents-btn').addEventListener('click', () => {
  renderRecents();
  openModal('#recents-modal');
});

$('#recents-clear').addEventListener('click', async () => {
  if (!(state.settings.recents || []).length) return;
  if (!confirm(t('rec.confirmClear'))) return;
  await api('/api/recents', { method: 'DELETE' });
  state.settings.recents = [];
  renderRecents();
  toast(t('toast.historyCleared'), 'ok');
});

/* ------------------------------------------------------------ settings bindings */

$('#set-language').addEventListener('change', (e) => {
  saveSettings({ language: e.target.value }, true);
  setLang(e.target.value);
  refreshDynamicText();
  toast(t('toast.langChanged'), 'ok');
});

/** Everything that applyI18n() cannot reach because it is built in JS. */
function refreshDynamicText() {
  const fmtValue = comboFmt.value;
  comboFmt.setOptions(Object.keys(state.containers).map((k) => ({ value: k, label: containerLabel(k) })), false);
  comboFmt.setValue(fmtValue);

  const defaults = $('#set-container');
  const keep = defaults.value;
  defaults.innerHTML = '';
  for (const key of Object.keys(state.containers)) defaults.appendChild(new Option(containerLabel(key), key));
  defaults.value = keep;

  updateContainerHint();
  renderThemePicker();
  renderBadges();
  renderJobs();
  renderSegments();
  renderRecents();
  syncInOutUI();
  $('#load-btn').textContent = t('btn.load');
}

$('#set-resolution').addEventListener('change', (e) => {
  saveSettings({ resolution: Number(e.target.value) }, true);
  fillResolutions(state.video?.heights);
});
$('#set-container').addEventListener('change', (e) => {
  saveSettings({ container: e.target.value }, true);
  comboFmt.setValue(e.target.value);
  updateContainerHint();
});
$('#set-output').addEventListener('change', (e) => saveSettings({ output_dir: e.target.value }, true));
$('#set-h264').addEventListener('change', (e) => saveSettings({ prefer_h264: e.target.checked }, true));
$('#set-keyframes').addEventListener('change', (e) => saveSettings({ force_keyframes: e.target.checked }, true));
$('#set-restrict').addEventListener('change', (e) => saveSettings({ restrict_filenames: e.target.checked }, true));
$('#set-frames').addEventListener('change', (e) => {
  saveSettings({ show_frames: e.target.checked }, true);
  renderPlayhead();
});
$('#set-fragments').addEventListener('input', (e) => {
  $('#frag-value').textContent = e.target.value;
  saveSettings({ concurrent_fragments: Number(e.target.value) });
});

$('#browse-btn').addEventListener('click', async () => {
  try {
    const { path } = await api('/api/pick-folder', { method: 'POST' });
    if (path) {
      $('#set-output').value = path;
      saveSettings({ output_dir: path }, true);
      toast(t('toast.folderSet'), 'ok');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

$('#open-folder').addEventListener('click', () =>
  api('/api/reveal', { method: 'POST', body: JSON.stringify({}) }).catch((e) => toast(e.message, 'error')));

/* ------------------------------------------------------------ URL form */

$('#url-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const url = $('#url-input').value.trim();
  if (url) loadVideo(url);
});

// Loading straight from the paste saves a click.
$('#url-input').addEventListener('paste', (e) => {
  const text = (e.clipboardData || window.clipboardData).getData('text').trim();
  if (text) setTimeout(() => loadVideo(text), 30);
});

/* ------------------------------------------------------------ keyboard */

document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (e.key === 'Escape') return closeModals();
  if (typing) return;

  const modalOpen = $$('.modal').some((m) => !m.classList.contains('hidden'));
  if (modalOpen && e.key !== '?') return;

  if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) {
    e.preventDefault();
    (e.key.toLowerCase() === 'y' || e.shiftKey) ? redo() : undo();
    return;
  }

  const big = e.ctrlKey || e.metaKey ? 10 : e.shiftKey ? 1 : null;

  switch (e.key) {
    case ' ': case 'k': case 'K': e.preventDefault(); togglePlay(); break;
    case 'ArrowLeft': e.preventDefault(); big ? nudge(-big) : stepFrames(-1); break;
    case 'ArrowRight': e.preventDefault(); big ? nudge(big) : stepFrames(1); break;
    case ',': e.preventDefault(); stepFrames(-1); break;
    case '.': e.preventDefault(); stepFrames(1); break;
    case 'j': case 'J': nudge(-5); break;
    case 'l': case 'L': nudge(5); break;
    case 'i': setIn(); break;
    case 'I': seek(state.inPoint); break;
    case 'o': setOut(); break;
    case 'O': seek(state.outPoint); break;
    case 'z': zoomAt(1.6, state.current); break;
    case 'Z': zoomAt(1 / 1.6, state.current); break;
    case 'f': zoomToSelection(); break;
    case 'F': fitAll(); break;
    case 'x': case 'X':
      state.inPoint = 0;
      state.outPoint = state.duration;
      syncInOutUI();
      pushHistory('hist.reset');
      toast(t('toast.selectionReset'));
      break;
    case 'p': case 'P': toggleLoop(); break;
    case 'a': case 'A': addSegment(); break;
    case 'm': case 'M': toggleMute(); break;
    case 'Home': e.preventDefault(); seek(0); break;
    case 'End': e.preventDefault(); seek(state.duration - 1 / state.fps); break;
    case '+': case '=': changeRate(1); break;
    case '-': case '_': changeRate(-1); break;
    case 'Enter':
      if (state.video) { e.preventDefault(); exportClip(currentExportSpec()); }
      break;
    case 's': case 'S': $('#settings-btn').click(); break;
    case '?': modalOpen ? closeModals() : openModal('#help-modal'); break;
    default:
      if (/^[1-9]$/.test(e.key) && state.duration) seek(state.duration * (Number(e.key) / 10));
  }
});

// The YouTube iframe must not keep focus, otherwise it swallows the keys.
window.addEventListener('blur', () => {
  setTimeout(() => {
    if (document.activeElement?.tagName === 'IFRAME') {
      document.activeElement.blur();
      window.focus();
    }
  }, 0);
});

/* ------------------------------------------------------------ boot */

(async function init() {
  comboRes = new Combo('#combo-resolution', { favKey: 'fav_resolutions' });
  comboFmt = new Combo('#combo-container', {
    favKey: 'fav_containers',
    onChange: updateContainerHint,
  });

  await loadSettings();
  syncInOutUI();
  resetHistory();
  refreshJobs();

  try {
    const text = await navigator.clipboard.readText();
    if (/youtu\.?be/.test(text)) $('#url-input').value = text.trim();
  } catch {}
  $('#url-input').focus();
})();
