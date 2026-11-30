// The music page: the playlist playing, a big visualizer of it, and the homepage's player.
//
// It stands on its own: nothing on the homepage links here, and it keeps its own song, place and
// volume. The visualizers are the smooth ones (../term/terrain.js, ring, waves, orb, bars), drawn
// by the terminal's engine on a transparent canvas over the cover (huge, blurred). Their colours,
// and the page's glows, follow each song's cover. E (or the pills at the top) goes to the next one.

import { createTerm } from '../term/engine.js';
import { coverPalette } from '../term/palette.js';

const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const PLAYLIST = window.STOLE_PLAYLIST?.tracks?.length ? window.STOLE_PLAYLIST : { name: 'music', url: '', tracks: [] };
const tracks = PLAYLIST.tracks.filter((t) => t.preview || t.file).map((t) => ({ ...t, file: t.file ? `../${t.file}` : undefined }));
const coverUrl = (t, px) => (t?.art ? t.art.replace(/\/\d+x\d+bb\./, `/${px}x${px}bb.`) : '');
const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

const audio = $('#audio'), dock = $('#dock'), start = $('#start'), seek = $('#seek'), vol = $('#vol');
$('#plName').textContent = PLAYLIST.name;
$('#count').textContent = `${PLAYLIST.tracks.length} songs`;
if (PLAYLIST.url) $('#apple').href = PLAYLIST.url; else $('#apple').hidden = true;

// ---- the visualizers ------------------------------------------------------------------------------

const STYLES = ['terrain', 'ring', 'waves', 'orb', 'bars'];
let style = STYLES.includes(store.get('stole:music:style')) ? store.get('stole:music:style') : 'terrain';
const term = createTerm($('#stage'), { reduceMotion, transparent: true, onClick: () => toggle() });
const termAudio = { analyser: null, audio, playing: false, track: null, palette: null };
term.setAudio(termAudio);
const sync = (part) => { Object.assign(termAudio, part); term.setAudio(part); };
const pills = $('#styles');
for (const s of STYLES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s;
    b.dataset.style = s;
    b.addEventListener('click', () => show(s));
    pills.appendChild(b);
}
const kbd = document.createElement('kbd');
kbd.textContent = 'E';
kbd.title = 'E: the next one';
pills.lastChild.after(kbd);
let switching = false;
async function show(s) {
    if (switching) return;
    switching = true;
    style = s;
    store.set('stole:music:style', s);
    for (const b of pills.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.style === s));
    term.stop();
    await new Promise((done) => setTimeout(done, reduceMotion.matches ? 0 : 160));
    try { await term.run(s); } finally { switching = false; }
}
show(style);

// ---- sound: through Web Audio, for the analyser (and a volume iOS listens to) ------------------

let actx, gain = null;
function graph() {
    if (actx !== undefined) return;
    actx = null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { actx = new AC(); } catch { actx = null; return; }
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    if (!location.protocol.startsWith('http')) return;  // from a file the sound would be silenced
    try {
        const src = actx.createMediaElementSource(audio);
        gain = actx.createGain();
        src.connect(gain).connect(actx.destination);
        const analyser = actx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.72;
        src.connect(analyser);
        sync({ analyser });
        applyVolume();
    } catch { gain = null; }
}
let volume = Math.min(100, Math.max(0, parseInt(store.get('stole:music:vol') ?? '70', 10) || 0));
vol.value = volume;
const paint = (input) => input.style.setProperty('--p', `${(input.value - input.min) / (input.max - input.min) * 100}%`);
paint(vol);
function applyVolume() {
    const v = (volume / 100) ** 2;
    if (gain) { audio.volume = 1; gain.gain.setTargetAtTime(v, actx.currentTime, 0.04); } else audio.volume = v;
}
applyVolume();
vol.addEventListener('input', () => { volume = +vol.value; paint(vol); applyVolume(); store.set('stole:music:vol', String(volume)); });

// ---- the queue: shuffled, with a history to go back through ------------------------------------

let current = null, queue = [], wantPlay = false, errors = 0;
const history = [];
const shuffle = (list) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };

async function play() {
    graph();
    if (actx && actx.state === 'suspended') actx.resume();
    try { await audio.play(); } catch (e) { if (e.name === 'NotAllowedError') wantPlay = false; }
}
function toggle() {
    if (!current) return;
    if (audio.paused) { wantPlay = true; play(); } else { wantPlay = false; audio.pause(); }
}
function load(t, autoplay, at = 0) {
    current = t;
    wantPlay = autoplay;
    if (!queue.length) queue = shuffle(tracks.filter((x) => x !== t));
    seek.disabled = true;
    if (location.protocol.startsWith('http')) audio.crossOrigin = 'anonymous';
    audio.src = t.file || t.preview;
    if (at > 1) audio.addEventListener('loadedmetadata', () => { audio.currentTime = Math.min(at, (audio.duration || at + 1) - 1); }, { once: true });
    showTrack(t);
    if (autoplay) play();
}
function next(autoplay = wantPlay) {
    if (current) history.push(current);
    if (!queue.length) queue = shuffle(tracks.filter((x) => x !== current));
    load(queue.shift(), autoplay);
}
function prev() {
    if (audio.currentTime > 3 || !history.length) { audio.currentTime = 0; return; }
    if (current) queue.unshift(current);
    load(history.pop(), wantPlay);
}

// ---- what's on: the player, the page's colours, the backdrop ------------------------------------

let bgFront = $('#bgA'), bgBack = $('#bgB');
function showTrack(t) {
    $('#npTitle').textContent = t.title;
    $('#npArtist').textContent = t.artist;
    const text = $('#npText');
    text.classList.remove('is-new'); void text.offsetWidth; text.classList.add('is-new');
    const art = coverUrl(t, 160);
    if (art) $('#npArt').src = art; else $('#npArt').removeAttribute('src');
    document.title = `${t.title} · ${t.artist}`;
    if (art) {
        // the backdrop: the new cover fades in over the old one
        const img = bgBack;
        img.onload = () => { img.classList.add('on'); bgFront.classList.remove('on'); [bgFront, bgBack] = [bgBack, bgFront]; };
        img.src = coverUrl(t, 300);
    }
    sync({ track: t });
    coverPalette(coverUrl(t, 100), t.accent || t.fg).then((p) => {
        if (current !== t) return;
        sync({ palette: p });
        const css = (c) => `rgb(${c.map(Math.round).join(',')})`;
        root.style.setProperty('--c1', css(p.low));
        root.style.setProperty('--c2', css(p.mid));
        root.style.setProperty('--c3', css(p.high));
    });
    if ('mediaSession' in navigator && 'MediaMetadata' in window) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: PLAYLIST.name, artwork: t.art ? [{ src: coverUrl(t, 512), sizes: '512x512', type: 'image/jpeg' }] : [] });
    }
    time();
}
let seeking = false;
function time() {
    const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 30, c = audio.currentTime || 0;
    $('#tCur').textContent = fmt(c);
    $('#tDur').textContent = fmt(d);
    if (!seeking) { seek.value = Math.round((c / d) * 1000); paint(seek); }
}
function setPlaying(p) {
    dock.classList.toggle('is-playing', p);
    $('#playBtn').setAttribute('aria-label', p ? 'Pause' : 'Play');
    if (p) start.classList.add('gone');
    sync({ playing: p });
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = p ? 'playing' : 'paused';
}

// a preview link that has gone stale gets a fresh one from the iTunes lookup, once
async function fresh(id) {
    try {
        const res = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&country=de&entity=song`);
        return (await res.json()).results?.find((r) => r.previewUrl)?.previewUrl || null;
    } catch { return null; }
}
audio.addEventListener('error', async () => {
    const t = current;
    if (!t || !audio.error) return;
    if (!t.file && !t.refreshed) {
        t.refreshed = true;
        const url = await fresh(t.id);
        if (url && current === t) { t.preview = url; load(t, wantPlay); return; }
    }
    if (++errors > 4) { wantPlay = false; return; }
    next(wantPlay);
});
audio.addEventListener('play', () => setPlaying(true));
audio.addEventListener('playing', () => { errors = 0; setPlaying(true); });
audio.addEventListener('pause', () => setPlaying(false));
audio.addEventListener('ended', () => next(true));
audio.addEventListener('timeupdate', time);
audio.addEventListener('loadedmetadata', () => { seek.disabled = false; time(); });

seek.addEventListener('input', () => { seeking = true; paint(seek); $('#tCur').textContent = fmt((seek.value / 1000) * (audio.duration || 30)); });
seek.addEventListener('change', () => { seeking = false; if (Number.isFinite(audio.duration)) audio.currentTime = (seek.value / 1000) * audio.duration; });

$('#playBtn').addEventListener('click', toggle);
$('#nextBtn').addEventListener('click', () => next());
$('#prevBtn').addEventListener('click', prev);
start.addEventListener('click', () => { wantPlay = true; play(); });
// Space and K play and pause, J and L (or the arrows) go back and forward five seconds, N and P
// change songs, E the visualizer. A button reached with Tab still takes Space for itself.
let focusByPointer = false;  // how the focus got where it is: a click, or Tab
document.addEventListener('pointerdown', () => { focusByPointer = true; }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Tab') focusByPointer = false; }, true);
document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t.tagName === 'INPUT' && t.type !== 'range') return;
    const k = e.key.toLowerCase();
    const by = (d) => { if (Number.isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(audio.duration - 0.25, audio.currentTime + d)); };
    if (k === 'j' || e.key === 'ArrowLeft') { e.preventDefault(); by(-5); return; }
    if (k === 'l' || e.key === 'ArrowRight') { e.preventDefault(); by(5); return; }
    if (e.repeat) return;
    const keyboardOnControl = (t.tagName === 'BUTTON' || t.tagName === 'A') && !focusByPointer;
    if ((e.code === 'Space' && !keyboardOnControl) || k === 'k') {
        e.preventDefault();
        if (t.tagName === 'BUTTON' || t.tagName === 'A') t.blur();  // or Space presses it again on the way up
        toggle();
    }
    else if (k === 'e') show(STYLES[(STYLES.indexOf(style) + 1) % STYLES.length]);
    else if (k === 'n') next();
    else if (k === 'p') prev();
});
if ('mediaSession' in navigator) {
    const on = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* not supported */ } };
    on('play', () => { wantPlay = true; play(); });
    on('pause', () => { wantPlay = false; audio.pause(); });
    on('nexttrack', () => next());
    on('previoustrack', prev);
}

// ---- where it was: on a reload within the hour, the same song at the same place ------------------

const save = () => { if (current) store.set('stole:music:np', JSON.stringify({ id: current.id, t: audio.currentTime || 0, at: Date.now() })); };
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
let saved = 0;
audio.addEventListener('timeupdate', () => { if (Date.now() - saved > 3000) { saved = Date.now(); save(); } });
let np = null;
try { np = JSON.parse(store.get('stole:music:np') || 'null'); } catch { /* not ours */ }
const was = np && Date.now() - np.at < 60 * 60 * 1000 ? tracks.find((x) => x.id === np.id) : null;
if (tracks.length) load(was || tracks[Math.floor(Math.random() * tracks.length)], false, was ? np.t : 0);
