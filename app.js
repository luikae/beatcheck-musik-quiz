// app.js — Hauptsteuerung für BeatCheck Spotify Musik-Quiz

import {
  TEAM_COLORS,
  loadState,
  updateState,
  getTrackStartMs,
  setTrackStartMs,
  hideTrack,
  clearHiddenTracks,
  exportBackupData,
  importBackupData,
  formatTime,
} from './storage.js?v=5';

import {
  getRedirectUri,
  getStoredAuth,
  clearSpotifyAuth,
  isSpotifyConnected,
  startSpotifyLogin,
  handleSpotifyCallbackIfPresent,
  getUserPlaylists,
  getPlaylistTracks,
  getAvailableDevices,
  getPlaybackState,
  playTrackAt,
  pausePlayback,
} from './spotify.js?v=5';

import {
  DEMO_PLAYLISTS,
  DEMO_TRACKS_BY_PLAYLIST,
  getDemoCoverDataUrl,
  demoPlayer,
} from './demo.js?v=5';

// ==================== RUNTIME STATE ====================

const runtime = {
  activeTab: 'quiz',
  playlists: [],
  tracksByPlaylist: {},
  devices: [],
  loadingPlaylists: false,
  loadingTracks: false,

  // Quiz Playback State
  currentStage: 1, // 1 = initialDurationSec (10s), 2 = +stepSec (15s), 3 = +2*stepSec (20s) ...
  isRevealed: false,
  isStartingPlayback: false,
  isPlayingClip: false,
  isPlayingFull: false,
  playGeneration: 0,
  unplayableTrackId: null,
  clipDurationMs: 10000,
  clipEndsAt: 0,
  clipTimerId: null,
  clipRafId: null,

  // Prep Mode State
  expandedPrepTrackId: null,
  prepSearch: '',
  prepStartingTrackId: null,
  prepPlayingTrackId: null,
  prepTestTimerId: null,

  // Teams Form
  newTeamColor: TEAM_COLORS[2],
};

const RING_CIRCUMFERENCE = 2 * Math.PI * 80; // r=80 => ~502.65
let toastTimeout = null;

// ==================== DOM HELPERS ====================

const $ = (id) => document.getElementById(id);

function showToast(message, type = 'info', durationMs = 3400) {
  const el = $('toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast ${type === 'error' ? 'error' : type === 'success' ? 'success' : ''}`;
  el.hidden = false;
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    el.hidden = true;
  }, durationMs);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ==================== DATA & SESSION HELPERS ====================

function getActiveMode() {
  const s = loadState();
  return s.mode === 'spotify' && isSpotifyConnected() ? 'spotify' : 'demo';
}

function getCurrentTracks() {
  const s = loadState();
  const raw = runtime.tracksByPlaylist[s.selectedPlaylistId] || [];
  const hidden = s.hiddenTrackIds || [];
  return hidden.length ? raw.filter((t) => !hidden.includes(t.id)) : raw;
}

function ensureSessionForPlaylist(playlistId, tracks) {
  const state = loadState();
  const trackIds = tracks.map((t) => t.id);
  const existing = state.sessions[playlistId];

  if (existing && Array.isArray(existing.order) && existing.order.length > 0) {
    // Synchronisiere falls Songs in Spotify hinzugefügt oder entfernt wurden
    const validOrder = existing.order.filter((id) => trackIds.includes(id));
    const missingIds = trackIds.filter((id) => !validOrder.includes(id));
    const mergedOrder = [...validOrder, ...missingIds];
    const nextIdx = Math.min(Math.max(0, existing.currentIndex || 0), Math.max(0, mergedOrder.length - 1));
    const playedIds = (existing.playedIds || []).filter((id) => trackIds.includes(id));

    if (
      mergedOrder.length !== existing.order.length ||
      nextIdx !== existing.currentIndex ||
      playedIds.length !== (existing.playedIds || []).length
    ) {
      updateState((s) => ({
        ...s,
        sessions: {
          ...s.sessions,
          [playlistId]: { ...existing, order: mergedOrder, currentIndex: nextIdx, playedIds },
        },
      }));
    }
    return loadState().sessions[playlistId];
  }

  // Neue Session direkt gemischt (Shuffle) anlegen
  const newSession = {
    order: shuffleArray(trackIds),
    currentIndex: 0,
    playedIds: [],
    shuffled: true,
  };
  updateState((s) => ({
    ...s,
    sessions: {
      ...s.sessions,
      [playlistId]: newSession,
    },
  }));
  return newSession;
}

function getCurrentQuizTrack() {
  const state = loadState();
  const tracks = getCurrentTracks();
  if (!tracks.length) return null;
  const session = ensureSessionForPlaylist(state.selectedPlaylistId, tracks);
  const currentId = session.order[session.currentIndex];
  return tracks.find((t) => t.id === currentId) || tracks[0];
}

function getStageDurationSec(stage = runtime.currentStage) {
  const { initialDurationSec, stepSec } = loadState().settings;
  return Math.max(1, initialDurationSec + (stage - 1) * stepSec);
}

function getSuggestedPoints() {
  const { tieredPoints } = loadState().settings;
  if (!tieredPoints) return 1;
  if (runtime.currentStage <= 1) return 3;
  if (runtime.currentStage === 2) return 2;
  return 1;
}

function getTrackCover(track) {
  if (!track) return '';
  if (track.cover) return track.cover;
  return getDemoCoverDataUrl(track);
}

// ==================== PLAYBACK ENGINE ====================

function clearClipTimers() {
  if (runtime.clipTimerId) {
    clearTimeout(runtime.clipTimerId);
    runtime.clipTimerId = null;
  }
  if (runtime.clipRafId) {
    cancelAnimationFrame(runtime.clipRafId);
    runtime.clipRafId = null;
  }
  if (runtime.prepTestTimerId) {
    clearTimeout(runtime.prepTestTimerId);
    runtime.prepTestTimerId = null;
  }
}

async function stopAllPlayback(silent = false) {
  runtime.playGeneration += 1;
  clearClipTimers();
  const wasPlaying =
    runtime.isPlayingClip ||
    runtime.isPlayingFull ||
    runtime.isStartingPlayback ||
    Boolean(runtime.prepPlayingTrackId) ||
    Boolean(runtime.prepStartingTrackId);

  runtime.isStartingPlayback = false;
  runtime.isPlayingClip = false;
  runtime.isPlayingFull = false;
  runtime.prepStartingTrackId = null;
  runtime.prepPlayingTrackId = null;

  renderQuizStage();
  if (runtime.activeTab === 'prep') renderPrepView();

  if (getActiveMode() === 'demo') {
    demoPlayer.pause();
  } else if (wasPlaying) {
    try {
      await pausePlayback(loadState().selectedDeviceId);
    } catch (err) {
      if (!silent) showToast(err.message, 'error');
    }
  }
}

function startCountdownAnimation() {
  const tick = () => {
    if (!runtime.isPlayingClip) return;
    const remainingMs = Math.max(0, runtime.clipEndsAt - performance.now());
    const fractionElapsed = Math.min(1, 1 - remainingMs / runtime.clipDurationMs);

    const ringFg = $('timer-ring-fg');
    const secondsEl = $('timer-seconds');
    const revealFill = $('reveal-timer-fill');
    const revealText = $('reveal-timer-text');

    const formatted = `${(remainingMs / 1000).toFixed(1).replace('.', ',')} s`;

    if (ringFg) {
      ringFg.style.strokeDashoffset = String(RING_CIRCUMFERENCE * fractionElapsed);
    }
    if (secondsEl) {
      secondsEl.textContent = formatted;
    }
    if (revealFill) {
      revealFill.style.width = `${Math.round(fractionElapsed * 100)}%`;
    }
    if (revealText) {
      revealText.textContent = formatted;
    }

    if (remainingMs > 0) {
      runtime.clipRafId = requestAnimationFrame(tick);
    }
  };
  runtime.clipRafId = requestAnimationFrame(tick);
}

async function playCurrentQuizClip(stageToPlay = runtime.currentStage) {
  const track = getCurrentQuizTrack();
  if (!track) return;

  const gen = ++runtime.playGeneration;
  const isCancelled = () => runtime.playGeneration !== gen;

  clearClipTimers();
  runtime.currentStage = stageToPlay;
  runtime.unplayableTrackId = null;

  const startMs = getTrackStartMs(track.id);
  const maxAvailableSec = Math.max(3, Math.floor((track.durationMs - startMs) / 1000));
  const requestedSec = getStageDurationSec(stageToPlay);
  const durationSec = Math.min(requestedSec, maxAvailableSec);
  const durationMs = durationSec * 1000;

  runtime.isPlayingFull = false;
  runtime.isPlayingClip = false;
  runtime.prepPlayingTrackId = null;
  runtime.prepStartingTrackId = null;

  try {
    if (getActiveMode() === 'demo') {
      demoPlayer.play(track, startMs);
    } else {
      runtime.isStartingPlayback = true;
      renderQuizStage();
      await playTrackAt(track.uri, startMs, loadState().selectedDeviceId, isCancelled);
      if (isCancelled()) return;
      runtime.isStartingPlayback = false;
    }

    runtime.isPlayingClip = true;
    runtime.clipDurationMs = durationMs;
    runtime.clipEndsAt = performance.now() + durationMs;

    renderQuizStage();
    startCountdownAnimation();

    runtime.clipTimerId = window.setTimeout(async () => {
      if (isCancelled()) return;
      runtime.isPlayingClip = false;
      clearClipTimers();
      renderQuizStage();
      if (getActiveMode() === 'demo') {
        demoPlayer.pause();
      } else {
        try {
          await pausePlayback(loadState().selectedDeviceId);
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    }, durationMs);
  } catch (err) {
    if (isCancelled()) return;
    runtime.isStartingPlayback = false;
    runtime.isPlayingClip = false;
    if (err.code === 'TRACK_UNPLAYABLE') {
      runtime.unplayableTrackId = track.id;
    }
    renderQuizStage();
    showToast(err.message, 'error', 5500);
  }
}

async function playCurrentTrackContinuous() {
  const track = getCurrentQuizTrack();
  if (!track) return;

  if (runtime.isPlayingFull || runtime.isStartingPlayback) {
    await stopAllPlayback();
    return;
  }

  const gen = ++runtime.playGeneration;
  const isCancelled = () => runtime.playGeneration !== gen;

  clearClipTimers();
  runtime.isPlayingClip = false;
  runtime.unplayableTrackId = null;
  const startMs = getTrackStartMs(track.id);

  try {
    if (getActiveMode() === 'demo') {
      demoPlayer.play(track, startMs);
    } else {
      runtime.isStartingPlayback = true;
      renderQuizStage();
      await playTrackAt(track.uri, startMs, loadState().selectedDeviceId, isCancelled);
      if (isCancelled()) return;
      runtime.isStartingPlayback = false;
    }
    runtime.isPlayingFull = true;
    renderQuizStage();
  } catch (err) {
    if (isCancelled()) return;
    runtime.isStartingPlayback = false;
    if (err.code === 'TRACK_UNPLAYABLE') {
      runtime.unplayableTrackId = track.id;
    }
    renderQuizStage();
    showToast(err.message, 'error', 5500);
  }
}

// ==================== PLAYLIST LOADING ====================

async function loadPlaylistsAndTracks(forceReload = false) {
  const mode = getActiveMode();
  runtime.loadingPlaylists = true;

  try {
    if (mode === 'demo') {
      runtime.playlists = DEMO_PLAYLISTS;
      runtime.tracksByPlaylist = { ...DEMO_TRACKS_BY_PLAYLIST };
    } else {
      if (forceReload || runtime.playlists.length === 0 || runtime.playlists[0]?.id?.startsWith('demo-')) {
        runtime.playlists = await getUserPlaylists();
      }
    }

    const state = loadState();
    let selectedId = state.selectedPlaylistId;
    if (!runtime.playlists.some((p) => p.id === selectedId)) {
      selectedId = runtime.playlists[0]?.id || '';
      updateState({ selectedPlaylistId: selectedId });
    }

    if (selectedId) {
      await loadTracksForPlaylist(selectedId, forceReload);
    }
  } catch (err) {
    showToast(`Playlists konnten nicht geladen werden: ${err.message}`, 'error', 5000);
  } finally {
    runtime.loadingPlaylists = false;
    renderAll();
  }
}

async function loadTracksForPlaylist(playlistId, forceReload = false) {
  if (!playlistId) return;
  const mode = getActiveMode();

  if (mode === 'demo') {
    runtime.tracksByPlaylist[playlistId] = DEMO_TRACKS_BY_PLAYLIST[playlistId] || [];
    ensureSessionForPlaylist(playlistId, getCurrentTracks());
    return;
  }

  if (!forceReload && runtime.tracksByPlaylist[playlistId]) {
    ensureSessionForPlaylist(playlistId, getCurrentTracks());
    return;
  }

  runtime.loadingTracks = true;
  try {
    const { tracks, filteredCount } = await getPlaylistTracks(playlistId);
    runtime.tracksByPlaylist[playlistId] = tracks;
    ensureSessionForPlaylist(playlistId, getCurrentTracks());
    if (filteredCount > 0) {
      showToast(
        `${filteredCount} nicht abspielbare(r) / lokale(r) Song(s) wurden automatisch ausgeblendet.`,
        'info',
        4200
      );
    }
  } catch (err) {
    showToast(`Songs konnten nicht geladen werden: ${err.message}`, 'error', 5000);
    runtime.tracksByPlaylist[playlistId] = [];
  } finally {
    runtime.loadingTracks = false;
  }
}

async function refreshDevices(showFeedback = false) {
  if (getActiveMode() !== 'spotify') {
    runtime.devices = [];
    renderHeader();
    renderSetupView();
    return;
  }

  try {
    runtime.devices = await getAvailableDevices();
    const state = loadState();
    const hasSelected = runtime.devices.some((d) => d.id === state.selectedDeviceId);
    if (!hasSelected) {
      const activeDevice = runtime.devices.find((d) => d.is_active) || runtime.devices[0];
      updateState({ selectedDeviceId: activeDevice ? activeDevice.id : '' });
    }
    if (showFeedback) {
      if (runtime.devices.length > 0) {
        showToast(`${runtime.devices.length} Spotify-Gerät(e) gefunden.`, 'success');
      } else {
        showToast('Kein aktives Gerät gefunden. Öffne kurz Spotify auf Handy oder PC.', 'error', 4500);
      }
    }
  } catch (err) {
    if (showFeedback) showToast(err.message, 'error');
  }
  renderHeader();
  renderSetupView();
}

// ==================== RENDERING ====================

function renderHeader() {
  const mode = getActiveMode();
  const modeEl = $('mode-indicator');
  const dotEl = $('header-device-dot');
  const labelEl = $('header-device-label');

  if (mode === 'demo') {
    modeEl.textContent = 'Demo-Modus';
    dotEl.className = 'status-dot';
    labelEl.textContent = 'Demo-Audio';
    return;
  }

  const auth = getStoredAuth();
  modeEl.textContent = auth?.user?.name ? `Spotify · ${auth.user.name}` : 'Spotify Live';

  const selectedId = loadState().selectedDeviceId;
  const dev = runtime.devices.find((d) => d.id === selectedId) || runtime.devices.find((d) => d.is_active);
  if (dev) {
    dotEl.className = 'status-dot connected';
    labelEl.textContent = dev.name;
  } else {
    dotEl.className = 'status-dot offline';
    labelEl.textContent = 'Kein Gerät';
  }
}

function renderPlaylistSelects() {
  const state = loadState();
  const optionsHtml = runtime.playlists.length
    ? runtime.playlists
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${p.id === state.selectedPlaylistId ? 'selected' : ''}>${escapeHtml(
              p.name
            )} (${p.total})</option>`
        )
        .join('')
    : '<option value="">Keine Playlists gefunden</option>';

  $('quiz-playlist-select').innerHTML = optionsHtml;
  $('prep-playlist-select').innerHTML = optionsHtml;
}

function renderQuizStage() {
  const state = loadState();
  const tracks = getCurrentTracks();
  const stageCard = $('quiz-stage-card');
  const emptyCard = $('quiz-empty-state');

  if (!tracks.length) {
    stageCard.hidden = true;
    emptyCard.hidden = false;
    $('quiz-progress-text').textContent = '0 Songs';
    $('quiz-played-count').textContent = '0 gespielt';
    $('quiz-progress-fill').style.width = '0%';
    return;
  }

  stageCard.hidden = false;
  emptyCard.hidden = true;

  const session = ensureSessionForPlaylist(state.selectedPlaylistId, tracks);
  const track = getCurrentQuizTrack();
  const total = session.order.length;
  const currentNum = session.currentIndex + 1;
  const playedCount = session.playedIds.length;

  $('quiz-progress-text').textContent = `Song ${currentNum} von ${total}`;
  $('quiz-played-count').textContent = `${playedCount} gespielt`;
  $('quiz-progress-fill').style.width = `${Math.round((playedCount / Math.max(1, total)) * 100)}%`;

  const startMs = getTrackStartMs(track.id);
  const maxAvailableSec = Math.max(3, Math.floor((track.durationMs - startMs) / 1000));
  const currentSec = Math.min(getStageDurationSec(runtime.currentStage), maxAvailableSec);
  const nextSec = Math.min(getStageDurationSec(runtime.currentStage + 1), maxAvailableSec);
  const canExtendFurther = currentSec < maxAvailableSec;

  // Stage badges
  $('stage-level-badge').textContent = `Stufe ${runtime.currentStage} · ${currentSec} Sek.`;
  $('stage-offset-badge').textContent = `Ab ${formatTime(startMs)}`;
  $('btn-reset-stage').hidden = runtime.currentStage <= 1;
  $('btn-reset-stage').textContent = `Zurück auf ${state.settings.initialDurationSec}s`;

  // Mystery vs Reveal Display
  const mysteryEl = $('mystery-display');
  const revealEl = $('reveal-display');
  const ringWrap = $('timer-ring-wrap');
  const ringFg = $('timer-ring-fg');

  mysteryEl.hidden = runtime.isRevealed;
  revealEl.hidden = !runtime.isRevealed;

  ringWrap.classList.toggle('is-playing', runtime.isPlayingClip || runtime.isPlayingFull);
  ringWrap.classList.toggle('is-escalated', runtime.currentStage > 1);

  if (!runtime.isPlayingClip) {
    ringFg.style.strokeDashoffset = '0';
    $('timer-seconds').textContent = runtime.isStartingPlayback
      ? '…'
      : runtime.isPlayingFull
      ? '▶'
      : `${currentSec} s`;
    $('timer-status').textContent = runtime.isStartingPlayback
      ? `Starte ab ${formatTime(startMs)}…`
      : runtime.isPlayingFull
      ? 'Song läuft frei weiter'
      : runtime.currentStage === 1
      ? 'Bereit zum Abspielen'
      : `Erweitert auf ${currentSec} Sekunden`;
  } else {
    $('timer-status').textContent = `Läuft ab ${formatTime(startMs)}…`;
  }

  // Unplayable track warning banner
  const unplayableBanner = $('unplayable-banner');
  if (unplayableBanner) {
    unplayableBanner.hidden = runtime.unplayableTrackId !== track.id;
  }

  // Reveal details
  $('reveal-cover').src = getTrackCover(track);
  $('reveal-title').textContent = track.name;
  $('reveal-artist').textContent = track.artists;
  $('reveal-album').textContent = [track.album, track.year].filter(Boolean).join(' · ') || 'Spotify Track';
  $('reveal-timer-bar').hidden = !runtime.isPlayingClip;

  // Play / Stop Button
  const playBtn = $('btn-play-clip');
  const playLabel = $('label-play-clip');
  const playIcon = $('icon-play-clip');
  if (runtime.isPlayingClip || runtime.isStartingPlayback) {
    playBtn.classList.add('is-stop');
    playLabel.textContent = runtime.isStartingPlayback ? 'Abbrechen…' : 'Stopp';
    playIcon.innerHTML = '<rect x="6" y="6" width="12" height="12" rx="2"/>';
  } else {
    playBtn.classList.remove('is-stop');
    playLabel.textContent = `Abspielen (${currentSec}s)`;
    playIcon.innerHTML = '<polygon points="6 4 20 12 6 20 6 4"/>';
  }

  // Escalate (+5s) Button
  const extendBtn = $('btn-extend-clip');
  const extendLabel = $('label-extend-clip');
  extendBtn.disabled = !canExtendFurther || runtime.isStartingPlayback;
  if (canExtendFurther) {
    extendLabel.textContent = `Länger: ${nextSec}s (+${state.settings.stepSec}s)`;
  } else {
    extendLabel.textContent = `Max. Länge (${maxAvailableSec}s)`;
  }

  // Secondary buttons
  $('label-toggle-reveal').textContent = runtime.isRevealed ? 'Verdecken' : 'Auflösung';
  $('label-play-full').textContent = runtime.isPlayingFull ? 'Pausieren' : 'Durchlaufen';

  // Update suggested points badge
  const pts = getSuggestedPoints();
  $('suggested-points-hint').textContent = state.settings.tieredPoints
    ? `Stufe ${runtime.currentStage}: +${pts} Pkt.`
    : 'Manuelle Punkte';

  renderQuickScoreboard();
}

function getTeamColorClass(color) {
  const idx = TEAM_COLORS.indexOf(color);
  return `team-color-${idx >= 0 ? idx : 0}`;
}

function renderQuickScoreboard() {
  const state = loadState();
  const container = $('quiz-teams-list');
  const suggested = getSuggestedPoints();

  if (!state.teams.length) {
    container.innerHTML = '<p class="muted-note">Noch keine Teams angelegt. Erstelle welche im Tab „Teams“.</p>';
    return;
  }

  container.innerHTML = state.teams
    .map(
      (team) => `
      <div class="quick-team-row">
        <div class="quick-team-identity">
          <span class="team-dot ${getTeamColorClass(team.color)}"></span>
          <span class="quick-team-name">${escapeHtml(team.name)}</span>
        </div>
        <div class="quick-team-controls">
          <button class="score-btn" type="button" data-score-team="${escapeHtml(team.id)}" data-delta="-1" aria-label="1 Punkt abziehen für ${escapeHtml(team.name)}">−1</button>
          <span class="quick-team-score">${team.score}</span>
          ${
            suggested > 1
              ? `<button class="score-btn" type="button" data-score-team="${escapeHtml(team.id)}" data-delta="1">+1</button>
                 <button class="score-btn accent" type="button" data-score-team="${escapeHtml(team.id)}" data-delta="${suggested}">+${suggested}</button>`
              : `<button class="score-btn accent" type="button" data-score-team="${escapeHtml(team.id)}" data-delta="1">+1</button>`
          }
        </div>
      </div>`
    )
    .join('');
}

function renderPrepView() {
  const tracks = getCurrentTracks();
  const state = loadState();
  const listEl = $('prep-tracks-list');
  const query = runtime.prepSearch.trim().toLowerCase();

  const customCount = tracks.filter((t) => getTrackStartMs(t.id) > 0).length;
  $('prep-configured-count').textContent = `${customCount} / ${tracks.length} gesetzt`;

  const filtered = query
    ? tracks.filter(
        (t) => t.name.toLowerCase().includes(query) || t.artists.toLowerCase().includes(query)
      )
    : tracks;

  if (!filtered.length) {
    listEl.innerHTML = `<div class="empty-card"><p>${
      tracks.length ? 'Kein Song passt zu deiner Suche.' : 'Keine Songs in dieser Playlist.'
    }</p></div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((track) => {
      const startMs = getTrackStartMs(track.id);
      const isCustom = startMs > 0;
      const isExpanded = runtime.expandedPrepTrackId === track.id;
      const maxStartMs = Math.max(0, track.durationMs - 5000);
      const isTesting = runtime.prepPlayingTrackId === track.id;
      const isStarting = runtime.prepStartingTrackId === track.id;
      const initSec = state.settings.initialDurationSec;

      return `
      <div class="prep-track-item ${isExpanded ? 'expanded' : ''}" data-prep-card="${escapeHtml(track.id)}">
        <button class="prep-track-summary" type="button" data-prep-toggle="${escapeHtml(track.id)}">
          <img class="prep-thumb" src="${escapeHtml(getTrackCover(track))}" alt="" loading="lazy" />
          <div class="prep-track-meta">
            <div class="prep-track-title">${escapeHtml(track.name)}</div>
            <div class="prep-track-artist">${escapeHtml(track.artists)} · ${formatTime(track.durationMs)}</div>
          </div>
          <span class="prep-offset-pill ${isCustom ? 'custom' : ''}">${formatTime(startMs)}</span>
        </button>
        ${
          isExpanded
            ? `
          <div class="prep-editor">
            <div class="slider-header">
              <span>Startzeit: <strong id="prep-time-val-${escapeHtml(track.id)}">${formatTime(startMs)}</strong></span>
              <span>Länge: ${formatTime(track.durationMs)}</span>
            </div>
            <input
              type="range"
              class="range-slider"
              min="0"
              max="${maxStartMs}"
              step="1000"
              value="${Math.min(startMs, maxStartMs)}"
              data-prep-slider="${escapeHtml(track.id)}"
              aria-label="Startzeit für ${escapeHtml(track.name)}"
            />
            <div class="nudge-row">
              <button class="nudge-btn" type="button" data-prep-nudge="${escapeHtml(track.id)}" data-delta="-10000">−10s</button>
              <button class="nudge-btn" type="button" data-prep-nudge="${escapeHtml(track.id)}" data-delta="-5000">−5s</button>
              <button class="nudge-btn" type="button" data-prep-nudge="${escapeHtml(track.id)}" data-delta="-1000">−1s</button>
              <button class="nudge-btn" type="button" data-prep-nudge="${escapeHtml(track.id)}" data-delta="1000">+1s</button>
              <button class="nudge-btn" type="button" data-prep-nudge="${escapeHtml(track.id)}" data-delta="5000">+5s</button>
              <button class="nudge-btn" type="button" data-prep-nudge="${escapeHtml(track.id)}" data-delta="10000">+10s</button>
            </div>
            <div class="prep-editor-actions">
              <button class="btn ${isTesting || isStarting ? 'btn-primary is-stop' : 'btn-primary'} btn-sm" type="button" data-prep-test="${escapeHtml(track.id)}" id="prep-test-btn-${escapeHtml(track.id)}">
                ${isStarting ? 'Starte…' : isTesting ? '■ Stopp' : `▶ ${initSec}s ab ${formatTime(startMs)} testen`}
              </button>
              <button class="btn btn-surface btn-sm" type="button" data-prep-freeplay="${escapeHtml(track.id)}">
                ▶ Ab 0:00 anhören
              </button>
            </div>
            <div class="prep-capture-row">
              <button class="btn btn-amber btn-sm" type="button" data-prep-capture="${escapeHtml(track.id)}">
                Aktuelle Stelle als Start
              </button>
              <button class="btn btn-surface btn-sm" type="button" data-prep-reset="${escapeHtml(track.id)}">
                0:00
              </button>
              <button class="btn btn-danger-subtle btn-sm" type="button" data-prep-hide="${escapeHtml(track.id)}" title="Song dauerhaft aus dem Quiz ausblenden">
                Ausblenden
              </button>
            </div>
          </div>`
            : ''
        }
      </div>`;
    })
    .join('');
}

function renderTeamsView() {
  const state = loadState();
  const picker = $('team-color-picker');
  picker.innerHTML = TEAM_COLORS.map(
    (c, idx) => `
    <button
      type="button"
      class="color-swatch team-color-${idx} ${c === runtime.newTeamColor ? 'selected' : ''}"
      data-pick-color="${c}"
      aria-label="Farbe wählen"
    ></button>`
  ).join('');

  const sorted = [...state.teams].sort((a, b) => b.score - a.score);
  const listEl = $('teams-full-list');

  if (!sorted.length) {
    listEl.innerHTML = '<div class="empty-card"><p>Füge oben mindestens ein Team hinzu.</p></div>';
    return;
  }

  listEl.innerHTML = sorted
    .map(
      (team, idx) => `
      <div class="team-manage-card">
        <div class="team-manage-info">
          <span class="team-rank-badge ${idx === 0 && team.score > 0 ? 'first' : ''}">${idx + 1}</span>
          <span class="team-dot ${getTeamColorClass(team.color)}"></span>
          <span class="team-manage-name">${escapeHtml(team.name)}</span>
        </div>
        <div class="quick-team-controls">
          <button class="score-btn" type="button" data-score-team="${escapeHtml(team.id)}" data-delta="-1">−1</button>
          <span class="quick-team-score">${team.score}</span>
          <button class="score-btn accent" type="button" data-score-team="${escapeHtml(team.id)}" data-delta="1">+1</button>
          <button class="score-btn" type="button" data-delete-team="${escapeHtml(team.id)}" title="Team löschen" aria-label="${escapeHtml(team.name)} löschen">✕</button>
        </div>
      </div>`
    )
    .join('');
}

function renderSetupView() {
  const state = loadState();
  const mode = getActiveMode();
  const connected = isSpotifyConnected();
  const auth = getStoredAuth();

  $('btn-mode-demo').classList.toggle('active', mode === 'demo');
  $('btn-mode-spotify').classList.toggle('active', mode === 'spotify');

  $('redirect-uri-display').value = getRedirectUri();
  if ($('spotify-client-id') !== document.activeElement) {
    $('spotify-client-id').value = state.clientId || '';
  }

  const badge = $('spotify-status-badge');
  const statusText = $('spotify-status-text');
  const connectedBox = $('spotify-connected-box');

  if (connected) {
    badge.textContent = 'Verbunden';
    badge.className = 'badge badge-green';
    statusText.textContent = 'Spotify Web API ist bereit.';
    connectedBox.hidden = false;
    $('spotify-user-name').textContent = auth?.user?.name || 'Spotify Account';
    $('spotify-user-plan').textContent =
      auth?.user?.product === 'premium'
        ? 'Spotify Premium aktiv ✓'
        : 'Spotify Web API verbunden ✓';
    $('btn-spotify-login').textContent = 'Erneut mit Spotify verbinden';
  } else {
    badge.textContent = 'Getrennt';
    badge.className = 'badge badge-muted';
    statusText.textContent = 'Trage deine Spotify Client-ID ein und melde dich an.';
    connectedBox.hidden = true;
    $('btn-spotify-login').textContent = 'Mit Spotify verbinden';
  }

  // Devices list
  const devList = $('devices-list');
  if (!connected) {
    devList.innerHTML = '<p class="muted-note">Verbinde dich zuerst mit Spotify, um deine aktiven Geräte zu sehen.</p>';
  } else if (!runtime.devices.length) {
    devList.innerHTML =
      '<p class="muted-note">Kein aktives Gerät gefunden. Öffne kurz Spotify auf Handy, PC oder Lautsprecher und tippe auf „Aktualisieren“.</p>';
  } else {
    devList.innerHTML = runtime.devices
      .map((d) => {
        const isSelected = d.id === state.selectedDeviceId;
        return `
        <button class="device-option ${isSelected ? 'active' : ''}" type="button" data-select-device="${escapeHtml(d.id)}">
          <div>
            <strong>${escapeHtml(d.name)}</strong>
            <div class="card-sub">${escapeHtml(d.type)}${d.is_active ? ' · Aktiv' : ''}</div>
          </div>
          <span class="badge ${isSelected ? 'badge-green' : 'badge-muted'}">${isSelected ? 'Gewählt' : 'Wählen'}</span>
        </button>`;
      })
      .join('');
  }

  // Quiz timing settings
  $('setting-initial-sec').value = String(state.settings.initialDurationSec);
  $('setting-step-sec').value = String(state.settings.stepSec);
  $('setting-tiered-points').checked = Boolean(state.settings.tieredPoints);

  // Hidden tracks restore section
  const hiddenCount = (state.hiddenTrackIds || []).length;
  const hiddenBox = $('hidden-tracks-box');
  if (hiddenBox) {
    hiddenBox.hidden = hiddenCount === 0;
    $('hidden-tracks-label').textContent =
      hiddenCount === 1 ? '1 Song dauerhaft ausgeblendet' : `${hiddenCount} Songs dauerhaft ausgeblendet`;
  }
}

function renderQueueModal() {
  const modal = $('queue-modal');
  if (modal.hidden) return;

  const state = loadState();
  const tracks = getCurrentTracks();
  const session = ensureSessionForPlaylist(state.selectedPlaylistId, tracks);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  $('queue-list').innerHTML = session.order
    .map((id, idx) => {
      const track = trackMap.get(id);
      if (!track) return '';
      const isCurrent = idx === session.currentIndex;
      const isPlayed = session.playedIds.includes(id);
      const showTitle = isPlayed || (isCurrent && runtime.isRevealed);
      const startMs = getTrackStartMs(id);

      return `
      <button class="queue-item ${isCurrent ? 'current' : ''} ${isPlayed ? 'played' : ''}" type="button" data-jump-index="${idx}">
        <div class="queue-item-left">
          <span class="queue-num">#${idx + 1}</span>
          <div>
            <div class="queue-title">${showTitle ? escapeHtml(`${track.name} – ${track.artists}`) : 'Verdeckter Quiz-Song'}</div>
            <div class="card-sub">Startzeit: ${formatTime(startMs)}</div>
          </div>
        </div>
        <span class="badge ${isCurrent ? 'badge-green' : isPlayed ? 'badge-amber' : 'badge-muted'}">
          ${isCurrent ? 'Aktuell' : isPlayed ? 'Gespielt' : 'Offen'}
        </span>
      </button>`;
    })
    .join('');
}

function renderAll() {
  renderHeader();
  renderPlaylistSelects();
  renderQuizStage();
  if (runtime.activeTab === 'prep') renderPrepView();
  if (runtime.activeTab === 'teams') renderTeamsView();
  if (runtime.activeTab === 'setup') renderSetupView();
  renderQueueModal();
}

// ==================== NAVIGATION & ACTIONS ====================

function switchTab(tabName) {
  runtime.activeTab = tabName;
  document.querySelectorAll('.view').forEach((v) => {
    const active = v.id === `view-${tabName}`;
    v.hidden = !active;
    v.classList.toggle('active', active);
  });
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  window.scrollTo(0, 0);
  renderAll();
}

async function selectPlaylist(playlistId) {
  await stopAllPlayback(true);
  runtime.currentStage = 1;
  runtime.isRevealed = false;
  runtime.unplayableTrackId = null;
  runtime.expandedPrepTrackId = null;
  updateState({ selectedPlaylistId: playlistId });
  await loadTracksForPlaylist(playlistId);
  renderAll();
}

async function advanceToNextSong() {
  await stopAllPlayback(true);
  const state = loadState();
  const tracks = getCurrentTracks();
  if (!tracks.length) return;

  const session = ensureSessionForPlaylist(state.selectedPlaylistId, tracks);
  const currentId = session.order[session.currentIndex];
  const playedSet = new Set(session.playedIds);
  if (currentId) playedSet.add(currentId);

  // Nächsten noch nicht gespielten Song suchen, sonst zyklisch weiter
  let nextIdx = -1;
  for (let offset = 1; offset <= session.order.length; offset++) {
    const candidateIdx = (session.currentIndex + offset) % session.order.length;
    if (!playedSet.has(session.order[candidateIdx])) {
      nextIdx = candidateIdx;
      break;
    }
  }

  if (nextIdx === -1) {
    nextIdx = (session.currentIndex + 1) % session.order.length;
    showToast('Alle Songs dieser Playlist wurden schon gespielt! Du kannst die Runde neu mischen.', 'success', 4200);
  }

  updateState((s) => ({
    ...s,
    sessions: {
      ...s.sessions,
      [state.selectedPlaylistId]: {
        ...session,
        currentIndex: nextIdx,
        playedIds: Array.from(playedSet),
      },
    },
  }));

  runtime.currentStage = 1;
  runtime.isRevealed = false;
  runtime.unplayableTrackId = null;
  renderAll();
}

async function reshuffleCurrentSession(resetPlayed = false) {
  await stopAllPlayback(true);
  const state = loadState();
  const tracks = getCurrentTracks();
  if (!tracks.length) return;

  const session = ensureSessionForPlaylist(state.selectedPlaylistId, tracks);
  if (resetPlayed) {
    updateState((s) => ({
      ...s,
      sessions: {
        ...s.sessions,
        [state.selectedPlaylistId]: {
          order: shuffleArray(tracks.map((t) => t.id)),
          currentIndex: 0,
          playedIds: [],
          shuffled: true,
        },
      },
    }));
    showToast('Runde zurückgesetzt und neu gemischt.', 'success');
  } else {
    // Bereits gespielte behalten, verbleibende neu mischen
    const played = session.playedIds.filter((id) => tracks.some((t) => t.id === id));
    const remaining = shuffleArray(tracks.map((t) => t.id).filter((id) => !played.includes(id)));
    const newOrder = [...remaining, ...played];
    updateState((s) => ({
      ...s,
      sessions: {
        ...s.sessions,
        [state.selectedPlaylistId]: {
          order: newOrder,
          currentIndex: 0,
          playedIds: played,
          shuffled: true,
        },
      },
    }));
    showToast('Offene Songs wurden neu gemischt.', 'success');
  }

  runtime.currentStage = 1;
  runtime.isRevealed = false;
  renderAll();
}

function adjustTeamScore(teamId, delta) {
  updateState((s) => ({
    ...s,
    teams: s.teams.map((t) =>
      t.id === teamId ? { ...t, score: Math.max(0, t.score + delta) } : t
    ),
  }));
  renderQuickScoreboard();
  if (runtime.activeTab === 'teams') renderTeamsView();
}

// ==================== PREP ACTIONS ====================

async function hideTrackAndRefresh(trackId, advanceQuiz = false) {
  await stopAllPlayback(true);
  hideTrack(trackId);
  runtime.unplayableTrackId = null;
  if (runtime.expandedPrepTrackId === trackId) {
    runtime.expandedPrepTrackId = null;
  }
  const state = loadState();
  ensureSessionForPlaylist(state.selectedPlaylistId, getCurrentTracks());
  if (advanceQuiz) {
    runtime.currentStage = 1;
    runtime.isRevealed = false;
  }
  renderAll();
  showToast('Song dauerhaft ausgeblendet.', 'success');
}

async function testPrepTrack(trackId) {
  const track = getCurrentTracks().find((t) => t.id === trackId);
  if (!track) return;

  if (runtime.prepPlayingTrackId === trackId || runtime.prepStartingTrackId === trackId) {
    await stopAllPlayback();
    return;
  }

  await stopAllPlayback(true);
  const gen = ++runtime.playGeneration;
  const isCancelled = () => runtime.playGeneration !== gen;

  const startMs = getTrackStartMs(trackId);
  const durationMs = loadState().settings.initialDurationSec * 1000;

  try {
    if (getActiveMode() === 'demo') {
      demoPlayer.play(track, startMs);
    } else {
      runtime.prepStartingTrackId = trackId;
      renderPrepView();
      await playTrackAt(track.uri, startMs, loadState().selectedDeviceId, isCancelled);
      if (isCancelled()) return;
      runtime.prepStartingTrackId = null;
    }
    runtime.prepPlayingTrackId = trackId;
    renderPrepView();

    runtime.prepTestTimerId = window.setTimeout(async () => {
      if (isCancelled()) return;
      await stopAllPlayback(true);
    }, durationMs);
  } catch (err) {
    if (isCancelled()) return;
    runtime.prepStartingTrackId = null;
    runtime.prepPlayingTrackId = null;
    renderPrepView();
    if (err.code === 'TRACK_UNPLAYABLE') {
      showToast(
        'Song von Spotify gesperrt / nicht abspielbar – tippe auf „Ausblenden“, um ihn aus dem Quiz zu entfernen.',
        'error',
        6000
      );
    } else {
      showToast(err.message, 'error', 4500);
    }
  }
}

async function freePlayPrepTrack(trackId) {
  const track = getCurrentTracks().find((t) => t.id === trackId);
  if (!track) return;

  await stopAllPlayback(true);
  const gen = ++runtime.playGeneration;
  const isCancelled = () => runtime.playGeneration !== gen;

  try {
    if (getActiveMode() === 'demo') {
      demoPlayer.play(track, 0);
    } else {
      runtime.prepStartingTrackId = trackId;
      renderPrepView();
      await playTrackAt(track.uri, 0, loadState().selectedDeviceId, isCancelled);
      if (isCancelled()) return;
      runtime.prepStartingTrackId = null;
    }
    runtime.prepPlayingTrackId = trackId;
    renderPrepView();
    showToast('Song läuft ab 0:00. Tippe an der gewünschten Stelle auf „Aktuelle Stelle als Start“.', 'info', 4200);
  } catch (err) {
    if (isCancelled()) return;
    runtime.prepStartingTrackId = null;
    runtime.prepPlayingTrackId = null;
    renderPrepView();
    if (err.code === 'TRACK_UNPLAYABLE') {
      showToast(
        'Song von Spotify gesperrt / nicht abspielbar – tippe auf „Ausblenden“, um ihn aus dem Quiz zu entfernen.',
        'error',
        6000
      );
    } else {
      showToast(err.message, 'error', 4500);
    }
  }
}

async function captureCurrentPositionForTrack(trackId) {
  const track = getCurrentTracks().find((t) => t.id === trackId);
  if (!track) return;

  try {
    let posMs = 0;
    if (getActiveMode() === 'demo') {
      posMs = demoPlayer.getPositionMs();
    } else {
      const playback = await getPlaybackState();
      if (!playback || typeof playback.progress_ms !== 'number') {
        showToast('Keine aktive Spotify-Wiedergabe erkannt. Spiele den Song zuerst kurz an.', 'error');
        return;
      }
      posMs = playback.progress_ms;
    }

    const maxStart = Math.max(0, track.durationMs - 5000);
    const snapped = Math.min(maxStart, Math.round(posMs / 1000) * 1000);
    setTrackStartMs(trackId, snapped);
    await stopAllPlayback(true);
    renderPrepView();
    showToast(`Startzeit auf ${formatTime(snapped)} gespeichert!`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==================== EVENT WIRING ====================

function bindEvents() {
  // Bottom Nav
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Header Device Chip -> jump to setup devices
  $('header-device-btn').addEventListener('click', () => {
    switchTab('setup');
    if (getActiveMode() === 'spotify') {
      refreshDevices(true);
    }
  });

  // Playlist selects
  $('quiz-playlist-select').addEventListener('change', (e) => selectPlaylist(e.target.value));
  $('prep-playlist-select').addEventListener('change', (e) => selectPlaylist(e.target.value));

  // Live Quiz Controls
  $('btn-play-clip').addEventListener('click', () => {
    if (runtime.isPlayingClip || runtime.isStartingPlayback) {
      stopAllPlayback();
    } else {
      playCurrentQuizClip(runtime.currentStage);
    }
  });

  $('btn-extend-clip').addEventListener('click', () => {
    playCurrentQuizClip(runtime.currentStage + 1);
  });

  $('btn-hide-current-track').addEventListener('click', () => {
    const track = getCurrentQuizTrack();
    if (track) hideTrackAndRefresh(track.id, true);
  });

  $('btn-reset-stage').addEventListener('click', async () => {
    await stopAllPlayback(true);
    runtime.currentStage = 1;
    renderQuizStage();
  });

  $('btn-toggle-reveal').addEventListener('click', () => {
    runtime.isRevealed = !runtime.isRevealed;
    renderQuizStage();
  });

  $('btn-play-full').addEventListener('click', () => playCurrentTrackContinuous());
  $('btn-next-song').addEventListener('click', () => advanceToNextSong());
  $('btn-reshuffle').addEventListener('click', () => reshuffleCurrentSession(false));
  $('btn-empty-go-setup').addEventListener('click', () => switchTab('setup'));

  // Queue Modal
  $('btn-open-queue').addEventListener('click', () => {
    $('queue-modal').hidden = false;
    renderQueueModal();
  });
  $('btn-close-queue').addEventListener('click', () => {
    $('queue-modal').hidden = true;
  });
  $('queue-modal').addEventListener('click', (e) => {
    if (e.target === $('queue-modal')) $('queue-modal').hidden = true;
  });
  $('btn-queue-shuffle').addEventListener('click', () => reshuffleCurrentSession(false));
  $('btn-queue-reset').addEventListener('click', () => reshuffleCurrentSession(true));
  $('queue-list').addEventListener('click', async (e) => {
    const item = e.target.closest('[data-jump-index]');
    if (!item) return;
    const idx = Number(item.dataset.jumpIndex);
    const state = loadState();
    await stopAllPlayback(true);
    updateState((s) => ({
      ...s,
      sessions: {
        ...s.sessions,
        [state.selectedPlaylistId]: {
          ...s.sessions[state.selectedPlaylistId],
          currentIndex: idx,
        },
      },
    }));
    runtime.currentStage = 1;
    runtime.isRevealed = false;
    runtime.unplayableTrackId = null;
    $('queue-modal').hidden = true;
    renderAll();
  });

  // Delegated Score Buttons (Quick Scoreboard + Teams Tab)
  document.addEventListener('click', (e) => {
    const scoreBtn = e.target.closest('[data-score-team]');
    if (scoreBtn) {
      adjustTeamScore(scoreBtn.dataset.scoreTeam, Number(scoreBtn.dataset.delta));
      return;
    }

    const delBtn = e.target.closest('[data-delete-team]');
    if (delBtn) {
      const id = delBtn.dataset.deleteTeam;
      updateState((s) => ({ ...s, teams: s.teams.filter((t) => t.id !== id) }));
      renderTeamsView();
      renderQuickScoreboard();
      return;
    }

    const colorBtn = e.target.closest('[data-pick-color]');
    if (colorBtn) {
      runtime.newTeamColor = colorBtn.dataset.pickColor;
      renderTeamsView();
      return;
    }

    const devBtn = e.target.closest('[data-select-device]');
    if (devBtn) {
      updateState({ selectedDeviceId: devBtn.dataset.selectDevice });
      renderHeader();
      renderSetupView();
      showToast('Wiedergabegerät ausgewählt.', 'success');
    }
  });

  // Prep Search & Delegated Controls
  $('prep-search-input').addEventListener('input', (e) => {
    runtime.prepSearch = e.target.value;
    renderPrepView();
  });
  $('btn-prep-refresh').addEventListener('click', async () => {
    await loadPlaylistsAndTracks(true);
    showToast('Playlists & Songs aktualisiert.', 'success');
  });

  $('prep-tracks-list').addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-prep-toggle]');
    if (toggleBtn) {
      const id = toggleBtn.dataset.prepToggle;
      runtime.expandedPrepTrackId = runtime.expandedPrepTrackId === id ? null : id;
      renderPrepView();
      return;
    }

    const nudgeBtn = e.target.closest('[data-prep-nudge]');
    if (nudgeBtn) {
      const id = nudgeBtn.dataset.prepNudge;
      const delta = Number(nudgeBtn.dataset.delta);
      const track = getCurrentTracks().find((t) => t.id === id);
      if (!track) return;
      const maxStart = Math.max(0, track.durationMs - 5000);
      const next = Math.min(maxStart, Math.max(0, getTrackStartMs(id) + delta));
      setTrackStartMs(id, next);
      renderPrepView();
      return;
    }

    const testBtn = e.target.closest('[data-prep-test]');
    if (testBtn) {
      testPrepTrack(testBtn.dataset.prepTest);
      return;
    }

    const freeBtn = e.target.closest('[data-prep-freeplay]');
    if (freeBtn) {
      freePlayPrepTrack(freeBtn.dataset.prepFreeplay);
      return;
    }

    const capBtn = e.target.closest('[data-prep-capture]');
    if (capBtn) {
      captureCurrentPositionForTrack(capBtn.dataset.prepCapture);
      return;
    }

    const resetBtn = e.target.closest('[data-prep-reset]');
    if (resetBtn) {
      setTrackStartMs(resetBtn.dataset.prepReset, 0);
      renderPrepView();
      showToast('Startzeit auf 0:00 zurückgesetzt.');
      return;
    }

    const hideBtn = e.target.closest('[data-prep-hide]');
    if (hideBtn) {
      hideTrackAndRefresh(hideBtn.dataset.prepHide, false);
    }
  });

  $('prep-tracks-list').addEventListener('input', (e) => {
    const slider = e.target.closest('[data-prep-slider]');
    if (!slider) return;
    const id = slider.dataset.prepSlider;
    const ms = Number(slider.value);
    setTrackStartMs(id, ms);
    const valEl = $(`prep-time-val-${id}`);
    if (valEl) valEl.textContent = formatTime(ms);
    const card = slider.closest('.prep-track-item');
    const pill = card?.querySelector('.prep-offset-pill');
    if (pill) {
      pill.textContent = formatTime(ms);
      pill.classList.toggle('custom', ms > 0);
    }
    const testBtn = $(`prep-test-btn-${id}`);
    if (testBtn && runtime.prepPlayingTrackId !== id && runtime.prepStartingTrackId !== id) {
      const initSec = loadState().settings.initialDurationSec;
      testBtn.textContent = `▶ ${initSec}s ab ${formatTime(ms)} testen`;
    }
  });

  // Teams Form
  $('add-team-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('new-team-name');
    const name = input.value.trim();
    if (!name) return;
    const nextColorIdx = (TEAM_COLORS.indexOf(runtime.newTeamColor) + 1) % TEAM_COLORS.length;
    updateState((s) => ({
      ...s,
      teams: [
        ...s.teams,
        {
          id: `team-${Date.now()}`,
          name,
          score: 0,
          color: runtime.newTeamColor,
        },
      ],
    }));
    input.value = '';
    runtime.newTeamColor = TEAM_COLORS[nextColorIdx];
    renderTeamsView();
    renderQuickScoreboard();
    showToast(`„${name}“ hinzugefügt.`, 'success');
  });

  $('btn-reset-scores').addEventListener('click', () => {
    updateState((s) => ({
      ...s,
      teams: s.teams.map((t) => ({ ...t, score: 0 })),
    }));
    renderTeamsView();
    renderQuickScoreboard();
    showToast('Alle Team-Punkte auf 0 gesetzt.');
  });

  // Setup & Settings
  $('btn-mode-demo').addEventListener('click', async () => {
    await stopAllPlayback(true);
    updateState({ mode: 'demo' });
    await loadPlaylistsAndTracks(true);
    showToast('Demo-Modus aktiv.');
  });

  $('btn-mode-spotify').addEventListener('click', async () => {
    if (!isSpotifyConnected()) {
      showToast('Bitte verbinde zuerst unten deinen Spotify-Account.', 'info');
      return;
    }
    await stopAllPlayback(true);
    updateState({ mode: 'spotify' });
    await refreshDevices(false);
    await loadPlaylistsAndTracks(true);
    showToast('Spotify-Modus aktiv!', 'success');
  });

  $('spotify-client-id').addEventListener('input', (e) => {
    updateState({ clientId: e.target.value.trim() });
  });

  $('btn-copy-redirect').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getRedirectUri());
      showToast('Redirect URI kopiert!', 'success');
    } catch {
      $('redirect-uri-display').select();
      document.execCommand('copy');
      showToast('Redirect URI kopiert!', 'success');
    }
  });

  $('btn-spotify-login').addEventListener('click', async () => {
    const clientId = $('spotify-client-id').value.trim();
    updateState({ clientId });
    try {
      await startSpotifyLogin(clientId);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('btn-spotify-logout').addEventListener('click', async () => {
    await stopAllPlayback(true);
    clearSpotifyAuth();
    updateState({ mode: 'demo' });
    await loadPlaylistsAndTracks(true);
    showToast('Spotify-Verbindung getrennt.');
  });

  $('btn-refresh-devices').addEventListener('click', () => refreshDevices(true));

  $('setting-initial-sec').addEventListener('change', (e) => {
    const val = Math.min(60, Math.max(3, Number(e.target.value) || 10));
    updateState((s) => ({ ...s, settings: { ...s.settings, initialDurationSec: val } }));
    renderQuizStage();
  });

  $('setting-step-sec').addEventListener('change', (e) => {
    const val = Math.min(30, Math.max(1, Number(e.target.value) || 5));
    updateState((s) => ({ ...s, settings: { ...s.settings, stepSec: val } }));
    renderQuizStage();
  });

  $('setting-tiered-points').addEventListener('change', (e) => {
    updateState((s) => ({ ...s, settings: { ...s.settings, tieredPoints: e.target.checked } }));
    renderQuizStage();
  });

  // Backup Export / Import
  $('btn-export-backup').addEventListener('click', () => {
    const json = exportBackupData();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `beatcheck-quiz-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup-Datei heruntergeladen!', 'success');
  });

  $('input-import-backup').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importBackupData(text);
      renderAll();
      showToast('Backup erfolgreich importiert!', 'success');
    } catch (err) {
      showToast(`Import fehlgeschlagen: ${err.message}`, 'error');
    }
    e.target.value = '';
  });

  $('btn-restore-hidden').addEventListener('click', () => {
    clearHiddenTracks();
    const state = loadState();
    ensureSessionForPlaylist(state.selectedPlaylistId, getCurrentTracks());
    renderAll();
    showToast('Alle ausgeblendeten Songs wurden wiederhergestellt.', 'success');
  });

  $('btn-lock-app').addEventListener('click', async () => {
    await stopAllPlayback(true);
    localStorage.removeItem(GATE_STORAGE_KEY);
    $('app-shell').hidden = true;
    $('access-gate').hidden = false;
    $('gate-input').value = '';
    $('gate-error').hidden = true;
    $('gate-input').focus();
  });
}

// ==================== PRIVATE ACCESS GATE ====================

const GATE_STORAGE_KEY = 'beatcheck_gate_unlocked_v1';
const GATE_SALT = '156cc6c3413343b0804921255287df7e';
const GATE_HASH = '8110747cbeb7eb027542f2c2b639461bf6c71d2fadbeb3b8e562d365402697e2';

let appInitialized = false;

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function initApp() {
  if (appInitialized) {
    renderAll();
    return;
  }
  appInitialized = true;
  bindEvents();

  // Service Worker registrieren (PWA)
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Spotify OAuth Callback prüfen
  const state = loadState();
  try {
    const cbResult = await handleSpotifyCallbackIfPresent(state.clientId);
    if (cbResult.handled) {
      updateState({ mode: 'spotify' });
      showToast('Erfolgreich mit Spotify verbunden!', 'success', 4000);
    }
  } catch (err) {
    showToast(err.message, 'error', 6000);
  }

  if (getActiveMode() === 'spotify') {
    await refreshDevices(false);
  }

  await loadPlaylistsAndTracks(true);
}

function showUnlockedApp() {
  $('access-gate').hidden = true;
  $('app-shell').hidden = false;
  initApp();
}

function initAccessGate() {
  // Service Worker sofort registrieren, damit Updates auch direkt am Sperrbildschirm greifen
  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js?v=5').catch(() => {});
  }

  const inputEl = $('gate-input');
  const unlockBtn = $('btn-gate-unlock');
  const toggleBtn = $('btn-gate-toggle');
  const errorEl = $('gate-error');

  const EYE_OPEN_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

  toggleBtn.addEventListener('click', () => {
    const showText = inputEl.type === 'password';
    inputEl.type = showText ? 'text' : 'password';
    toggleBtn.title = showText ? 'Code verbergen' : 'Code anzeigen';
    toggleBtn.classList.toggle('is-active', showText);
    toggleBtn.innerHTML = showText ? EYE_OFF_SVG : EYE_OPEN_SVG;
  });

  const attemptUnlock = async () => {
    const normalized = inputEl.value.trim().toLowerCase();
    if (!normalized) {
      errorEl.textContent = 'Bitte gib den Zugangscode ein.';
      errorEl.hidden = false;
      return;
    }

    unlockBtn.disabled = true;
    errorEl.hidden = true;

    try {
      const candidateHash = await sha256Hex(`${GATE_SALT}:${normalized}`);
      if (candidateHash === GATE_HASH) {
        localStorage.setItem(GATE_STORAGE_KEY, GATE_HASH);
        inputEl.value = '';
        showUnlockedApp();
      } else {
        await new Promise((r) => window.setTimeout(r, 350));
        errorEl.textContent = 'Zugangscode stimmt nicht.';
        errorEl.hidden = false;
        inputEl.select();
      }
    } finally {
      unlockBtn.disabled = false;
    }
  };

  unlockBtn.addEventListener('click', attemptUnlock);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      attemptUnlock();
    }
  });

  if (localStorage.getItem(GATE_STORAGE_KEY) === GATE_HASH) {
    showUnlockedApp();
  } else {
    inputEl.focus();
  }
}

initAccessGate();
