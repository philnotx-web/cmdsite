// stole.cc/player: what the Mac is playing, as a visualizer, on a screen of its own.
//
// The page plays nothing. The sound comes from the Mac itself, through the stole.cc Helper (a
// menu bar app, see /helper): it listens to the Mac's sound and sends it here over a WebSocket on
// 127.0.0.1, with what Apple Music is playing (title, artist, album, where in the song, the cover),
// and passes on this page's buttons (next, previous, play/pause). A phone can be the remote: the
// helper serves it a page of its own on the home network and passes its choices on to this one.
//
// The sound is analysed here, exactly as the Web Audio API's AnalyserNode would (the same window,
// the same smoothing, the same scale): so the visualizers of the homepage (../term) run on it
// unchanged, and sit on the beat. A delay can be set for headphones that play late.
//
// On top: the song's words in time (lyrics.js), a scene per song (the visualizer and colours you
// chose for it come back with it), and a flash when the music drops.
//
// Without the helper on this Mac: an audio input (BlackHole, or a microphone) through the Web Audio
// API, and the song from stole.cc's live status (the helper on another Mac writes it to Lanyard).

import { createTerm } from '../term/engine.js';
import { coverPalette } from '../term/palette.js';
import { reader } from '../term/audio.js';
import { createLyrics } from './lyrics.js';

const HELPER = 'ws://127.0.0.1:47321';
const DOWNLOAD = 'https://github.com/philnotx-web/cmdsite/releases/download/helper/stole-helper.zip';
// The app serves this same page from the Mac itself. Opened from there it may talk to the app in every
// browser; opened from https://stole.cc, Safari doesn't let it (ws:// to this Mac counts as mixed
// content) and Chrome asks first ("apps on this device").
const LOCAL_PLAYER = 'http://127.0.0.1:47321/player/';
const onThisMac = location.port === '47321' && /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
const safari = /Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(navigator.userAgent);
const LANYARD = 'https://api.lanyard.rest/v1/users/832332232982528000';
const STYLES = [['terrain', 'terrain'], ['ring', 'ring'], ['waves', 'waves'], ['orb', 'orb'], ['bars', 'bars'], ['viz', 'ascii']];
const COLOURS = [['cover', 'Cover'], ['flip', 'Flipped'], ['mono', 'Mono']];

const $ = (s) => document.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const fmt = (s) => (Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
$('#dl').href = DOWNLOAD;
$('#localOpen').href = LOCAL_PLAYER;
$('#localStep').hidden = onThisMac;
$('#localStep').classList.toggle('is-first', safari);
if (safari) $('#localWhy').textContent = "Safari doesn't let a page from stole.cc talk to an app on your Mac."; 

// a short line at the top of the screen: what just changed
const hint = $('#hint');
let hintTimer = 0;
function say(text) {
    hint.textContent = text;
    hint.classList.add('on');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove('on'), 2200);
}

// the connection to the helper (see below); declared first, as the settings report to it as they're set up
let ws = null, helper = false, helperAudio = { state: 'off' }, tries = 0, everConnected = false, remoteInfo = null, reportTimer = 0;

// ---- the sound, analysed like an AnalyserNode ------------------------------------------------------

class LiveAnalyser {
    constructor() {
        this.fftSize = 2048;
        this.frequencyBinCount = 1024;
        this.smoothingTimeConstant = 0.72;
        this.minDecibels = -100;
        this.maxDecibels = -30;
        this.context = { sampleRate: 48000 };
        this.delay = 0;                          // seconds: the picture waits this long for the ear
        this.ring = new Float32Array(1 << 18);   // about five seconds
        this.written = 0;                        // samples ever written
        this.arrived = 0;                        // when the last piece came
        this.smooth = new Float32Array(1024);
        this.bytes = new Uint8Array(1024);
        this.lastAt = -1; this.lastWritten = -1;
        const N = 2048;
        this.win = new Float32Array(N);
        for (let i = 0; i < N; i++) this.win[i] = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / N) + 0.08 * Math.cos((4 * Math.PI * i) / N);
        this.re = new Float32Array(N); this.im = new Float32Array(N);
        this.rev = new Uint16Array(N);
        for (let i = 0, bits = Math.log2(N); i < N; i++) {
            let r = 0;
            for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
            this.rev[i] = r;
        }
        this.cos = new Float32Array(N / 2); this.sin = new Float32Array(N / 2);
        for (let i = 0; i < N / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / N); this.sin[i] = -Math.sin((2 * Math.PI * i) / N); }
        this.level = 0;
    }
    push(samples) {
        const ring = this.ring, mask = ring.length - 1;
        let sum = 0;
        for (let i = 0; i < samples.length; i++) { ring[(this.written + i) & mask] = samples[i]; sum += samples[i] * samples[i]; }
        this.written += samples.length;
        this.arrived = performance.now();
        const rms = Math.sqrt(sum / Math.max(1, samples.length));
        this.level += (rms - this.level) * 0.2;
    }
    reset() { this.ring.fill(0); this.smooth.fill(0); this.level = 0; }
    get stale() { return performance.now() - this.arrived > 400; }
    // the last n samples, as they were `delay` seconds ago
    read(out) {
        const n = out.length, ring = this.ring, mask = ring.length - 1;
        if (this.stale) { out.fill(0); return out; }
        const end = this.written - Math.round(this.delay * this.context.sampleRate);
        for (let i = 0; i < n; i++) { const at = end - n + i; out[i] = at >= 0 ? ring[at & mask] : 0; }
        return out;
    }
    getByteTimeDomainData(arr) {
        const tmp = this._t && this._t.length === arr.length ? this._t : (this._t = new Float32Array(arr.length));
        this.read(tmp);
        for (let i = 0; i < arr.length; i++) arr[i] = Math.max(0, Math.min(255, Math.floor(128 * (1 + tmp[i]))));
    }
    getByteFrequencyData(arr) {
        // once per piece of sound: asked twice in the same moment, it answers the same
        const now = performance.now();
        if (this.written === this.lastWritten && now - this.lastAt < 30 && !this.stale) { arr.set(this.bytes.subarray(0, arr.length)); return; }
        this.lastWritten = this.written; this.lastAt = now;
        const N = this.fftSize, re = this.re, im = this.im;
        const tmp = this._f || (this._f = new Float32Array(N));
        this.read(tmp);
        for (let i = 0; i < N; i++) { const j = this.rev[i]; re[j] = tmp[i] * this.win[i]; im[j] = 0; }
        for (let size = 2; size <= N; size <<= 1) {
            const half = size >> 1, step = N / size;
            for (let start = 0; start < N; start += size) {
                for (let k = 0; k < half; k++) {
                    const c = this.cos[k * step], s = this.sin[k * step];
                    const a = start + k, b = a + half;
                    const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
                    re[b] = re[a] - tr; im[b] = im[a] - ti;
                    re[a] += tr; im[a] += ti;
                }
            }
        }
        const tau = this.smoothingTimeConstant, range = this.maxDecibels - this.minDecibels;
        for (let k = 0; k < this.frequencyBinCount; k++) {
            const mag = Math.hypot(re[k], im[k]) / N;
            this.smooth[k] = tau * this.smooth[k] + (1 - tau) * mag;
            const db = 20 * Math.log10(this.smooth[k] || 1e-12);
            this.bytes[k] = Math.max(0, Math.min(255, Math.floor((255 / range) * (db - this.minDecibels))));
        }
        arr.set(this.bytes.subarray(0, arr.length));
    }
}

const live = new LiveAnalyser();
live.delay = Math.max(0, Math.min(0.5, (Number(store.get('stole:player:delay')) || 0) / 1000));

// ---- what's playing, and where -----------------------------------------------------------------------

const song = {
    state: 'off', title: '', artist: '', album: '', duration: 0, position: 0, at: performance.now(), id: '', volume: null,
    from: 'none',  // 'helper' | 'lanyard' | 'none'
};
const position = () => {
    const p = song.position + (song.state === 'playing' ? (performance.now() - song.at) / 1000 : 0);
    return song.duration > 0 ? Math.min(song.duration, p) : p;
};
// what the visualizers read as "the audio element"
const fakeAudio = {
    get currentTime() { return position(); },
    get duration() { return song.duration > 0 ? song.duration : NaN; },
    get paused() { return song.state !== 'playing'; },
};

// ---- the visualizer -----------------------------------------------------------------------------

const termAudio = { analyser: null, audio: fakeAudio, playing: false, track: null, palette: null };
const stage = $('#stage');
const term = createTerm(stage, { reduceMotion, transparent: true });
term.setAudio(termAudio);
const sync = (part) => { Object.assign(termAudio, part); term.setAudio(part); };

// the default: the last one chosen by hand; a song with a scene of its own brings its own
let style = STYLES.some(([s]) => s === store.get('stole:player:style')) ? store.get('stole:player:style') : 'terrain';
const pills = $('#styles');
for (const [s, label] of STYLES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.style = s;
    b.addEventListener('click', () => show(s, { manual: true }));
    pills.appendChild(b);
}
let switching = false, shown = '';
async function show(s, { manual = false } = {}) {
    if (!STYLES.some(([x]) => x === s)) return;
    style = s;
    for (const b of pills.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.style === s));
    if (manual) { store.set('stole:player:style', s); remember(); }
    report();
    if (switching || shown === s) return;
    switching = true;
    try {
        term.stop();
        await new Promise((done) => setTimeout(done, reduceMotion.matches ? 0 : 160));
        shown = s;
        await term.run(s, { header: false });
    } finally {
        switching = false;
        if (style !== shown) show(style);  // another was asked for meanwhile
    }
}
const step = (d, opts) => { const i = STYLES.findIndex(([s]) => s === style); show(STYLES[(i + d + STYLES.length) % STYLES.length][0], opts); };
show(style);

// ---- colours: the cover's, the other way round, or only its main colour ----------------------------------

let colours = COLOURS.some(([c]) => c === store.get('stole:player:colours')) ? store.get('stole:player:colours') : 'cover';
let coverPal = null;
const shade = (c, k) => (k < 1 ? c.map((x) => x * k) : c.map((x) => x + (255 - x) * (k - 1)));
function paletteFor(p, mode) {
    if (!p) return p;
    if (mode === 'flip') return { ...p, low: p.high, high: p.low, w: [p.w[2], p.w[1], p.w[0]] };
    if (mode === 'mono') return { ...p, low: shade(p.low, 0.72), mid: p.low, high: shade(p.low, 1.45), w: [0.45, 0.35, 0.2] };
    return p;
}
function applyColours() {
    const p = paletteFor(coverPal, colours);
    if (!p) return;
    sync({ palette: p });
    const css = (c) => `rgb(${c.map((x) => Math.round(x)).join(',')})`;
    const r = document.documentElement.style;
    r.setProperty('--c1', css(p.low)); r.setProperty('--c2', css(p.mid)); r.setProperty('--c3', css(p.high));
}
const colourRow = $('#colourRow');
for (const [c, label] of COLOURS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg';
    b.dataset.colours = c;
    b.textContent = label;
    b.addEventListener('click', () => setColours(c, { manual: true }));
    colourRow.appendChild(b);
}
function setColours(c, { manual = false } = {}) {
    if (!COLOURS.some(([x]) => x === c)) return;
    colours = c;
    for (const b of colourRow.children) b.setAttribute('aria-pressed', String(b.dataset.colours === c));
    applyColours();
    if (manual) {
        store.set('stole:player:colours', c);
        remember();
        say(`Colours: ${COLOURS.find(([x]) => x === c)[1].toLowerCase()}${song.title && rememberScenes ? ` · kept for ${song.title}` : ''}`);
    }
    report();
}
setColours(colours);

// ---- a scene per song: the visualizer and colours chosen for it come back with it ----------------------

let scenes = {};
try { scenes = JSON.parse(store.get('stole:player:scenes') || '{}') || {}; } catch { scenes = {}; }
let rememberScenes = store.get('stole:player:remember') !== 'off';
const sceneKey = () => (song.title ? `${song.title}|${song.artist}`.toLowerCase() : '');
function remember() {
    const key = sceneKey();
    if (!rememberScenes || !key || song.from !== 'helper' && song.from !== 'lanyard') return;
    scenes[key] = { style, colours, at: Date.now() };
    // the 400 newest are plenty
    const keys = Object.keys(scenes);
    if (keys.length > 400) keys.sort((a, b) => scenes[a].at - scenes[b].at).slice(0, keys.length - 400).forEach((k) => delete scenes[k]);
    store.set('stole:player:scenes', JSON.stringify(scenes));
}
function recall() {
    const sc = rememberScenes ? scenes[sceneKey()] : null;
    const wantStyle = sc?.style || store.get('stole:player:style') || style;
    const wantColours = sc?.colours || store.get('stole:player:colours') || 'cover';
    if (wantStyle !== style) show(wantStyle);
    if (wantColours !== colours) setColours(wantColours);
    if (sc) say(`Scene for ${song.title}: ${STYLES.find(([s]) => s === sc.style)?.[1] || sc.style}${sc.colours !== 'cover' ? `, ${sc.colours}` : ''}`);
}
const rememberBtn = $('#rememberBtn');
const setRemember = (on) => { rememberScenes = on; store.set('stole:player:remember', on ? 'on' : 'off'); rememberBtn.textContent = on ? 'On' : 'Off'; rememberBtn.setAttribute('aria-pressed', String(on)); };
setRemember(rememberScenes);
rememberBtn.addEventListener('click', () => setRemember(!rememberScenes));

// ---- the words, in time ---------------------------------------------------------------------------

const lyricsEl = $('#lyrics');
const ly = createLyrics(lyricsEl, { reduceMotion });
let lyricsOn = store.get('stole:player:lyrics') === 'on';
const lyBtn = $('#lyBtn');
function setLyrics(on, { manual = false } = {}) {
    lyricsOn = on;
    store.set('stole:player:lyrics', on ? 'on' : 'off');
    lyBtn.setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('with-lyrics', on);
    ly.show(on && song.from === 'helper');
    if (manual && on && song.from !== 'helper' && song.title) say('Lyrics need the helper: it knows where the song is');
    report();
}
lyBtn.addEventListener('click', () => setLyrics(!lyricsOn, { manual: true }));
addEventListener('resize', () => ly.relayout());

// ---- when the music drops: a flash and a jolt (and, if wished, the next visualizer) ------------------

const ear = reader();   // its own ear on the same sound, for the drops
const flash = $('#flash');
let dropMode = ['off', 'flash', 'switch'].includes(store.get('stole:player:drops')) ? store.get('stole:player:drops') : 'flash';
let lastDrop = -1e9, lastSwitch = -1e9, prevTurn = 0, loudFast = 0, loudSlow = 0, songSince = 0, lastFrame = performance.now();
const dropRow = $('#dropRow');
for (const [m, label] of [['off', 'Off'], ['flash', 'Flash'], ['switch', 'Flash + switch']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg';
    b.dataset.drops = m;
    b.textContent = label;
    b.addEventListener('click', () => setDrops(m));
    dropRow.appendChild(b);
}
function setDrops(m) {
    dropMode = m;
    store.set('stole:player:drops', m);
    for (const b of dropRow.children) b.setAttribute('aria-pressed', String(b.dataset.drops === m));
}
setDrops(dropMode);
function drop(now) {
    lastDrop = now;
    flash.getAnimations().forEach((a) => a.cancel());
    flash.animate([{ opacity: 0 }, { opacity: reduceMotion.matches ? 0.25 : 0.62, offset: 0.1 }, { opacity: 0 }], { duration: 1200, easing: 'cubic-bezier(.2,.7,.2,1)' });
    if (!reduceMotion.matches) {
        stage.animate([
            { transform: 'scale(1)' },
            { transform: 'scale(1.06) rotate(.5deg)', offset: 0.12 },
            { transform: 'scale(.99) rotate(-.25deg)', offset: 0.38 },
            { transform: 'scale(1.01)', offset: 0.65 },
            { transform: 'scale(1)' },
        ], { duration: 950, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    if (dropMode === 'switch' && now - lastSwitch > 20) { lastSwitch = now; step(1); }
}
function listenForDrops(nowMs) {
    const now = nowMs / 1000, dt = Math.min(0.1, (nowMs - lastFrame) / 1000);
    lastFrame = nowMs;
    ear.update({ audio: { analyser: termAudio.analyser, playing: termAudio.playing, palette: termAudio.palette }, now, dt, reduce: false });
    loudFast += (ear.loud - loudFast) * (1 - Math.exp(-dt / 0.15));
    loudSlow += (ear.loud - loudSlow) * (1 - Math.exp(-dt / 6));
    const turned = ear.turn > 0.97 && prevTurn <= 0.97;
    prevTurn = ear.turn;
    // a drop: the sound changes character while loud, or jumps well above where it's been
    const jump = loudFast - loudSlow > 0.2 && ear.bass > 0.45;
    if (dropMode !== 'off' && termAudio.playing && now - lastDrop > 8 && now - songSince > 4 && ((turned && ear.loud > 0.3) || jump)) drop(now);
}

// ---- the helper on the Mac --------------------------------------------------------------------------

function connect() {
    try { ws = new WebSocket(HELPER); } catch { retry(); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
        helper = true; everConnected = true; tries = 0;
        live.reset();
        stopLanyard();
        closePanel($('#setup'));
        refresh();
        report();
    };
    ws.onmessage = (e) => {
        if (typeof e.data !== 'string') { live.push(new Float32Array(e.data)); return; }
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'hello') {
            if (m.sampleRate) live.context.sampleRate = m.sampleRate;
            if (m.audio) helperAudio = m.audio;
            if (m.music) setSong(m.music, 'helper');
            if (m.remote) setRemote(m.remote);
        } else if (m.type === 'audio') {
            helperAudio = m;
            if (m.sampleRate) live.context.sampleRate = m.sampleRate;
        } else if (m.type === 'track') {
            setSong(m, 'helper');
        } else if (m.type === 'art') {
            if (m.id && m.id !== song.id) return;
            if (m.data) setArt(m.data);
            else if (song.title) lookupArt(song.title, song.artist).then((u) => setArt(u));
        } else if (m.type === 'remote') {
            setRemote(m);
        } else if (m.type === 'control') {
            // the phone's choices, passed on by the helper
            if (m.cmd === 'style') show(m.value, { manual: true });
            else if (m.cmd === 'lyrics') setLyrics(m.value === undefined ? !lyricsOn : !!m.value, { manual: true });
            else if (m.cmd === 'info') setInfo(m.value === undefined ? !infoHidden : !m.value);
            else if (m.cmd === 'colours') setColours(m.value, { manual: true });
            else if (m.cmd === 'drops') setDrops(m.value);
        }
        refresh();
    };
    ws.onclose = () => {
        const was = helper;
        helper = false; ws = null;
        if (was) { setSong({ state: 'off' }, 'none'); setRemote(null); }
        refresh();
        retry();
    };
    ws.onerror = () => { /* onclose follows */ };
}
function retry() {
    tries++;
    // quickly at first, then every few seconds; meanwhile stole.cc's live status says what's playing
    setTimeout(connect, tries < 10 ? 1500 : 4000);
    if (tries === 2 && !helper) startLanyard();
    if (tries === 2 && !everConnected && !sessionStorage.getItem('stole:player:setup-closed')) openPanel($('#setup'));
}
const send = (cmd, extra = {}) => { if (ws && helper && ws.readyState === 1) ws.send(JSON.stringify({ cmd, ...extra })); };
// what's on this screen, for the phone (the helper passes it on)
function report() {
    clearTimeout(reportTimer);
    reportTimer = setTimeout(() => send('state', { style, lyrics: lyricsOn, info: !infoHidden, colours, drops: dropMode }), 50);
}

// ---- what's playing --------------------------------------------------------------------------------

let artUrl = '';
function setSong(m, from) {
    const next = {
        state: m.state || 'off', title: m.title || '', artist: m.artist || '', album: m.album || '',
        duration: Number(m.duration) || 0, position: Number(m.position) || 0, at: performance.now(),
        id: m.id || (m.title ? `${m.title}|${m.artist}` : ''), volume: Number.isFinite(m.volume) ? m.volume : song.volume,
    };
    const changed = next.id !== song.id;
    // the same song still playing: the clock here runs on, nudged gently toward the Mac's
    if (!changed && from === 'helper' && song.state === 'playing' && next.state === 'playing') {
        const drift = next.position - position();
        if (Math.abs(drift) < 0.35) { next.position = position() + drift * 0.25; }
    }
    Object.assign(song, next, { from });
    sync({ track: song.title ? { title: song.title, artist: song.artist, art: artUrl } : null });
    if (changed) {
        songSince = performance.now() / 1000;
        renderSong(true);
        if (!song.title) setArt('');
        // the helper sends the cover itself, right after (and asks for a look-up if it has none)
        else if (from === 'lanyard') lookupArt(song.title, song.artist).then((u) => { if (song.id === next.id) setArt(u); });
        // the words: with the helper, or with the live status (it knows the place in the song too)
        if (from === 'helper' || from === 'lanyard') ly.load(song); else ly.load({ title: '' });
        ly.show(lyricsOn && (from === 'helper' || from === 'lanyard'));
        if (song.title) recall();
    } else {
        renderSong(false);
    }
}

const songEl = $('#song');
function renderSong(animate) {
    const apply = () => {
        const playing = song.state === 'playing', paused = song.state === 'paused';
        $('#songState').textContent = song.from === 'lanyard'
            ? (playing ? 'Now playing · on the Mac' : paused ? 'Paused · on the Mac' : 'Nothing playing')
            : playing ? 'Now playing' : paused ? 'Paused' : song.state === 'denied' ? 'Not allowed to ask Music' : 'Nothing playing';
        $('#songTitle').textContent = song.title || '—';
        const sub = $('#songSub');
        sub.replaceChildren();
        if (song.artist) { const b = document.createElement('b'); b.textContent = song.artist; sub.append(b); }
        if (song.album) sub.append(document.createTextNode(`${song.artist ? ' · ' : ''}${song.album}`));
        $('#prog').hidden = !(song.duration > 0);
        document.title = song.title ? `${song.title} – ${song.artist} · player` : 'player · stole.cc';
    };
    if (!animate || reduceMotion.matches) { apply(); return; }
    songEl.classList.remove('in');
    songEl.classList.add('out');
    setTimeout(() => {
        apply();
        songEl.classList.remove('out');
        void songEl.offsetWidth;
        songEl.classList.add('in');
    }, 330);
}

// the cover: on the page, behind it, and its colours in the visualizer
let artFlip = false;
function setArt(url) {
    if (url === artUrl) return;
    artUrl = url;
    const imgs = [$('#artA'), $('#artB')], bgs = [$('#bgA'), $('#bgB')];
    artFlip = !artFlip;
    const [inImg, outImg] = artFlip ? imgs : [imgs[1], imgs[0]];
    const [inBg, outBg] = artFlip ? bgs : [bgs[1], bgs[0]];
    if (!url) { for (const el of [...imgs, ...bgs]) el.classList.remove('on'); return; }
    inImg.onload = () => { inImg.classList.add('on'); outImg.classList.remove('on'); };
    inBg.onload = () => { inBg.classList.add('on'); outBg.classList.remove('on'); };
    inImg.src = url; inBg.src = url;
    if (termAudio.track) sync({ track: { ...termAudio.track, art: url } });
    coverPalette(url, '').then((p) => {
        if (artUrl !== url) return;
        coverPal = p;
        applyColours();
    });
}

// a cover from Apple's search, for songs the helper has none for (and for the live status)
const artCache = new Map();
function lookupArt(title, artist) {
    const key = `${title}|${artist}`.toLowerCase();
    if (artCache.has(key)) return artCache.get(key);
    const p = new Promise((resolve) => {
        const cb = `stoleArt${Math.random().toString(36).slice(2)}`;
        const s = document.createElement('script');
        const done = (url) => { delete window[cb]; s.remove(); resolve(url); };
        const timer = setTimeout(() => done(''), 8000);
        window[cb] = (d) => {
            clearTimeout(timer);
            const hit = d?.results?.[0]?.artworkUrl100;
            done(hit ? hit.replace(/\/\d+x\d+bb\./, '/600x600bb.') : '');
        };
        const q = new URLSearchParams({ term: `${artist} ${title}`, entity: 'song', limit: '1', callback: cb });
        s.src = `https://itunes.apple.com/search?${q}`;
        s.onerror = () => { clearTimeout(timer); done(''); };
        document.head.appendChild(s);
    });
    artCache.set(key, p);
    return p;
}

// ---- stole.cc's live status, while there's no helper here ---------------------------------------------
// The helper on a Mac (with "Live auf stole.cc" on) writes what plays to Lanyard: title, artist, album,
// the place in the song and when it said so. Read every ten seconds, it's enough for the name, the
// cover, and roughly placed words.

let lanyardTimer = 0, lanyardSig = '';
async function pollLanyard() {
    if (helper || document.hidden) return;
    try {
        const body = await (await fetch(LANYARD, { cache: 'no-store' })).json();
        if (helper) return;
        let m = null;
        try { m = JSON.parse(body?.data?.kv?.music || 'null'); } catch { m = null; }
        let state = 'off';
        if (m?.at && m.title) {
            const age = Date.now() - m.at;
            const left = Math.max(0, ((m.duration || 0) - (m.position || 0)) * 1000);
            if (m.state === 'playing' && (age < 5 * 60e3 || age < left + 60e3)) state = 'playing';
            else if (m.state === 'paused' && age < 30 * 60e3) state = 'paused';
        }
        const sig = state === 'off' ? 'off' : `${m.title}|${m.artist}|${state}|${m.at}`;
        if (sig === lanyardSig) return;
        lanyardSig = sig;
        if (state === 'off') { if (song.from === 'lanyard') setSong({ state: 'off' }, 'lanyard'); }
        else {
            const position = (m.position || 0) + (state === 'playing' ? (Date.now() - m.at) / 1000 : 0);
            setSong({ state, title: m.title, artist: m.artist, album: m.album, duration: m.duration, position, id: `${m.title}|${m.artist}` }, 'lanyard');
        }
        refresh();
    } catch { /* offline: try again later */ }
}
function startLanyard() { if (!lanyardTimer) { pollLanyard(); lanyardTimer = setInterval(pollLanyard, 10000); } }
function stopLanyard() { clearInterval(lanyardTimer); lanyardTimer = 0; lanyardSig = ''; }

// ---- an audio input, as the other way (BlackHole, a microphone) ------------------------------------------

let inputMode = 'none', inputAnalyser = null, inputCtx = null, inputStream = null, inputName = '';
async function useInput(deviceId) {
    try {
        inputStream?.getTracks().forEach((t) => t.stop());
        inputStream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        inputCtx = inputCtx || new AudioContext();
        await inputCtx.resume();
        const src = inputCtx.createMediaStreamSource(inputStream);
        inputAnalyser = inputCtx.createAnalyser();
        inputAnalyser.fftSize = 2048;
        inputAnalyser.smoothingTimeConstant = 0.72;
        src.connect(inputAnalyser);
        const track = inputStream.getAudioTracks()[0];
        inputName = track?.label || 'audio input';
        store.set('stole:player:input', track?.getSettings?.().deviceId || '');
        inputMode = 'input';
        // the list of inputs, now that their names may be read
        const sel = $('#inputSel');
        const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
        sel.replaceChildren(...devices.map((d) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || 'Input'; o.selected = d.label === inputName; return o; }));
        sel.hidden = devices.length < 2;
        if (!helper) startLanyard();
        refresh();
    } catch {
        $('#inputBtn').textContent = 'No access to an input';
    }
}
$('#inputBtn').addEventListener('click', () => useInput(store.get('stole:player:input') || undefined));
$('#inputSel').addEventListener('change', (e) => useInput(e.target.value));

// ---- the phone as the remote ---------------------------------------------------------------------------

function setRemote(r) {
    remoteInfo = r && r.enabled ? r : (r ? { enabled: false } : null);
    const box = $('#remoteBox');
    box.dataset.state = !helper ? 'none' : remoteInfo?.enabled ? 'on' : 'off';
    if (remoteInfo?.enabled) {
        $('#remoteQr').src = remoteInfo.qr || '';
        $('#remoteUrl').textContent = remoteInfo.url || '';
        $('#remotePhones').textContent = remoteInfo.phones ? `${remoteInfo.phones} phone${remoteInfo.phones > 1 ? 's' : ''} connected` : 'No phone connected yet';
    }
}
$('#remoteOn').addEventListener('click', () => send('remote', { value: true }));
$('#remoteOff').addEventListener('click', () => send('remote', { value: false }));
setRemote(null);

// ---- the state on screen ---------------------------------------------------------------------------------

const statusEl = $('#status'), statusText = $('#statusText'), ctrls = $('#ctrls'), rest = $('#rest');
function refresh() {
    let state = 'search', text = 'Looking for your Mac …';
    if (helper) {
        const a = helperAudio.state;
        if (a === 'on') { state = 'on'; text = 'Connected to your Mac'; }
        else if (a === 'silent' || a === 'denied') { state = 'warn'; text = 'No sound arrives: allow system audio recording'; }
        else { state = 'warn'; text = 'Connected, but not listening'; }
        if (song.state === 'denied') { state = 'warn'; text = 'Allow the helper to control Music'; }
    } else if (inputMode === 'input') {
        state = 'on'; text = `Listening: ${inputName}`;
    } else if (song.from === 'lanyard' && song.title) {
        text = 'Not connected · song from the live status';
    } else if (safari && !onThisMac) {
        state = 'warn'; text = 'Safari: open the player from the app';
    }
    statusEl.dataset.state = state;
    statusText.textContent = text;
    ctrls.hidden = !helper;
    ctrls.classList.toggle('is-playing', song.state === 'playing');
    const analyser = helper ? live : inputMode === 'input' ? inputAnalyser : null;
    if (termAudio.analyser !== analyser) sync({ analyser });
    $('#remoteBox').dataset.state = !helper ? 'none' : remoteInfo?.enabled ? 'on' : 'off';
}

// every frame: the progress, the words, whether it's playing, whether there's anything at all
function tick(nowMs) {
    const playing = helper
        ? (song.state === 'playing' || live.level > 0.003) && !live.stale
        : inputMode === 'input';
    if (playing !== termAudio.playing) sync({ playing });
    const active = playing || !!song.title;
    rest.classList.toggle('gone', active);
    $('#now').classList.toggle('is-hidden', !active || infoHidden);
    const p = position();
    if (song.duration > 0) {
        $('#tCur').textContent = fmt(p);
        $('#tDur').textContent = fmt(song.duration);
        $('#tBar').style.width = `${Math.min(100, (p / song.duration) * 100)}%`;
    }
    // the words go with what's heard: as late as the sound is set to be
    if (lyricsOn && song.from === 'helper') ly.tick(p - live.delay);
    listenForDrops(nowMs);
    requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---- buttons, panels, keys ---------------------------------------------------------------------------------

$('#playBtn').addEventListener('click', () => {
    send('playpause');
    // show it right away; the helper confirms in a moment
    if (song.state === 'playing' || song.state === 'paused') {
        song.position = position(); song.at = performance.now();
        song.state = song.state === 'playing' ? 'paused' : 'playing';
        renderSong(false); refresh();
    }
});
$('#nextBtn').addEventListener('click', () => send('next'));
$('#prevBtn').addEventListener('click', () => send('previous'));
$('#status').addEventListener('click', () => (helper ? togglePanel($('#settings')) : togglePanel($('#setup'))));
$('#setBtn').addEventListener('click', () => togglePanel($('#settings')));
$('#helpBtn').addEventListener('click', () => { closePanel($('#settings')); openPanel($('#setup')); });

function openPanel(p) { for (const q of document.querySelectorAll('.panel')) if (q !== p) q.hidden = true; p.hidden = false; wake(); }
function closePanel(p) { if (p.hidden) return; p.hidden = true; if (p.id === 'setup') sessionStorage.setItem('stole:player:setup-closed', '1'); }
function togglePanel(p) { if (p.hidden) openPanel(p); else closePanel(p); }
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => closePanel(b.closest('.panel')));

// the delay for the ear
const syncOut = $('#syncOut');
function setDelay(ms) {
    ms = Math.max(0, Math.min(500, Math.round(ms / 10) * 10));
    live.delay = ms / 1000;
    store.set('stole:player:delay', String(ms));
    syncOut.textContent = `${ms} ms`;
}
setDelay(live.delay * 1000);
$('#syncDown').addEventListener('click', () => setDelay(live.delay * 1000 - 10));
$('#syncUp').addEventListener('click', () => setDelay(live.delay * 1000 + 10));

// the song's name on screen, or only the picture
let infoHidden = store.get('stole:player:info') === 'off';
const infoBtn = $('#infoBtn');
function setInfo(hidden) {
    infoHidden = hidden;
    store.set('stole:player:info', hidden ? 'off' : 'on');
    infoBtn.textContent = hidden ? 'Show' : 'Hide';
    report();
}
setInfo(infoHidden);
infoBtn.addEventListener('click', () => setInfo(!infoHidden));
setLyrics(lyricsOn);

// full screen: for the second monitor
const fullscreen = () => { const r = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); r?.catch?.(() => {}); };
$('#fsBtn').addEventListener('click', fullscreen);

// idle: after a few still seconds, only the picture, the words and the song stay
let idleTimer = 0;
function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
        if (document.querySelector('.panel:not([hidden])') || document.querySelector('.bar:hover, .ctrls:hover')) { wake(); return; }
        document.body.classList.add('idle');
    }, 3200);
}
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(ev, wake, { passive: true });
wake();

addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, select, textarea')) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'e' || k === 'E') step(1, { manual: true });
    else if (k === 'ArrowLeft') step(-1, { manual: true });
    else if (k === ' ' || k === 'k' || k === 'K') { e.preventDefault(); $('#playBtn').click(); }
    else if (k === 'n' || k === 'N') send('next');
    else if (k === 'p' || k === 'P') send('previous');
    else if (k === 'f' || k === 'F') fullscreen();
    else if (k === 'i' || k === 'I') setInfo(!infoHidden);
    else if (k === 'l' || k === 'L') setLyrics(!lyricsOn, { manual: true });
    else if (k === 'c' || k === 'C') setColours(COLOURS[(COLOURS.findIndex(([c]) => c === colours) + 1) % COLOURS.length][0], { manual: true });
    else if (k === 'd' || k === 'D') drop(performance.now() / 1000);
    else if (k === '[') setDelay(live.delay * 1000 - 10);
    else if (k === ']') setDelay(live.delay * 1000 + 10);
    else if (k === 'Escape') for (const p of document.querySelectorAll('.panel')) closePanel(p);
    else return;
    // the button the key stands for shouldn't keep a focus ring
    if (document.activeElement?.matches?.('button')) document.activeElement.blur();
});

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
refresh();
connect();
