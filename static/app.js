/* ClipForge frontend -------------------------------------------------- */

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

/** Akzeptiert "83", "1:23", "1:23.5", "00:01:23.500", "1m23s" */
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

/* ------------------------------------------------------------ toasts */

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

/* ------------------------------------------------------------ settings */

async function loadSettings() {
  const s = await api('/api/settings');
  state.settings = s;
  state.containers = s.containers;

  // Format-Dropdowns füllen
  for (const sel of [$('#container-select'), $('#set-container')]) {
    sel.innerHTML = '';
    for (const [value, label] of Object.entries(s.containers)) {
      sel.appendChild(new Option(label, value));
    }
  }
  $('#container-select').value = s.container;
  $('#set-container').value = s.container;
  $('#set-resolution').value = String(s.resolution);
  $('#set-output').value = s.output_dir;
  $('#set-h264').checked = s.prefer_h264;
  $('#set-keyframes').checked = s.force_keyframes;
  $('#set-restrict').checked = s.restrict_filenames;
  $('#set-frames').checked = s.show_frames;
  $('#set-fragments').value = s.concurrent_fragments;
  $('#frag-value').textContent = s.concurrent_fragments;
  $('#volume').value = s.volume;

  fillResolutions(state.video?.heights);
  updateContainerHint();
}

let saveTimer = null;
function saveSettings(patch, immediate = false) {
  Object.assign(state.settings, patch);
  clearTimeout(saveTimer);
  const run = () => api('/api/settings', { method: 'POST', body: JSON.stringify(patch) }).catch(() => {});
  immediate ? run() : (saveTimer = setTimeout(run, 400));
}

function fillResolutions(heights) {
  const sel = $('#resolution-select');
  const wanted = Number(sel.value) || state.settings?.resolution || 1080;
  const list = heights?.length ? heights : [2160, 1440, 1080, 720, 480, 360];
  sel.innerHTML = '';
  for (const h of list) {
    const label = h >= 2160 ? `${h}p (4K)` : h >= 1440 ? `${h}p (2K)` : `${h}p`;
    sel.appendChild(new Option(label, h));
  }
  // Nächstbeste verfügbare Höhe wählen
  const pick = list.includes(wanted) ? wanted : list.find((h) => h <= wanted) ?? list[list.length - 1];
  sel.value = String(pick);
  if (heights?.length && pick !== wanted) {
    toast(`${wanted}p nicht verfügbar — ${pick}p gewählt.`);
  }
}

function updateContainerHint() {
  const hints = {
    mp4: 'Direkt aus YouTube gemuxt. Kleinste Datei, schnellste Variante.',
    dnxhr: 'Wird nach dem Download transkodiert. Beste Wahl für Resolve auf Windows — flüssiges Scrubbing, sicherer Ton.',
    prores: 'Wird nach dem Download transkodiert. Sinnvoll, wenn dein Projekt ohnehin ProRes ist.',
    audio: 'Nur die Tonspur als M4A.',
  };
  $('#container-hint').textContent = hints[$('#container-select').value] || '';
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

  if (state.player) {
    state.player.loadVideoById(videoId);
    return;
  }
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
      onError: () => toast('Das Video lässt sich nicht einbetten. Download kann trotzdem funktionieren.', 'error'),
    },
  });
}

/* ------------------------------------------------------------ load video */

async function loadVideo(url) {
  const btn = $('#load-btn');
  btn.disabled = true;
  btn.textContent = 'Lade …';
  try {
    const info = await api('/api/info', { method: 'POST', body: JSON.stringify({ url }) });
    state.video = info;
    state.duration = info.duration;
    state.fps = info.fps || 30;
    state.current = 0;
    state.inPoint = 0;
    state.outPoint = info.duration;

    $('#empty-state').classList.add('hidden');
    $('#meta-title').textContent = info.title;
    $('#meta-sub').textContent = info.uploader || '';
    if (info.thumbnail) {
      $('#meta-thumb').src = info.thumbnail;
      $('#meta-thumb').classList.remove('hidden');
    }
    $('#meta-badges').innerHTML = [
      `<span class="chip chip-quiet">${fmtClock(info.duration)}</span>`,
      `<span class="chip chip-quiet">${info.fps} fps</span>`,
      `<span class="chip chip-quiet">max ${info.heights[0] || '?'}p</span>`,
      info.chapters.length ? `<span class="chip chip-quiet">${info.chapters.length} Kapitel</span>` : '',
    ].join('');

    fillResolutions(info.heights);
    createPlayer(info.id);
    renderChapters();
    renderRuler();
    syncInOutUI();
    $('#export-btn').disabled = false;
    $('#queue-btn').disabled = false;
    $('#url-input').blur();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Laden';
  }
}

/* ------------------------------------------------------------ playback */

function seek(t, allowAhead = true) {
  if (!state.ready) return;
  const target = clamp(t, 0, state.duration);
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

function nudge(seconds) {
  seek(state.current + seconds);
}

function tick() {
  if (state.ready && state.player.getCurrentTime) {
    state.current = state.player.getCurrentTime() || 0;
    if (state.loop && state.playing && state.current >= state.outPoint - 0.03) {
      seek(state.inPoint);
    }
    renderPlayhead();
  }
  requestAnimationFrame(tick);
}

/* ------------------------------------------------------------ rendering */

const pct = (t) => (state.duration ? clamp((t / state.duration) * 100, 0, 100) : 0);

function renderPlayhead() {
  $('#tl-playhead').style.left = pct(state.current) + '%';
  $('#tl-played').style.width = pct(state.current) + '%';
  $('#tc-current').textContent = fmtTC(state.current);
  $('#tc-frame').textContent = 'F ' + Math.round(state.current * state.fps);
  $('#tc-frame').classList.toggle('hidden', !state.settings?.show_frames);

  if (state.ready && state.player.getVideoLoadedFraction) {
    $('#tl-buffer').style.width = (state.player.getVideoLoadedFraction() * 100) + '%';
  }
}

function syncInOutUI() {
  state.inPoint = clamp(state.inPoint, 0, state.duration);
  state.outPoint = clamp(state.outPoint, 0, state.duration);
  if (state.outPoint <= state.inPoint) state.outPoint = Math.min(state.duration, state.inPoint + 1 / state.fps);

  const a = pct(state.inPoint);
  const b = pct(state.outPoint);
  $('#tl-selection').style.left = a + '%';
  $('#tl-selection').style.width = (b - a) + '%';
  $('#handle-in').style.left = a + '%';
  $('#handle-out').style.left = b + '%';

  if (document.activeElement !== $('#in-input')) $('#in-input').value = fmtTC(state.inPoint);
  if (document.activeElement !== $('#out-input')) $('#out-input').value = fmtTC(state.outPoint);

  const dur = Math.max(0, state.outPoint - state.inPoint);
  $('#selection-duration').textContent = fmtShort(dur);
  $('#selection-frames').textContent = Math.round(dur * state.fps) + ' Frames';
  $('#tc-duration').textContent = fmtTC(state.duration);
}

function renderChapters() {
  const box = $('#tl-chapters');
  box.innerHTML = '';
  for (const ch of state.video?.chapters || []) {
    if (!ch.start) continue;
    const i = document.createElement('i');
    i.style.left = pct(ch.start) + '%';
    i.title = ch.title;
    box.appendChild(i);
  }
}

function renderRuler() {
  const ruler = $('#tl-ruler');
  ruler.innerHTML = '';
  if (!state.duration) return;
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const t = (state.duration / steps) * i;
    const el = document.createElement('i');
    el.style.left = (i / steps) * 100 + '%';
    el.textContent = fmtClock(t);
    if (i === 0) el.style.transform = 'translateX(0)';
    if (i === steps) el.style.transform = 'translateX(-100%)';
    ruler.appendChild(el);
  }
}

/* ------------------------------------------------------------ timeline interaction */

const timeline = $('#timeline');

function timeFromEvent(e) {
  const rect = timeline.getBoundingClientRect();
  return clamp((e.clientX - rect.left) / rect.width, 0, 1) * state.duration;
}

timeline.addEventListener('pointerdown', (e) => {
  if (!state.duration) return;
  const target = e.target.closest('.tl-handle');
  state.dragging = target ? (target.id === 'handle-in' ? 'in' : 'out') : 'playhead';
  if (target) target.classList.add('dragging');
  timeline.setPointerCapture(e.pointerId);
  handleDrag(e);
});

timeline.addEventListener('pointermove', (e) => {
  const t = timeFromEvent(e);
  const hover = $('#tl-hover');
  if (state.duration) {
    hover.classList.remove('hidden');
    hover.style.left = pct(t) + '%';
    $('#tl-hover-label').textContent = fmtClock(t);
  }
  if (state.dragging) handleDrag(e);
});

timeline.addEventListener('pointerleave', () => $('#tl-hover').classList.add('hidden'));

timeline.addEventListener('pointerup', (e) => {
  state.dragging = null;
  $$('.tl-handle').forEach((h) => h.classList.remove('dragging'));
  timeline.releasePointerCapture(e.pointerId);
});

function handleDrag(e) {
  const t = timeFromEvent(e);
  if (state.dragging === 'in') {
    state.inPoint = Math.min(t, state.outPoint - 1 / state.fps);
    seek(state.inPoint);
  } else if (state.dragging === 'out') {
    state.outPoint = Math.max(t, state.inPoint + 1 / state.fps);
    seek(state.outPoint);
  } else {
    seek(t);
  }
  syncInOutUI();
}

/* ------------------------------------------------------------ in/out controls */

function setIn(t = state.current) {
  state.inPoint = clamp(t, 0, state.duration);
  if (state.outPoint <= state.inPoint) state.outPoint = state.duration;
  syncInOutUI();
}

function setOut(t = state.current) {
  state.outPoint = clamp(t, 0, state.duration);
  if (state.inPoint >= state.outPoint) state.inPoint = 0;
  syncInOutUI();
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
    const t = parseTC(input.value);
    if (t === null) {
      toast('Timecode nicht lesbar. Beispiele: 90 · 1:30 · 00:01:30.500', 'error');
    } else {
      setter(t);
    }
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
    resolution: Number($('#resolution-select').value),
    container: $('#container-select').value,
  };
}

async function exportClip(spec) {
  try {
    await api('/api/jobs', { method: 'POST', body: JSON.stringify(spec) });
    toast('Export gestartet.', 'ok');
    refreshJobs();
  } catch (err) {
    toast(err.message, 'error');
  }
}

$('#export-btn').addEventListener('click', () => {
  if (!state.video) return;
  exportClip(currentExportSpec());
});

/* ------------------------------------------------------------ segments */

function addSegment() {
  if (!state.video) return;
  if (state.outPoint - state.inPoint < 0.05) return toast('Auswahl ist zu kurz.', 'error');
  state.segments.push({ ...currentExportSpec(), id: Math.random().toString(36).slice(2, 8) });
  renderSegments();
  toast('Segment gemerkt.');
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
      <button class="icon-btn" data-act="load" title="Auswahl laden">↺</button>
      <button class="icon-btn" data-act="del" title="Entfernen">✕</button>`;
    li.querySelector('[data-act=load]').onclick = () => {
      state.inPoint = seg.start;
      state.outPoint = seg.end;
      syncInOutUI();
      seek(seg.start);
    };
    li.querySelector('[data-act=del]').onclick = () => {
      state.segments.splice(idx, 1);
      renderSegments();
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
});

/* ------------------------------------------------------------ jobs */

let jobTimer = null;

async function refreshJobs() {
  let jobs = [];
  try {
    ({ jobs } = await api('/api/jobs'));
  } catch { return; }

  const list = $('#jobs-list');
  if (!jobs.length) {
    list.innerHTML = '<li class="empty-row">Noch keine Downloads.</li>';
  } else {
    list.innerHTML = '';
    for (const job of jobs) {
      const li = document.createElement('li');
      li.className = 'job';
      const active = job.status === 'downloading' || job.status === 'converting';
      li.innerHTML = `
        <div class="job-top">
          <span class="job-title" title="${escapeHtml(job.title)}">${escapeHtml(job.title)}</span>
          <span class="job-status ${job.status}">${job.phase}</span>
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
        actions.appendChild(makeBtn('Abbrechen', () =>
          api(`/api/jobs/${job.id}/cancel`, { method: 'POST' }).then(refreshJobs)));
      }
      if (job.status === 'done' && job.file) {
        actions.appendChild(makeBtn('Im Explorer zeigen', () =>
          api('/api/reveal', { method: 'POST', body: JSON.stringify({ path: job.file }) })));
        actions.appendChild(makeBtn('Pfad kopieren', () => {
          navigator.clipboard.writeText(job.file);
          toast('Pfad kopiert — in Resolve einfach ins Media Pool ziehen.', 'ok');
        }));
      }
      if (!active) {
        actions.appendChild(makeBtn('✕', () =>
          api(`/api/jobs/${job.id}`, { method: 'DELETE' }).then(refreshJobs)));
      }
      list.appendChild(li);
    }
  }

  const anyActive = jobs.some((j) => ['downloading', 'converting', 'queued'].includes(j.status));
  clearTimeout(jobTimer);
  if (anyActive) jobTimer = setTimeout(refreshJobs, 600);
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
  if (!state.video) return toast('Erst ein Video laden.', 'error');
  const s = state.settings;
  const h = $('#resolution-select').value;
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
  toast('yt-dlp Befehl in der Zwischenablage.', 'ok');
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
  state.ready && state.player.setPlaybackRate(Number(e.target.value));
});

$('#volume').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  state.muted = false;
  $('#mute-btn').textContent = v === 0 ? '🔇' : '🔊';
  state.ready && state.player.setVolume(v * 100);
  saveSettings({ volume: v });
});

$('#mute-btn').addEventListener('click', toggleMute);

function toggleMute() {
  if (!state.ready) return;
  state.muted = !state.muted;
  state.muted ? state.player.mute() : state.player.unMute();
  $('#mute-btn').textContent = state.muted ? '🔇' : '🔊';
}

$('#loop-btn').addEventListener('click', toggleLoop);

function toggleLoop() {
  state.loop = !state.loop;
  $('#loop-badge').classList.toggle('hidden', !state.loop);
  $('#loop-btn').classList.toggle('btn-primary', state.loop);
  if (state.loop) {
    seek(state.inPoint);
    state.player?.playVideo();
  }
}

function changeRate(dir) {
  const sel = $('#rate-select');
  const rates = Array.from(sel.options).map((o) => Number(o.value));
  const idx = clamp(rates.indexOf(Number(sel.value)) + dir, 0, rates.length - 1);
  sel.value = String(rates[idx]);
  sel.dispatchEvent(new Event('change'));
  toast(`Tempo ${rates[idx]}×`);
}

/* ------------------------------------------------------------ modals */

function openModal(id) { $(id).classList.remove('hidden'); }
function closeModals() { $$('.modal').forEach((m) => m.classList.add('hidden')); }

$$('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModals));
$$('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModals(); }));

$('#settings-btn').addEventListener('click', async () => {
  openModal('#settings-modal');
  try {
    const h = await api('/api/health');
    $('#health').innerHTML =
      `yt-dlp: ${h.yt_dlp ? escapeHtml(h.yt_dlp) : '<span style="color:var(--danger)">nicht gefunden</span>'}<br>` +
      `ffmpeg: ${h.ffmpeg ? escapeHtml(h.ffmpeg) : '<span style="color:var(--danger)">nicht gefunden</span>'}`;
  } catch {}
});
$('#help-btn').addEventListener('click', () => openModal('#help-modal'));

$('#recents-btn').addEventListener('click', () => {
  const list = $('#recents-list');
  const recents = state.settings?.recents || [];
  list.innerHTML = recents.length ? '' : '<li class="empty-row">Noch nichts geladen.</li>';
  for (const r of recents) {
    const li = document.createElement('li');
    li.innerHTML = `
      <img src="${escapeHtml(r.thumb || '')}" alt="" />
      <div>
        <div class="r-title">${escapeHtml(r.title)}</div>
        <div class="r-sub">${fmtClock(r.duration)} · ${escapeHtml(r.id)}</div>
      </div>`;
    li.onclick = () => {
      closeModals();
      $('#url-input').value = `https://www.youtube.com/watch?v=${r.id}`;
      loadVideo(r.id);
    };
    list.appendChild(li);
  }
  openModal('#recents-modal');
});

/* settings bindings */
$('#set-resolution').addEventListener('change', (e) => {
  saveSettings({ resolution: Number(e.target.value) }, true);
  fillResolutions(state.video?.heights);
});
$('#set-container').addEventListener('change', (e) => {
  saveSettings({ container: e.target.value }, true);
  $('#container-select').value = e.target.value;
  updateContainerHint();
});
$('#container-select').addEventListener('change', updateContainerHint);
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
      toast('Zielordner gesetzt.', 'ok');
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

// Beim Einfügen sofort laden - spart einen Klick.
$('#url-input').addEventListener('paste', (e) => {
  const text = (e.clipboardData || window.clipboardData).getData('text').trim();
  if (text) setTimeout(() => loadVideo(text), 30);
});

/* ------------------------------------------------------------ keyboard */

document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (e.key === 'Escape') return closeModals();
  if (typing) return;

  const modal = $$('.modal').some((m) => !m.classList.contains('hidden'));
  if (modal && e.key !== '?') return;

  const big = e.ctrlKey || e.metaKey ? 10 : e.shiftKey ? 1 : null;

  switch (e.key) {
    case ' ': case 'k': case 'K':
      e.preventDefault(); togglePlay(); break;
    case 'ArrowLeft':
      e.preventDefault(); big ? nudge(-big) : stepFrames(-1); break;
    case 'ArrowRight':
      e.preventDefault(); big ? nudge(big) : stepFrames(1); break;
    case ',': e.preventDefault(); stepFrames(-1); break;
    case '.': e.preventDefault(); stepFrames(1); break;
    case 'j': case 'J': nudge(-5); break;
    case 'l': case 'L': nudge(5); break;
    case 'i': e.shiftKey ? seek(state.inPoint) : setIn(); break;
    case 'I': seek(state.inPoint); break;
    case 'o': e.shiftKey ? seek(state.outPoint) : setOut(); break;
    case 'O': seek(state.outPoint); break;
    case 'x': case 'X':
      state.inPoint = 0; state.outPoint = state.duration; syncInOutUI(); toast('Auswahl zurückgesetzt.'); break;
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
    case '?': modal ? closeModals() : openModal('#help-modal'); break;
    default:
      if (/^[1-9]$/.test(e.key) && state.duration) seek(state.duration * (Number(e.key) / 10));
  }
});

// Der YouTube-iframe darf den Fokus nicht behalten, sonst frisst er die Tasten.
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
  await loadSettings();
  syncInOutUI();
  refreshJobs();

  // Falls die Zwischenablage bereits eine YouTube-URL enthält, vorschlagen.
  try {
    const text = await navigator.clipboard.readText();
    if (/youtu\.?be/.test(text)) $('#url-input').value = text.trim();
  } catch {}
  $('#url-input').focus();
})();
