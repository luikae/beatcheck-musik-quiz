// demo.js — Integrierter Demo-Modus mit realistischer Web-Audio-Wiedergabe zum sofortigen Testen

export const DEMO_PLAYLISTS = [
  {
    id: 'demo-classics',
    name: '90er & 2000er Quiz-Klassiker (Demo)',
    description: '8 Demo-Songs zum Ausprobieren aller Quiz- & Vorbereitungsfunktionen',
    ownerName: 'Demo-Modus',
    total: 8,
    image: '',
  },
  {
    id: 'demo-party',
    name: 'Party & Film-Hits (Demo)',
    description: 'Zweite Demo-Playlist zum Testen des Playlist-Wechsels',
    ownerName: 'Demo-Modus',
    total: 4,
    image: '',
  },
];

export const DEMO_TRACKS_BY_PLAYLIST = {
  'demo-classics': [
    {
      id: 'demo-1',
      uri: 'demo:track:1',
      name: 'Mitternachts-Synthesizer',
      artists: 'Neon Welle',
      album: 'Analog Nächten',
      year: '1986',
      durationMs: 224000,
      coverAccent: ['#1E3A5F', '#E5A93B'],
      bpm: 118,
      notes: [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 349.23],
    },
    {
      id: 'demo-2',
      uri: 'demo:track:2',
      name: 'Sommerregen in Berlin',
      artists: 'Die Dachbalken',
      album: 'Spätkauf Poesie',
      year: '1999',
      durationMs: 205000,
      coverAccent: ['#26463B', '#1DB954'],
      bpm: 106,
      notes: [220.0, 261.63, 329.63, 392.0, 349.23, 329.63, 293.66, 261.63],
    },
    {
      id: 'demo-3',
      uri: 'demo:track:3',
      name: 'Autobahn nach Süden',
      artists: 'Klangwerk 88',
      album: 'Fernlicht',
      year: '1994',
      durationMs: 242000,
      coverAccent: ['#4A2525', '#E06C62'],
      bpm: 126,
      notes: [196.0, 246.94, 293.66, 392.0, 369.99, 293.66, 246.94, 220.0],
    },
    {
      id: 'demo-4',
      uri: 'demo:track:4',
      name: 'Kassettenkind',
      artists: 'Mila & Die Magnetbänder',
      album: 'Seite B',
      year: '2003',
      durationMs: 196000,
      coverAccent: ['#3D3022', '#E5A93B'],
      bpm: 112,
      notes: [293.66, 349.23, 440.0, 523.25, 440.0, 392.0, 349.23, 329.63],
    },
    {
      id: 'demo-5',
      uri: 'demo:track:5',
      name: 'Goldener Funk',
      artists: 'Groove Kollektiv',
      album: 'Vinyl & Samt',
      year: '1979',
      durationMs: 256000,
      coverAccent: ['#46381A', '#F2C14E'],
      bpm: 116,
      notes: [246.94, 293.66, 369.99, 440.0, 392.0, 369.99, 329.63, 293.66],
    },
    {
      id: 'demo-6',
      uri: 'demo:track:6',
      name: 'Sternenstaub Express',
      artists: 'Luna Transit',
      album: 'Nachtzug',
      year: '2008',
      durationMs: 214000,
      coverAccent: ['#1C3B44', '#38BFA7'],
      bpm: 122,
      notes: [329.63, 392.0, 493.88, 587.33, 493.88, 440.0, 392.0, 329.63],
    },
    {
      id: 'demo-7',
      uri: 'demo:track:7',
      name: 'Hinterhof Blues',
      artists: 'Samt & Saiten',
      album: 'Akustik Session',
      year: '1991',
      durationMs: 230000,
      coverAccent: ['#3B2820', '#D48C5E'],
      bpm: 94,
      notes: [174.61, 220.0, 261.63, 311.13, 349.23, 311.13, 261.63, 220.0],
    },
    {
      id: 'demo-8',
      uri: 'demo:track:8',
      name: 'Tanzfläche im Regen',
      artists: 'Stereo Panorama',
      album: 'Spiegelkugel',
      year: '2001',
      durationMs: 210000,
      coverAccent: ['#20344A', '#5B9CF6'],
      bpm: 128,
      notes: [261.63, 311.13, 392.0, 466.16, 523.25, 466.16, 392.0, 311.13],
    },
  ],
  'demo-party': [
    {
      id: 'demo-p1',
      uri: 'demo:track:p1',
      name: 'Konfetti-Gewitter',
      artists: 'Festival Crew',
      album: 'Zugabe Live',
      year: '2015',
      durationMs: 198000,
      coverAccent: ['#4A2938', '#D97BA6'],
      bpm: 130,
      notes: [329.63, 415.3, 493.88, 659.25, 587.33, 493.88, 415.3, 329.63],
    },
    {
      id: 'demo-p2',
      uri: 'demo:track:p2',
      name: 'Leinwand-Abenteuer',
      artists: 'Orchester Nord',
      album: 'Kino-Melodien',
      year: '1993',
      durationMs: 268000,
      coverAccent: ['#3A311E', '#E5A93B'],
      bpm: 100,
      notes: [196.0, 261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 261.63],
    },
    {
      id: 'demo-p3',
      uri: 'demo:track:p3',
      name: 'Sonnenaufgang am Pier',
      artists: 'Küstenfunk',
      album: 'Horizont',
      year: '2018',
      durationMs: 212000,
      coverAccent: ['#1E3E3B', '#38BFA7'],
      bpm: 118,
      notes: [293.66, 369.99, 440.0, 587.33, 493.88, 440.0, 369.99, 293.66],
    },
    {
      id: 'demo-p4',
      uri: 'demo:track:p4',
      name: 'Letzte Runde',
      artists: 'Die Nachtschwärmer',
      album: 'Sperrstunde',
      year: '2011',
      durationMs: 204000,
      coverAccent: ['#2F2A24', '#1DB954'],
      bpm: 120,
      notes: [220.0, 277.18, 329.63, 440.0, 392.0, 329.63, 277.18, 220.0],
    },
  ],
};

// Erzeugt ein sauberes SVG-Cover für Demo-Tracks (keine externen Broken-Images)
export function getDemoCoverDataUrl(track) {
  const [c1, c2] = track.coverAccent || ['#26231F', '#1DB954'];
  const words = (track.artists || 'Q')
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-zÄÖÜäöüß0-9]/g, ''))
    .filter(Boolean);
  const initials = (words.length >= 2
    ? `${words[0][0]}${words[1][0]}`
    : (words[0] || 'Q').slice(0, 2)
  ).toUpperCase();

  const safeInitials = initials.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="#141311"/>
      </linearGradient>
    </defs>
    <rect width="300" height="300" fill="url(#g)"/>
    <circle cx="150" cy="150" r="106" fill="none" stroke="${c2}" stroke-opacity="0.22" stroke-width="2"/>
    <circle cx="150" cy="150" r="78" fill="none" stroke="${c2}" stroke-opacity="0.35" stroke-width="1.5"/>
    <circle cx="150" cy="150" r="46" fill="${c2}" fill-opacity="0.18"/>
    <text x="150" y="164" text-anchor="middle" fill="#F4EFE6" font-family="sans-serif" font-size="44" font-weight="700" letter-spacing="2">${safeInitials}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Kleiner Web-Audio-Synth für hörbares Demo-Playback mit exakter Positionsverfolgung
class DemoAudioPlayer {
  constructor() {
    this.ctx = null;
    this.stepTimer = null;
    this.playing = false;
    this.currentTrack = null;
    this.startedAtPerf = 0;
    this.startOffsetMs = 0;
    this.stepIndex = 0;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  play(track, positionMs = 0) {
    this.pause();
    this.ensureContext();
    this.currentTrack = track;
    this.startOffsetMs = Math.max(0, positionMs);
    this.startedAtPerf = performance.now();
    this.playing = true;

    const notes = track?.notes || [261.63, 329.63, 392.0, 440.0];
    const bpm = track?.bpm || 115;
    const stepMs = Math.round((60 / bpm) * 500); // Achtelnoten
    // Schritt abhängig von der Startposition, damit verschiedene Startzeiten wirklich anders klingen
    this.stepIndex = Math.floor(positionMs / stepMs) % notes.length;

    const playNote = () => {
      if (!this.playing || !this.ctx) return;
      const now = this.ctx.currentTime;
      const freq = notes[this.stepIndex % notes.length];
      this.stepIndex += 1;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = this.stepIndex % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + stepMs / 1000 * 0.92);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + stepMs / 1000);
    };

    playNote();
    this.stepTimer = window.setInterval(playNote, stepMs);
  }

  pause() {
    if (this.playing) {
      this.startOffsetMs = this.getPositionMs();
    }
    this.playing = false;
    if (this.stepTimer) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  getPositionMs() {
    if (!this.playing) return this.startOffsetMs;
    const elapsed = performance.now() - this.startedAtPerf;
    const max = this.currentTrack?.durationMs || 200000;
    return Math.min(max, Math.round(this.startOffsetMs + elapsed));
  }
}

export const demoPlayer = new DemoAudioPlayer();
