// storage.js — Lokale Datenspeicherung + Export/Import für BeatCheck Quiz

const STORAGE_KEY = 'beatcheck_quiz_state_v1';

export const TEAM_COLORS = [
  '#1DB954', // Emerald
  '#E5A93B', // Warm Amber
  '#5B9CF6', // Sky Blue
  '#E06C62', // Coral
  '#D97BA6', // Rose
  '#38BFA7', // Teal
];

const DEFAULT_STATE = {
  clientId: '',
  mode: 'demo', // 'demo' | 'spotify'
  selectedPlaylistId: 'demo-classics',
  selectedDeviceId: '',
  // Startzeiten in Millisekunden pro Track-ID (persistiert über alle Playlists hinweg)
  startTimes: {
    'demo-1': 42000,
    'demo-2': 58000,
    'demo-3': 31000,
    'demo-4': 49000,
    'demo-5': 15000,
    'demo-6': 64000,
    'demo-7': 24000,
    'demo-8': 52000,
  },
  settings: {
    initialDurationSec: 10,
    stepSec: 5,
    tieredPoints: true, // schlägt 3 / 2 / 1 Punkte je nach Stufe vor
  },
  teams: [
    { id: 'team-1', name: 'Team Vinyl', score: 0, color: TEAM_COLORS[0] },
    { id: 'team-2', name: 'Team Kassette', score: 0, color: TEAM_COLORS[1] },
  ],
  // Pro Playlist-ID: { order: string[], currentIndex: number, playedIds: string[], shuffled: boolean }
  sessions: {},
  // Manuell oder nach Fehler dauerhaft ausgeblendete (z. B. gesperrte) Track-IDs
  hiddenTrackIds: [],
};

let stateCache = null;

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function loadState() {
  if (stateCache) return stateCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      stateCache = deepClone(DEFAULT_STATE);
      return stateCache;
    }
    const parsed = JSON.parse(raw);
    stateCache = {
      ...deepClone(DEFAULT_STATE),
      ...parsed,
      settings: {
        ...DEFAULT_STATE.settings,
        ...(parsed.settings || {}),
      },
      startTimes: {
        ...DEFAULT_STATE.startTimes,
        ...(parsed.startTimes || {}),
      },
      teams: Array.isArray(parsed.teams) && parsed.teams.length > 0
        ? parsed.teams
        : deepClone(DEFAULT_STATE.teams),
      sessions: parsed.sessions || {},
      hiddenTrackIds: Array.isArray(parsed.hiddenTrackIds) ? parsed.hiddenTrackIds : [],
    };
    return stateCache;
  } catch (err) {
    console.warn('Konnte gespeicherten Zustand nicht laden, nutze Standardwerte:', err);
    stateCache = deepClone(DEFAULT_STATE);
    return stateCache;
  }
}

export function saveState(nextState) {
  stateCache = nextState;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stateCache));
  } catch (err) {
    console.error('Speichern in localStorage fehlgeschlagen:', err);
  }
}

export function updateState(updater) {
  const current = loadState();
  const updated = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
  saveState(updated);
  return updated;
}

export function getTrackStartMs(trackId) {
  const state = loadState();
  const val = state.startTimes[trackId];
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : 0;
}

export function setTrackStartMs(trackId, ms) {
  const clamped = Math.max(0, Math.round(ms));
  return updateState((s) => ({
    ...s,
    startTimes: {
      ...s.startTimes,
      [trackId]: clamped,
    },
  }));
}

export function isTrackHidden(trackId) {
  const state = loadState();
  return state.hiddenTrackIds.includes(trackId);
}

export function hideTrack(trackId) {
  if (!trackId) return loadState();
  return updateState((s) => {
    if (s.hiddenTrackIds.includes(trackId)) return s;
    return {
      ...s,
      hiddenTrackIds: [...s.hiddenTrackIds, trackId],
    };
  });
}

export function clearHiddenTracks() {
  return updateState((s) => ({
    ...s,
    hiddenTrackIds: [],
  }));
}

export function exportBackupData() {
  const s = loadState();
  const payload = {
    app: 'BeatCheck Quiz',
    version: 2,
    exportedAt: new Date().toISOString(),
    clientId: s.clientId,
    startTimes: s.startTimes,
    settings: s.settings,
    teams: s.teams,
    sessions: s.sessions,
    hiddenTrackIds: s.hiddenTrackIds,
  };
  return JSON.stringify(payload, null, 2);
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeStartTimes(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [key, val] of Object.entries(obj)) {
    if (FORBIDDEN_KEYS.has(key) || typeof key !== 'string' || key.length > 80) continue;
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 7200000) {
      out[key] = Math.round(val);
    }
  }
  return out;
}

function sanitizeTeams(list) {
  if (!Array.isArray(list)) return null;
  const cleaned = [];
  for (const item of list.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 32) : '';
    if (!name) continue;
    const color = TEAM_COLORS.includes(item.color) ? item.color : TEAM_COLORS[cleaned.length % TEAM_COLORS.length];
    const score = typeof item.score === 'number' && Number.isFinite(item.score)
      ? Math.max(0, Math.min(9999, Math.round(item.score)))
      : 0;
    const id = typeof item.id === 'string' && item.id.length <= 64 ? item.id : `team-${Date.now()}-${cleaned.length}`;
    cleaned.push({ id, name, score, color });
  }
  return cleaned.length > 0 ? cleaned : null;
}

function sanitizeSessions(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [playlistId, sess] of Object.entries(obj)) {
    if (FORBIDDEN_KEYS.has(playlistId) || typeof playlistId !== 'string' || playlistId.length > 80) continue;
    if (!sess || typeof sess !== 'object' || !Array.isArray(sess.order)) continue;
    const order = sess.order.filter((id) => typeof id === 'string' && id.length <= 80).slice(0, 500);
    const playedIds = Array.isArray(sess.playedIds)
      ? sess.playedIds.filter((id) => typeof id === 'string' && order.includes(id))
      : [];
    const currentIndex = typeof sess.currentIndex === 'number' && Number.isFinite(sess.currentIndex)
      ? Math.max(0, Math.min(Math.max(0, order.length - 1), Math.floor(sess.currentIndex)))
      : 0;
    out[playlistId] = { order, playedIds, currentIndex, shuffled: Boolean(sess.shuffled) };
  }
  return out;
}

export function importBackupData(jsonText) {
  if (typeof jsonText !== 'string' || jsonText.length > 2_000_000) {
    throw new Error('Backup-Datei ist zu groß oder ungültig.');
  }
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Ungültige Backup-Datei.');
  }
  const current = loadState();
  const safeClientId =
    typeof parsed.clientId === 'string' && /^[a-zA-Z0-9]{16,64}$/.test(parsed.clientId.trim())
      ? parsed.clientId.trim()
      : current.clientId;

  const incomingHidden = Array.isArray(parsed.hiddenTrackIds)
    ? parsed.hiddenTrackIds.filter((id) => typeof id === 'string' && id.length <= 80).slice(0, 1000)
    : [];
  const mergedHidden = Array.from(new Set([...(current.hiddenTrackIds || []), ...incomingHidden]));

  const incomingSettings = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {};
  const initialDurationSec =
    typeof incomingSettings.initialDurationSec === 'number' && Number.isFinite(incomingSettings.initialDurationSec)
      ? Math.min(60, Math.max(3, Math.round(incomingSettings.initialDurationSec)))
      : current.settings.initialDurationSec;
  const stepSec =
    typeof incomingSettings.stepSec === 'number' && Number.isFinite(incomingSettings.stepSec)
      ? Math.min(30, Math.max(1, Math.round(incomingSettings.stepSec)))
      : current.settings.stepSec;
  const tieredPoints =
    typeof incomingSettings.tieredPoints === 'boolean'
      ? incomingSettings.tieredPoints
      : current.settings.tieredPoints;

  const merged = {
    ...current,
    clientId: safeClientId,
    startTimes: {
      ...current.startTimes,
      ...sanitizeStartTimes(parsed.startTimes),
    },
    settings: { initialDurationSec, stepSec, tieredPoints },
    teams: sanitizeTeams(parsed.teams) || current.teams,
    sessions: {
      ...current.sessions,
      ...sanitizeSessions(parsed.sessions),
    },
    hiddenTrackIds: mergedHidden,
  };
  saveState(merged);
  return merged;
}

export function formatTime(ms) {
  const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
