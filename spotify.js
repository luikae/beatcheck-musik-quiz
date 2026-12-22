// spotify.js — Spotify Web API Client mit PKCE-OAuth (ohne Client Secret, Stand 2026)

const AUTH_STORAGE_KEY = 'beatcheck_spotify_auth_v1';
const PKCE_VERIFIER_KEY = 'beatcheck_pkce_verifier';
const PKCE_STATE_KEY = 'beatcheck_pkce_state';

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

const SCOPES = [
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'user-read-private',
].join(' ');

export function getRedirectUri() {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function getStoredAuth() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveAuth(auth) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
}

export function clearSpotifyAuth() {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);
}

export function isSpotifyConnected() {
  const auth = getStoredAuth();
  return Boolean(auth && auth.accessToken);
}

function generateRandomString(length) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

async function sha256(plain) {
  const data = new TextEncoder().encode(plain);
  return crypto.subtle.digest('SHA-256', data);
}

function base64UrlEncode(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function startSpotifyLogin(clientId) {
  const trimmed = (clientId || '').trim();
  if (!trimmed) {
    throw new Error('Bitte gib zuerst deine Spotify Client-ID ein.');
  }
  if (!/^[a-zA-Z0-9]{16,64}$/.test(trimmed)) {
    throw new Error('Ungültiges Client-ID-Format. Bitte kopiere die 32-stellige Client ID aus dem Spotify Dashboard.');
  }

  const verifier = generateRandomString(64);
  const state = generateRandomString(24);
  const hashed = await sha256(verifier);
  const challenge = base64UrlEncode(hashed);

  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(PKCE_STATE_KEY, state);

  const params = new URLSearchParams({
    client_id: trimmed,
    response_type: 'code',
    redirect_uri: getRedirectUri(),
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    show_dialog: 'true',
  });

  window.location.href = `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`;
}

export async function handleSpotifyCallbackIfPresent(clientId) {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const error = params.get('error');
  const returnedState = params.get('state');

  if (!code && !error) return { handled: false };

  // URL sofort von Query-Parametern bereinigen
  const cleanUrl = getRedirectUri();
  window.history.replaceState({}, document.title, cleanUrl);

  if (error) {
    throw new Error(`Spotify-Anmeldung abgebrochen: ${error}`);
  }

  const expectedState = sessionStorage.getItem(PKCE_STATE_KEY);
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);

  if (!verifier) {
    throw new Error('PKCE-Prüfcode fehlt. Bitte starte den Spotify-Login erneut.');
  }
  if (!expectedState || !returnedState || returnedState !== expectedState) {
    throw new Error('Sicherheitsprüfung (OAuth State) fehlgeschlagen. Bitte erneut anmelden.');
  }

  const body = new URLSearchParams({
    client_id: clientId.trim(),
    grant_type: 'authorization_code',
    code,
    redirect_uri: cleanUrl,
    code_verifier: verifier,
  });

  const resp = await fetch(SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Token-Austausch fehlgeschlagen (${resp.status}): ${errText}`);
  }

  const tokenData = await resp.json();
  const auth = {
    clientId: clientId.trim(),
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    expiresAt: Date.now() + (tokenData.expires_in - 60) * 1000,
    user: null,
  };
  saveAuth(auth);

  try {
    const profile = await getCurrentUser();
    auth.user = {
      id: profile.id,
      name: profile.display_name || profile.id,
      product: profile.product || '',
      country: profile.country || '',
    };
    saveAuth(auth);
  } catch (profileErr) {
    console.warn('Profil konnte nicht geladen werden:', profileErr);
  }

  return { handled: true, auth };
}

async function refreshAccessToken() {
  const auth = getStoredAuth();
  if (!auth || !auth.refreshToken || !auth.clientId) {
    clearSpotifyAuth();
    throw new Error('Spotify-Sitzung abgelaufen. Bitte erneut verbinden.');
  }

  const body = new URLSearchParams({
    client_id: auth.clientId,
    grant_type: 'refresh_token',
    refresh_token: auth.refreshToken,
  });

  const resp = await fetch(SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!resp.ok) {
    clearSpotifyAuth();
    throw new Error('Spotify-Token konnte nicht erneuert werden. Bitte neu anmelden.');
  }

  const data = await resp.json();
  const nextAuth = {
    ...auth,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || auth.refreshToken,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  saveAuth(nextAuth);
  return nextAuth.accessToken;
}

async function getValidAccessToken() {
  const auth = getStoredAuth();
  if (!auth || !auth.accessToken) {
    throw new Error('Nicht mit Spotify verbunden.');
  }
  if (Date.now() >= (auth.expiresAt || 0)) {
    return refreshAccessToken();
  }
  return auth.accessToken;
}

function mapSpotifyError(status, payload) {
  const reason = payload?.error?.reason || '';
  const msg = payload?.error?.message || '';
  if (reason === 'NO_ACTIVE_DEVICE' || (status === 404 && msg.toLowerCase().includes('device'))) {
    return 'Kein aktives Spotify-Gerät gefunden. Öffne kurz die Spotify-App auf deinem Handy oder PC, spiele 1 Sekunde etwas an und versuche es erneut.';
  }
  if (reason === 'PREMIUM_REQUIRED') {
    return 'Spotify Premium erforderlich: Die Wiedergabe-Steuerung funktioniert nur mit einem Premium-Account.';
  }
  if (status === 403 && msg.toLowerCase().includes('restriction violated')) {
    return 'Spotify konnte den Befehl gerade nicht ausführen (evtl. war der Song bereits pausiert oder nicht abspielbar).';
  }
  if (status === 403) {
    return `Zugriff verweigert (403): ${msg || 'Stelle sicher, dass dir die Playlist gehört und dein Account Spotify Premium hat.'}`;
  }
  if (status === 429) {
    return 'Zu viele Anfragen an Spotify (Rate Limit). Bitte warte ein paar Sekunden.';
  }
  return msg || `Spotify API Fehler (${status})`;
}

async function spotifyFetch(path, options = {}, retried = false) {
  const token = await getValidAccessToken();
  const url = path.startsWith('http') ? path : `${SPOTIFY_API_BASE}${path}`;

  const resp = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });

  if (resp.status === 401 && !retried) {
    await refreshAccessToken();
    return spotifyFetch(path, options, true);
  }

  if (resp.status === 204) return null;

  const text = await resp.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!resp.ok) {
    const err = new Error(mapSpotifyError(resp.status, json));
    err.status = resp.status;
    err.reason = json?.error?.reason || '';
    err.rawMessage = json?.error?.message || '';
    throw err;
  }

  return json;
}

export async function getCurrentUser() {
  return spotifyFetch('/me');
}

function safeHttpsUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('https://')) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export async function getUserPlaylists() {
  const playlists = [];
  let nextUrl = '/me/playlists?limit=50';

  while (nextUrl && playlists.length < 200) {
    const data = await spotifyFetch(nextUrl);
    if (!data || !Array.isArray(data.items)) break;

    for (const pl of data.items) {
      if (!pl || !pl.id) continue;
      playlists.push({
        id: pl.id,
        name: pl.name || 'Unbenannte Playlist',
        description: pl.description || '',
        image: safeHttpsUrl(pl.images?.[0]?.url),
        ownerName: pl.owner?.display_name || pl.owner?.id || '',
        total: pl.items?.total ?? pl.tracks?.total ?? 0,
      });
    }
    nextUrl = data.next;
  }
  return playlists;
}

function normalizeTrackEntry(entry) {
  // Unterstützt sowohl die 2026er /items-Struktur (entry.item) als auch die klassische (entry.track)
  const raw = entry?.item || entry?.track;
  if (!raw || !raw.id) return { track: null, skippedUnplayable: false };
  if (entry?.is_local || raw.is_local || (raw.type && raw.type !== 'track')) {
    return { track: null, skippedUnplayable: true };
  }
  // Gesperrte / regional nicht verfügbare Tracks direkt herausfiltern
  if (raw.is_playable === false || Boolean(raw.restrictions?.reason) || !raw.duration_ms || raw.duration_ms < 1000) {
    return { track: null, skippedUnplayable: true };
  }
  return {
    track: {
      id: raw.id,
      uri: raw.uri || `spotify:track:${raw.id}`,
      name: raw.name || 'Unbekannter Titel',
      artists: Array.isArray(raw.artists) ? raw.artists.map((a) => a.name).join(', ') : 'Unbekannt',
      album: raw.album?.name || '',
      year: raw.album?.release_date ? raw.album.release_date.slice(0, 4) : '',
      durationMs: raw.duration_ms,
      cover: safeHttpsUrl(raw.album?.images?.[0]?.url || raw.album?.images?.[1]?.url),
    },
    skippedUnplayable: false,
  };
}

export async function getPlaylistTracks(playlistId) {
  const tracks = [];
  let filteredCount = 0;

  const auth = getStoredAuth();
  const country = /^[A-Z]{2}$/.test(auth?.user?.country || '') ? auth.user.country : '';
  const marketParam = country ? `&market=${encodeURIComponent(country)}` : '';

  // Primär den 2026er Endpunkt /items verwenden, Fallback auf /tracks falls ältere API-Route aktiv ist
  let nextUrl = `/playlists/${encodeURIComponent(playlistId)}/items?limit=50&additional_types=track${marketParam}`;
  let triedWithoutMarket = !marketParam;
  let triedLegacyEndpoint = false;

  while (nextUrl && tracks.length < 500) {
    let data;
    try {
      data = await spotifyFetch(nextUrl);
    } catch (err) {
      if (!triedWithoutMarket && err.status === 400) {
        triedWithoutMarket = true;
        nextUrl = `/playlists/${encodeURIComponent(playlistId)}/items?limit=50&additional_types=track`;
        continue;
      }
      if (!triedLegacyEndpoint && (err.status === 404 || err.status === 400)) {
        triedLegacyEndpoint = true;
        nextUrl = `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=50&additional_types=track${marketParam}`;
        continue;
      }
      throw err;
    }

    if (!data || !Array.isArray(data.items)) break;
    for (const entry of data.items) {
      const { track, skippedUnplayable } = normalizeTrackEntry(entry);
      if (track) {
        tracks.push(track);
      } else if (skippedUnplayable) {
        filteredCount += 1;
      }
    }
    nextUrl = data.next;
  }
  return { tracks, filteredCount };
}

export async function getAvailableDevices() {
  const data = await spotifyFetch('/me/player/devices');
  return Array.isArray(data?.devices) ? data.devices : [];
}

export async function getPlaybackState() {
  return spotifyFetch('/me/player');
}

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function seekToPosition(positionMs, deviceId = '') {
  const pos = Math.max(0, Math.round(positionMs));
  const params = new URLSearchParams({ position_ms: String(pos) });
  if (deviceId) params.set('device_id', deviceId);
  await spotifyFetch(`/me/player/seek?${params.toString()}`, { method: 'PUT' });
}

function matchesTrackUri(playback, expectedUri) {
  if (!playback?.item) return false;
  return (
    playback.item.uri === expectedUri ||
    playback.item.linked_from?.uri === expectedUri
  );
}

/**
 * Startet einen Track gezielt an `positionMs` und stellt per Seek-Verifikation sicher,
 * dass Android/Spotify Connect `position_ms` nicht ignoriert (bekannter Spotify-Connect-Bug).
 * Erkennt außerdem stumm blockierte/gesperrte Tracks, statt still weiterzulaufen.
 */
export async function playTrackAt(uri, positionMs = 0, deviceId = '', isCancelled = () => false) {
  const targetMs = Math.max(0, Math.round(positionMs));
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';

  await spotifyFetch(`/me/player/play${query}`, {
    method: 'PUT',
    body: JSON.stringify({
      uris: [uri],
      position_ms: targetMs,
    }),
  });

  if (isCancelled()) return;

  // Kurz warten, bis das Spotify-Connect-Gerät den Track geladen hat
  await sleep(targetMs > 0 ? 380 : 480);
  if (isCancelled()) return;

  let playback = null;
  try {
    playback = await getPlaybackState();
  } catch {
    // Falls State-Abfrage kurz fehlschlägt, bei targetMs > 0 trotzdem einmal explizit spulen
    if (targetMs > 0 && !isCancelled()) {
      await seekToPosition(targetMs, deviceId).catch(() => {});
    }
    return;
  }

  if (isCancelled()) return;

  // Falls noch nicht am Spielen (z. B. kaltes Gerät oder gesperrter Song), einmal nachprüfen
  if (!playback || !playback.is_playing || !matchesTrackUri(playback, uri)) {
    await sleep(650);
    if (isCancelled()) return;
    try {
      playback = await getPlaybackState();
    } catch {
      return;
    }
    if (isCancelled()) return;

    // Wenn Spotify immer noch nicht spielt (oder stumm abgebrochen hat) -> gesperrter Track
    if (!playback || !playback.is_playing) {
      const err = new Error(
        'Dieser Song konnte von Spotify nicht abgespielt werden (vermutlich gesperrt oder in deiner Region nicht verfügbar).'
      );
      err.code = 'TRACK_UNPLAYABLE';
      throw err;
    }
  }

  // Zuverlässiges Spulen: Prüfen, ob Spotify `position_ms` tatsächlich übernommen hat
  if (targetMs > 0 && !isCancelled()) {
    const currentPos = typeof playback?.progress_ms === 'number' ? playback.progress_ms : 0;
    const needsSeek = currentPos < targetMs - 1200 || currentPos > targetMs + 4500;

    if (needsSeek) {
      await seekToPosition(targetMs, deviceId).catch(() => {});
      await sleep(320);
      if (isCancelled()) return;

      // Zweite Kontrolle für Android-Geräte, bei denen Buffering das erste Seek zurücksetzt
      try {
        const afterSeek = await getPlaybackState();
        const posAfter = typeof afterSeek?.progress_ms === 'number' ? afterSeek.progress_ms : 0;
        if (afterSeek?.is_playing && posAfter < targetMs - 1200) {
          await seekToPosition(targetMs, deviceId).catch(() => {});
          await sleep(220);
        }
      } catch {
        // Ignorieren, Seek wurde bereits abgesetzt
      }
    }
  }
}

export async function resumePlayback(deviceId = '') {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await spotifyFetch(`/me/player/play${query}`, { method: 'PUT' });
}

export async function pausePlayback(deviceId = '') {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  try {
    await spotifyFetch(`/me/player/pause${query}`, { method: 'PUT' });
  } catch (err) {
    // Spotify liefert 403 "Restriction violated", wenn bereits pausiert ist oder kein Song lief – harmlos!
    const raw = (err.rawMessage || err.message || '').toLowerCase();
    if (
      (err.status === 403 && raw.includes('restriction violated')) ||
      err.status === 404
    ) {
      return;
    }
    throw err;
  }
}

