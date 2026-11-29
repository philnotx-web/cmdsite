// stole.cc/music: the playlist playing, a big equalizer of it, and a mini player.
//
// The equalizer is the terminal's visualizer (../term/viz.js) on the whole page, on a transparent
// canvas over the cover (huge, blurred) and glows in the cover's colours. The colours of the bars,
// the glows, the seek bar and the play button follow each song's cover. It carries on with the song
// the homepage was playing, where it was (both keep it in localStorage as stole:np), and the volume
// is the same one too.

import { createTerm } from '../term/engine.js';
import { coverPalette } from '../term/palette.js';

const $ = (s) => document.querySelector(s);
const root = document.documentElement;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const PLAYLIST = window.STOLE_PLAYLIST?.tracks?.length ? window.STOLE_PLAYLIST : { name: 'stole.cc', url: '', tracks: [] };
const tracks = PLAYLIST.tracks.filter((t) => t.preview || t.file).map((t) => ({ ...t, file: t.file ? `../${t.file}` : undefined }));
const coverUrl = (t, px) => (t?.art ? t.art.replace(/\/\d+x\d+bb\./, `/${px}x${px}bb.`) : '');
const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

const audio = $('#audio');
const mini = $('#mini'), start = $('#start'), pos = $('#pos'), vol = $('#vol');
$('#count').textContent = `${PLAYLIST.name} · ${PLAYLIST.tracks.length} songs`;
if (PLAYLIST.url) $('#apple').href = PLAYLIST.url; else $('#apple').hidden = true;

// ---- the equalizer ------------------------------------------------------------------------------

const term = createTerm($('#stage'), { reduceMotion, transparent: true, onClick: () => toggle() });
const termAudio = { analyser: null, audio, playing: false, track: null, palette: null };
term.setAudio(termAudio);
term.run('viz', { header: false });
const sync = (part) => { Object.assign(termAudio, part); term.setAudio(part); };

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
let volume = Math.min(100, Math.max(0, parseInt(store.get('stole:vol') ?? '70', 10) || 0));
vol.value = volume;
const paint = (input) => input.style.setProperty('--p', `${(input.value - input.min) / (input.max - input.min) * 100}%`);
paint(vol);
function applyVolume() {
    const v = (volume / 100) ** 2;
    if (gain) { audio.volume = 1; gain.gain.setTargetAtTime(v, actx.currentTime, 0.04); } else audio.volume = v;
}
applyVolume();
vol.addEventListener('input', () => { volume = +vol.value; paint(vol); applyVolume(); store.set('stole:vol', String(volume)); });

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
    pos.disabled = true;
    if (location.protocol.startsWith('http')) audio.crossOrigin = 'anonymous';
    audio.src = t.file || t.preview;
    if (at > 1) audio.addEventListener('loadedmetadata', () => { audio.currentTime = Math.min(at, (audio.duration || at + 1) - 1); }, { once: true });
    show(t);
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
function show(t) {
    $('#title').textContent = t.title;
    $('#artist').textContent = t.artist;
    const text = $('#text');
    text.classList.remove('fresh'); void text.offsetWidth; text.classList.add('fresh');
    const art = coverUrl(t, 160);
    if (art) $('#art').src = art; else $('#art').removeAttribute('src');
    document.title = `${t.title} · music · stole.cc`;
    // the backdrop: the new cover fades in over the old one
    if (art) {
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
function time() {
    const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 30, c = audio.currentTime || 0;
    $('#cur').textContent = fmt(c);
    $('#dur').textContent = fmt(d);
    if (!seeking) { pos.value = Math.round((c / d) * 1000); paint(pos); }
}
function playing(p) {
    mini.classList.toggle('playing', p);
    $('#play').setAttribute('aria-label', p ? 'Pause' : 'Play');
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
audio.addEventListener('play', () => playing(true));
audio.addEventListener('playing', () => { errors = 0; playing(true); });
audio.addEventListener('pause', () => playing(false));
audio.addEventListener('ended', () => next(true));
audio.addEventListener('timeupdate', time);
audio.addEventListener('loadedmetadata', () => { pos.disabled = false; time(); });

let seeking = false;
pos.addEventListener('input', () => { seeking = true; paint(pos); $('#cur').textContent = fmt((pos.value / 1000) * (audio.duration || 30)); });
pos.addEventListener('change', () => { seeking = false; if (Number.isFinite(audio.duration)) audio.currentTime = (pos.value / 1000) * audio.duration; });

$('#play').addEventListener('click', toggle);
$('#next').addEventListener('click', () => next());
$('#prev').addEventListener('click', prev);
start.addEventListener('click', () => { wantPlay = true; play(); });
document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); toggle(); }
    else if (k === 'n') next();
    else if (k === 'p') prev();
    else if (e.key === 'ArrowRight') audio.currentTime = Math.min((audio.duration || 30) - 0.5, audio.currentTime + 5);
    else if (e.key === 'ArrowLeft') audio.currentTime = Math.max(0, audio.currentTime - 5);
});
if ('mediaSession' in navigator) {
    const on = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* not supported */ } };
    on('play', () => { wantPlay = true; play(); });
    on('pause', () => { wantPlay = false; audio.pause(); });
    on('nexttrack', () => next());
    on('previoustrack', prev);
}

// ---- where it was: carry on from the homepage, and leave word for it --------------------------

const save = () => { if (current) store.set('stole:np', JSON.stringify({ id: current.id, t: audio.currentTime || 0, playing: !audio.paused, at: Date.now() })); };
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
let saved = 0;
audio.addEventListener('timeupdate', () => { if (Date.now() - saved > 3000) { saved = Date.now(); save(); } });

let np = null;
try { np = JSON.parse(store.get('stole:np') || 'null'); } catch { /* not ours */ }
const was = np && Date.now() - np.at < 30 * 60 * 1000 ? tracks.find((x) => x.id === np.id) : null;
if (tracks.length) {
    // it was playing: try to go on playing (a browser may want a click first; the button stays then)
    load(was || tracks[Math.floor(Math.random() * tracks.length)], !!(was && np.playing), was ? np.t : 0);
}
