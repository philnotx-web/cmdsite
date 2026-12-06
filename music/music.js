// The music page: the playlist playing, with the big visualizers of /player.
//
// It stands on its own: nothing on the homepage links here, and it keeps its own song, place and
// volume. The visualizer fills the page; the song sits at its foot (cover, title, artist, time),
// the buttons at the right, the visualizers in the bar at the top. Q (or Songs) slides the list in,
// with a search over title, artist and album. After a few still seconds the bar and buttons go.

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
const coverUrl = (t, px, type = 'webp') => (t?.art ? t.art.replace(/\/\d+x\d+bb\.\w+$/, `/${px}x${px}bb.${type}`) : '');
const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

const audio = $('#audio'), start = $('#start'), seek = $('#seek'), vol = $('#vol');
$('#plName').textContent = PLAYLIST.name;
$('#plCount').textContent = `${tracks.length} songs`;
if (PLAYLIST.url) $('#apple').href = PLAYLIST.url; else $('#apple').hidden = true;

// ---- the visualizers ------------------------------------------------------------------------------

const STYLES = ['terrain', 'ring', 'waves', 'orb', 'bars'];
let style = STYLES.includes(store.get('stole:music:style')) ? store.get('stole:music:style') : 'terrain';
let closedAt = 0;  // a click that closed the songs list doesn't also pause
const term = createTerm($('#stage'), { reduceMotion, transparent: true, onClick: () => { if (performance.now() - closedAt > 600) toggle(); } });
const termAudio = { analyser: null, audio, playing: false, track: null, palette: null };
term.setAudio(termAudio);
const sync = (part) => { Object.assign(termAudio, part); term.setAudio(part); };
const pills = $('#styles');
for (const s of STYLES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s;
    b.dataset.style = s;
    b.title = 'Visualizer (← →)';
    b.addEventListener('click', () => show(s));
    pills.appendChild(b);
}
let switching = false, shown = null;
async function show(s) {
    style = s;
    store.set('stole:music:style', s);
    for (const b of pills.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.style === s));
    if (switching || shown === s) return;
    switching = true;
    try {
        term.stop();
        await new Promise((done) => setTimeout(done, reduceMotion.matches || !shown ? 0 : 160));
        shown = s;
        await term.run(s, { header: false });
    } finally {
        switching = false;
        if (style !== shown) show(style);  // another was asked for meanwhile
    }
}
const step = (d) => show(STYLES[(STYLES.indexOf(style) + d + STYLES.length) % STYLES.length]);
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
    const first = !current;
    current = t;
    wantPlay = autoplay;
    queue = queue.filter((x) => x !== t);
    if (!queue.length) queue = shuffle(tracks.filter((x) => x !== t));
    seek.disabled = true;
    if (location.protocol.startsWith('http')) audio.crossOrigin = 'anonymous';
    audio.src = t.file || t.preview;
    if (at > 1) audio.addEventListener('loadedmetadata', () => { audio.currentTime = Math.min(at, (audio.duration || at + 1) - 1); }, { once: true });
    showTrack(t, first);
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
// a song picked from the list: it plays now, and the shuffle goes on from there
function pick(t) {
    if (t === current) { if (audio.paused) { wantPlay = true; play(); } return; }
    if (current) history.push(current);
    load(t, true);
}

// ---- what's on: the song, the page's colours, the backdrop ---------------------------------------

const swap = (a, b, url) => {
    // the new picture fades in over the old one, once it has loaded
    const [front, back] = a.classList.contains('on') ? [a, b] : [b, a];
    back.onload = () => { back.classList.add('on'); front.classList.remove('on'); };
    back.src = url;
};
let songTimer = 0;
function showTrack(t, first) {
    const song = $('#song');
    const fill = () => {
        $('#songTitle').textContent = t.title;
        $('#songSub').innerHTML = '';
        const b = document.createElement('b');
        b.textContent = t.artist;
        $('#songSub').append(b, t.album ? ` · ${t.album}` : '');
        $('#songState').textContent = PLAYLIST.name;
    };
    clearTimeout(songTimer);
    if (first || reduceMotion.matches) fill();
    else {
        song.classList.remove('in');
        song.classList.add('out');
        songTimer = setTimeout(() => { fill(); song.classList.remove('out'); void song.offsetWidth; song.classList.add('in'); }, 320);
    }
    document.title = `${t.title} · ${t.artist}`;
    if (t.art) {
        swap($('#artA'), $('#artB'), coverUrl(t, 600));
        swap($('#bgA'), $('#bgB'), coverUrl(t, 300));
    }
    sync({ track: t });
    coverPalette(coverUrl(t, 100, 'jpg'), t.accent || t.fg).then((p) => {
        if (current !== t) return;
        sync({ palette: p });
        const css = (c) => `rgb(${c.map(Math.round).join(',')})`;
        root.style.setProperty('--c1', css(p.low));
        root.style.setProperty('--c2', css(p.mid));
        root.style.setProperty('--c3', css(p.high));
    });
    if ('mediaSession' in navigator && 'MediaMetadata' in window) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album || PLAYLIST.name, artwork: t.art ? [{ src: coverUrl(t, 512, 'jpg'), sizes: '512x512', type: 'image/jpeg' }] : [] });
    }
    markRow();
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
    document.body.classList.toggle('is-playing', p);
    document.body.classList.toggle('is-playing-page', p);
    $('#playBtn').setAttribute('aria-label', p ? 'Pause (Space)' : 'Play (Space)');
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
$('#startBtn').addEventListener('click', () => { wantPlay = true; play(); });

// ---- the songs: a list from the side, searchable ---------------------------------------------------

const drawer = $('#drawer'), list = $('#list'), search = $('#search'), songsBtn = $('#songsBtn');
const rows = new Map();
const fold = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
for (const t of tracks) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'row';
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.width = img.height = 44;
    if (t.art) { img.src = coverUrl(t, 100); img.srcset = `${coverUrl(t, 100)} 1x, ${coverUrl(t, 200)} 2x`; }
    const text = document.createElement('div');
    const title = document.createElement('b');
    title.textContent = t.title;
    const artist = document.createElement('span');
    artist.textContent = t.album ? `${t.artist} · ${t.album}` : t.artist;
    text.append(title, artist);
    const end = document.createElement('div');
    const dur = document.createElement('span');
    dur.className = 't';
    dur.textContent = t.ms ? fmt(t.ms / 1000) : '';
    const eq = document.createElement('span');
    eq.className = 'eq';
    eq.setAttribute('aria-hidden', 'true');
    eq.innerHTML = '<i></i><i></i><i></i>';
    end.append(dur, eq);
    b.append(img, text, end);
    b.addEventListener('click', () => pick(t));
    li.append(b);
    list.append(li);
    rows.set(t, { li, b, key: fold(`${t.title} ${t.artist} ${t.album || ''}`) });
}
function markRow() {
    for (const [t, r] of rows) {
        const on = t === current;
        r.b.classList.toggle('is-current', on);
        if (on) r.b.setAttribute('aria-current', 'true'); else r.b.removeAttribute('aria-current');
    }
}
search.addEventListener('input', () => {
    const words = fold(search.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const r of rows.values()) {
        const hit = words.every((w) => r.key.includes(w));
        r.li.hidden = !hit;
        if (hit) shown++;
    }
    $('#empty').hidden = shown > 0;
});
search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = [...rows.entries()].find(([, r]) => !r.li.hidden); if (first) pick(first[0]); }
    if (e.key === 'Escape') { if (search.value) { search.value = ''; search.dispatchEvent(new Event('input')); } else setDrawer(false); e.stopPropagation(); }
});
function setDrawer(open, { focus = false } = {}) {
    drawer.classList.toggle('open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    drawer.inert = !open;
    songsBtn.setAttribute('aria-expanded', String(open));
    if (open) {
        rows.get(current)?.b.scrollIntoView({ block: 'center' });
        if (focus) search.focus({ preventScroll: true });
    } else if (drawer.contains(document.activeElement)) songsBtn.focus({ preventScroll: true });
}
drawer.inert = true;
songsBtn.addEventListener('click', () => setDrawer(!drawer.classList.contains('open')));
// a click on the visualizer closes the list (and doesn't also pause)
document.addEventListener('pointerdown', (e) => {
    if (drawer.classList.contains('open') && !drawer.contains(e.target) && !songsBtn.contains(e.target)) { closedAt = performance.now(); setDrawer(false); }
}, true);

// ---- full screen, and the quiet after a few still seconds ------------------------------------------

const fullscreen = () => { const r = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); r?.catch?.(() => {}); };
$('#fsBtn').addEventListener('click', fullscreen);
let idleTimer = 0;
function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
        if (drawer.classList.contains('open') || audio.paused || document.querySelector('.bar:hover, .ctrls:hover')) { wake(); return; }
        document.body.classList.add('idle');
    }, 3200);
}
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) addEventListener(ev, wake, { passive: true });
wake();

// ---- keys -------------------------------------------------------------------------------------------
// Space and K play and pause, J and L go back and forward five seconds, N and P change songs,
// ← → (or E) the visualizer, Q the songs, / the search, F full screen. A button reached with Tab
// still takes Space for itself.
let focusByPointer = false;  // how the focus got where it is: a click, or Tab
document.addEventListener('pointerdown', () => { focusByPointer = true; }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Tab') focusByPointer = false; }, true);
document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t.tagName === 'INPUT' && t.type !== 'range') return;
    const k = e.key.toLowerCase();
    const by = (d) => { if (Number.isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(audio.duration - 0.25, audio.currentTime + d)); };
    if (k === 'j') { e.preventDefault(); by(-5); return; }
    if (k === 'l') { e.preventDefault(); by(5); return; }
    if (e.repeat) return;
    if (t.type === 'range' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
    const keyboardOnControl = (t.tagName === 'BUTTON' || t.tagName === 'A') && !focusByPointer;
    if ((e.code === 'Space' && !keyboardOnControl) || k === 'k') {
        e.preventDefault();
        if (t.tagName === 'BUTTON' || t.tagName === 'A') t.blur();  // or Space presses it again on the way up
        toggle();
    }
    else if (e.key === 'ArrowRight' || k === 'e') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if (k === 'n') next();
    else if (k === 'p') prev();
    else if (k === 'f') fullscreen();
    else if (k === 'q') setDrawer(!drawer.classList.contains('open'));
    else if (e.key === '/') { e.preventDefault(); setDrawer(true, { focus: true }); }
    else if (e.key === 'Escape') setDrawer(false);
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
