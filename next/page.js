// Seven pages, one grid. On each: its word across the top, a narrow column with the small print at the
// left, one big block at the right (on a phone the three stand below each other), and one thing that
// moves: the eye, or a film made of characters. Scrolling pushes the
// next page up from below, on paper of its own colour, and presses the last one flat. The rows on the
// first page are the tabs of all the others: they fold up into the bar at the top.
//
// Every frame: plan() works out where everything belongs, springs carry it there, draw() prints it, and
// lay() puts the small print and the buttons (plain HTML) on top.

import { glyph, setWord, plain, wide, cutFor, CAT, STAR, cat } from './type.js';
import { inksFrom } from './inks.js';
import { TABLE } from './inks-table.js';
import { makePlayer, coverUrl } from './sound.js';
import { watch, makeFinder, songKey, fold, ago } from './mac.js';
import { HEAT, makeEye, makeMind } from './eye.js';
import { makeTapes } from './tape.js';
import { makeLook, LOOKS } from './look.js';

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
const box = (x, y, w, h) => ({ x, y, w, h }), pad = (b, p, q = p) => box(b.x + p, b.y + q, Math.max(0, b.w - 2 * p), Math.max(0, b.h - 2 * q));
const lerp = (a, b, t) => box(mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.w, b.w, t), mix(a.h, b.h, t));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)');
const PLAYLIST = window.STOLE_PLAYLIST, tracks = PLAYLIST.tracks;
const HOME = 0, DISCORD = 1, TELEGRAM = 2, EMAIL = 3, GITHUB = 4, LOOK = 5, PLAYED = 6, LIST = 7, LAST = 7;
const NAMES = ['STOLE.CC', 'DISCORD', 'TELEGRAM', 'EMAIL', 'GITHUB', 'VISUALS', 'RECENTLY PLAYED', 'PLAYLIST'], ALL = NAMES.length;
// what's on in the window of each page (Discord has the eye), and the names to write to
const FILM = { [HOME]: 'fire', [TELEGRAM]: 'riders', [EMAIL]: 'horses', [GITHUB]: 'city', [PLAYED]: 'pass', [LIST]: 'tunnel' };
const HANDLE = { [TELEGRAM]: ['@INTO', 'DUS'], [EMAIL]: ['P@', 'STOLE', '.CC'], [GITHUB]: ['PHIL', 'NOTX', '-WEB'] };
const signs = (s) => plain(s.normalize('NFC').replace(/ᓚᘏᗢ/g, ` ${CAT} `).replace(/ᛪ/g, ` ${STAR} `)).replace(new RegExp(`[^A-ZÄÖÜ0-9 .,:;'"!?&+/()@$€${CAT}${STAR}-]`, 'g'), '').replace(/\s+/g, ' ').trim();
// the name of the playlist: its little drawings are characters of this typeface
const TITLE = (signs(PLAYLIST.name || '') || 'PLAYLIST').split(' ');
// paper, ink, and a third colour. The playlist's page takes on those of the song once one plays
const INKS = [['#ff3d22', '#0c0403', '#ffe9c9'], ['#a48bff', '#0a0614', '#ffffff'], ['#3fa9ff', '#030a12', '#ffffff'], ['#f3e6cf', '#0d0905', '#ffffff'], ['#ff8ac4', '#12040b', '#ffffff'], ['#0b0a0d', '#f1ece2', '#ffffff'], ['#c9ee3a', '#0a0c02', '#ffffff'], ['#ff9124', '#1a0c05', '#fffaf5']];

let toastTimer = 0;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('is-on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('is-on'), 1900); }

// ---- inks and covers -----------------------------------------------------------------------------

const artId = (t) => (t.art || '').match(/\/([0-9a-f]{8})-[0-9a-f]{4}-/)?.[1] || t.art || t.title;
const known = new Map(Object.entries(TABLE).map(([k, v]) => [k, v.split(' ').map((h) => `#${h}`)]));
const seedOf = (s) => { let n = 7; for (const c of s) n = (n * 31 + c.charCodeAt(0)) % 9973; return n; };
function inksOf(t) {
    const k = artId(t), own = known.get(k);
    if (own) return own;
    const start = ['#ff9124', '#1a0c05', '#fffaf5'];
    known.set(k, start);
    if (t.art) picture(t, 60).ready.then((img) => {
        try {
            const c = el('canvas');
            c.width = c.height = 48;
            const x = c.getContext('2d', { willReadFrequently: true });
            x.drawImage(img, 0, 0, 48, 48);
            known.set(k, inksFrom(x.getImageData(0, 0, 48, 48).data, seedOf(t.title)));
            if (player.current && artId(player.current) === k) { if (started) setInks(known.get(k)); }
        } catch { /* not allowed to read it: the start colours stay */ }
    }).catch(() => {});
    return start;
}
const pictures = new Map();
function picture(t, px) {
    const src = coverUrl(t, px);
    let p = pictures.get(src);
    if (!p) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        p = { img, ok: false, ready: new Promise((yes, no) => { img.onload = () => { p.ok = true; yes(img); }; img.onerror = no; }) };
        p.ready.catch(() => {});
        if (src) img.src = src;
        pictures.set(src, p);
        if (pictures.size > 260) pictures.delete(pictures.keys().next().value);
    }
    return p;
}
// the cover as dots of ink on the third colour: that's what shows through the letters once they've been played
let print = null;
function makePrint(t, inks) {
    print = null;
    if (!t.art) return;
    picture(t, 300).ready.then((img) => {
        if (player.current !== t) return;
        const n = 96, cell = 11, c = el('canvas'), s = el('canvas'), sx = s.getContext('2d', { willReadFrequently: true }), x = c.getContext('2d');
        s.width = s.height = n;
        sx.drawImage(img, 0, 0, n, n);
        let d;
        try { d = sx.getImageData(0, 0, n, n).data; } catch { return; }
        c.width = c.height = n * cell;
        x.fillStyle = inks[2];
        x.fillRect(0, 0, c.width, c.height);
        x.fillStyle = inks[1];
        x.beginPath();
        const lum = (i) => (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255, all = [];
        for (let i = 0; i < d.length; i += 4) all.push(lum(i));
        // by rank instead of brightness: a black cover and a white one both come out half ink, half colour
        const rank = new Float32Array(all.length), lightInk = parseInt(inks[1].slice(1, 3), 16) > 128;
        [...all.keys()].sort((a, b) => all[a] - all[b]).forEach((i, r) => { rank[i] = r / all.length; });
        for (let y = 0; y < n; y++) for (let k = 0; k < n; k++) {
            const v = lightInk ? rank[y * n + k] : 1 - rank[y * n + k], r = Math.sqrt(v ** 1.7) * cell * 0.7;
            if (r > 0.7) { const cx = (k + 0.5 + (y % 2 ? 0.25 : -0.25)) * cell, cy = (y + 0.5) * cell; x.moveTo(cx + r, cy); x.arc(cx, cy, r, 0, 7); }
        }
        x.fill();
        print = c;
    }).catch(() => {});
}

// ---- springs ---------------------------------------------------------------------------------------

const STIFF = 250, DAMP = 23;
class Spring {   // a box on springs
    constructor(b) { this.p = [b.x, b.y, b.w, b.h]; this.v = [0, 0, 0, 0]; this.t = [...this.p]; this.wait = 0; }
    aim(b) { const t = this.t; t[0] = b.x; t[1] = b.y; t[2] = b.w; t[3] = b.h; }
    step(dt) {
        if (this.wait > 0) { this.wait -= dt; return; }
        const { p, v, t } = this;
        if (still.matches) { for (let i = 0; i < 4; i++) { p[i] = t[i]; v[i] = 0; } return; }
        for (let n = Math.ceil(dt / 0.009), h = dt / n; n > 0; n--) for (let i = 0; i < 4; i++) { v[i] += (STIFF * (t[i] - p[i]) - DAMP * v[i]) * h; p[i] += v[i] * h; }
    }
}
// moves what's on springs along with the box it's in, so only what happens inside the box is springy.
// ride: 1 sticks to it, a little less trails behind
function carry(p, from, to, ride = 1) {
    const kx = from.w > 4 ? to.w / from.w : 1, ky = from.h > 4 ? to.h / from.h : 1, x = to.x + (p[0] - from.x) * kx, y = to.y + (p[1] - from.y) * ky;
    p[0] += (x - p[0]) * ride; p[1] += (y - p[1]) * ride; p[2] += p[2] * (kx - 1) * ride; p[3] += p[3] * (ky - 1) * ride;
}
// a word: its letters, each on its own springs. When it's another word, the old one is pressed up
// out of the way by the new one.
class Word {
    constructor() { this.letters = []; this.gone = []; this.text = null; this.room = null; }
    aim(list, text, roll, room, ride = 1) {
        const now = this.letters;
        if (room) { if (this.room) for (const l of [...now, ...this.gone]) { carry(l.p, this.room, room, ride); carry(l.t, this.room, room); } this.room = { ...room }; }
        if (text !== this.text) {
            const first = this.text === null;
            this.text = text;
            // a page that's coming up brings its words along. Only the very first ones rise by themselves
            if (first && performance.now() > 1500) this.letters = list.map((b) => new Spring(b));
            else if ((roll || first) && !still.matches) {
                this.gone = first ? [] : now.map((l) => { const [x, y, w] = l.t; l.aim(box(x, y, w, 0)); return l; });
                this.letters = list.map((b, i) => { const l = new Spring(box(b.x, b.y + b.h, b.w, 0)); l.wait = first ? 0.05 + i * 0.03 : i * 0.012; return l; });
                this.gone.forEach((l, i) => { l.wait = i * 0.012; });
            } else {
                // typed: only what's new grows in
                while (this.letters.length > list.length) this.letters.pop();
                while (this.letters.length < list.length) { const b = list[this.letters.length]; this.letters.push(new Spring(box(b.x + b.w, b.y, 0, b.h))); }
            }
        }
        list.forEach((b, i) => { this.letters[i].aim(b); this.letters[i].c = b.c; });
    }
    clear() { this.letters = []; this.gone = []; this.text = null; this.room = null; }
    step(dt) {
        for (const l of this.letters) l.step(dt);
        if (this.gone.length) { for (const l of this.gone) l.step(dt); this.gone = this.gone.filter((l) => l.p[3] > 0.6); }
    }
}

// puts words into a box, on as many lines as makes the letters come closest to the wanted shape
// (width to height). Shorter lines get a little more height.
const cuts = new Map();
function lines(words, sep, n) {
    const key = `${words.join('|')}|${sep}|${n}`;
    if (cuts.has(key)) return cuts.get(key);
    const size = words.map((w) => [...w].reduce((s, c) => s + wide(c), 0)), gap = sep ? wide(sep) : 0, sum = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += size[i] + (i > a ? gap : 0); return s; };
    const best = Array.from({ length: n + 1 }, () => []);  // best[k][i]: the longest line when the first i words stand on k lines
    best[0][0] = [0, 0];
    for (let k = 1; k <= n; k++) for (let i = k; i <= words.length; i++) for (let j = k - 1; j < i; j++) { const b = best[k - 1][j]; if (!b) continue; const v = Math.max(b[0], sum(j, i)); if (!best[k][i] || v < best[k][i][0]) best[k][i] = [v, j]; }
    const out = [];
    for (let k = n, i = words.length; k > 0; k--) { const j = best[k][i][1]; out.unshift({ text: words.slice(j, i).join(sep), sum: sum(j, i) }); i = j; }
    if (cuts.size > 900) cuts.clear();
    cuts.set(key, out);
    return out;
}
function fit(words, sep, room, shape, swell, word, full = room) {
    // full: the room it has once its page is all there. The lines are broken for that one, so no letter
    // changes its line while the page is still moving
    const b = box(room.x, room.y, Math.max(1, room.w), Math.max(1, room.h)), fw = Math.max(1, full.w), fh = Math.max(1, full.h);
    // it takes a clear reason to break the lines anew, or a beat could make them jump to and fro
    const id = words.join('|'), stood = word?.stood?.id === id ? word.stood.n : 0;
    let best = null, cost = 1e9;
    for (let n = 1; n <= words.length; n++) {
        const l = lines(words, sep, n), a = (fw / (l.reduce((s, x) => s + x.sum, 0) / n)) / (fh / n), c = Math.abs(Math.log(a / shape)) - (n === stood ? 0.42 : 0);
        if (c < cost - 0.02) { cost = c; best = l; }
    }
    if (word) word.stood = { id, n: best.length };
    const n = best.length, g = Math.min(cut, cutFor(b.h / n, cut)), share = best.map((l) => l.sum ** -0.45), all = share.reduce((a, c) => a + c, 0), out = [];
    let y = b.y, at = 0;
    best.forEach((l, i) => {
        const h = Math.max(0, (b.h - g * (n - 1)) * share[i] / all), from = at;
        out.push(...setWord(l.text, b.x, y, b.w, h, { max: cut, swell: swell && ((k, len) => swell(from + k, b.x + ((k + 0.5) / len) * b.w, y + h / 2)) }));
        // the space where the line breaks stays in the word, so every letter keeps its number
        if (sep && i < n - 1) out.push({ c: ' ', x: b.x + b.w, y, w: 0, h });
        y += h + g;
        at += l.text.length + (sep ? 1 : 0);
    });
    return out;
}

// ---- the sheet, and how far it's scrolled ----------------------------------------------------------

const canvas = $('#sheet'), ctx = canvas.getContext('2d', { alpha: false });
let W = 0, H = 0, dpr = 1, phone = false, cut = 12, edge = 12, ty = 17, bar = 50, sideW = 340, textH = 0;
const HOLD = [0.3, 0.55, 0.45, 0.45, 0.45, 0.7, 0.5, 0], MOVE = 0.8;   // how long a page stays and how long the change takes, in screens
let starts = [], holds = [], screenful = 0;
function measure() {
    const was = [W, H, dpr].join();
    // a phone's address bar comes and goes while you scroll: the stage follows it, the way through the page doesn't
    if (root.clientWidth !== W || !matchMedia('(pointer: coarse)').matches) screenful = innerHeight;
    W = root.clientWidth; H = innerHeight;
    dpr = Math.min(2, devicePixelRatio || 1);
    if (was === [W, H, dpr].join()) return;
    touched = performance.now();
    phone = W < 760 || (W < 1000 && W < H * 0.8);
    ty = phone ? 16 : clamp(W * 0.0108, H < 560 ? 14 : 16, 25);
    cut = clamp(Math.min(W * 0.0085, H * 0.0145), 5, 14);
    edge = phone ? 8 : cut;
    bar = phone ? 46 : clamp(H * 0.064, 38, 64);
    sideW = phone ? W - 2 * edge : clamp(W * 0.235, 15 * ty, 26 * ty);
    root.style.setProperty('--type', `${ty}px`);
    root.classList.toggle('is-phone', phone);
    root.classList.toggle('is-low', H < 620);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    holds = HOLD.map((h, k) => (k === LIST ? tracks.length * (phone ? 13 : 15) : h * screenful));
    let y = 0;
    starts = holds.map((h) => { const s = y; y += h + MOVE * screenful; return s; });
    $('#length').style.height = `${Math.round(y - MOVE * screenful + H)}px`;
    cuts.clear();
    const b = rest(DISCORD).block;
    eye?.room(Math.max(b.w, phone ? 0 : W * 0.4), Math.max(b.h, H * 0.6), dpr);
}
// 0 to 7: which page, how far to the next one, and how far through its stay
function scrolled() {
    const y = clamp(scrollY, 0, starts[LAST] + holds[LAST]);
    let k = LAST;
    while (k > 0 && y < starts[k]) k--;
    const past = y - starts[k] - holds[k];
    if (past <= 0 || k === LAST) return { q: k, k, f: 0, raw: 0, along: clamp((y - starts[k]) / Math.max(1, holds[k])) };
    const raw = clamp(past / (MOVE * screenful));
    return { q: k + smooth(raw), k, f: smooth(raw), raw, along: 1 };
}
// a click on a tab goes there directly, past the pages in between
let detour = null;
function seen() {
    const s = scrolled(), d = detour;
    if (!d) return { ...s, n: s.f ? s.k + 1 : -1 };
    const t = (performance.now() - d.at) / 720;
    if (t >= 1) { detour = null; return { ...s, n: s.f ? s.k + 1 : -1 }; }
    const e = t * t * t * (t * (t * 6 - 15) + 10), f = d.to > d.from ? e : 1 - e;
    return { k: Math.min(d.from, d.to), n: Math.max(d.from, d.to), f: clamp(f, 0.0001, 0.9999) };
}
let goal = -1;
function go(k, along = 0) { goal = k; scrollTo({ top: starts[k] + holds[k] * along + (k ? 1 : 0), behavior: still.matches ? 'auto' : 'smooth' }); }
// nobody stops halfway between two pages: when the scrolling ends there, it goes on to the one it was heading for
let resting = 0, held = false, heading = 1, seenY = 0;
function settle() {
    if (held) { resting = setTimeout(settle, 120); return; }
    const s = scrolled();
    goal = -1;
    if (!s.raw) return;
    const on = heading > 0 ? s.raw > 0.03 : s.raw > 0.97;
    scrollTo({ top: on ? starts[s.k + 1] + 1 : starts[s.k] + holds[s.k], behavior: still.matches ? 'auto' : 'smooth' });
}
addEventListener('scroll', () => { if (scrollY !== seenY) heading = Math.sign(scrollY - seenY); seenY = scrollY; touched = performance.now(); clearTimeout(resting); resting = setTimeout(settle, 140); }, { passive: true });
addEventListener('touchstart', () => { held = true; }, { passive: true });
for (const e of ['touchend', 'touchcancel']) addEventListener(e, () => { held = false; }, { passive: true });

// ---- state -------------------------------------------------------------------------------------------

let songInks = INKS[LIST], wipe = null, started = false;
const inksFor = (k) => (k === LIST ? songInks : INKS[k]);
const tabs = NAMES.map(() => new Word()), big = NAMES.map(() => new Word());
const extra = { clock: new Word(), status: new Word(), doing: new Word(), telegram: new Word(), email: new Word(), github: new Word(), none: new Word(), look: LOOKS.map(() => new Word()) };
const tiles = { prev: new Spring(box(0, 0, 0, 0)), play: new Spring(box(0, 0, 0, 0)), next: new Spring(box(0, 0, 0, 0)) };
const mouse = { x: -1, y: -1, in: false, at: -1e5 };
const zeros = () => NAMES.map(() => 0), pull = zeros(), reach = zeros(), loud = zeros(), calm = zeros().fill(0.3), tilePull = [0, 0, 0], pickPull = LOOKS.map(() => 0);
// the fire has the colours of the eye, a little darker in the middle so that the letters keep their edges
const FIRE = HEAT.map((v, i) => (i < 9 ? v * 0.86 : v));
const none = [false, false], glass = zeros();
let L = null, bins = new Float32Array(48), tick = 0;
let eyeEach = 1, eyeTurn = 0, eyeSlow = 0;   // on a slow machine the eye and the films skip frames, the rest stays smooth
const copied = { discord: 0, telegram: 0, email: 0, github: 0 };
const person = { status: '', name: '', doing: null };
let lookPick = 0;
const lookFile = (file) => new URL(`looks/${file}`, import.meta.url).href;
const eye = makeEye(), mind = makeMind(), tapeAt = (file) => new URL(`tapes/${file}`, import.meta.url).href, tapes = makeTapes(tapeAt);

function setInks(next, from) {
    const old = songInks;
    songInks = next;
    if (from && !still.matches && old[0] !== next[0]) wipe = { old, t: 0, from };
    paintPanels();
}
function paintPanels() { panels.forEach((p, k) => { const c = inksFor(k), s = p.style; s.setProperty('--paper', c[0]); s.setProperty('--ink', c[1]); s.setProperty('--pop', c[2]); }); shownPaper = ''; }
let shownPaper = '';
function paintPage(k) {
    const c = inksFor(k);
    if (shownPaper === c[0]) return;
    shownPaper = c[0];
    const s = root.style;
    s.setProperty('--paper', c[0]); s.setProperty('--ink', c[1]); s.setProperty('--pop', c[2]);
    $('meta[name="theme-color"]').content = c[0];
}

// ---- plan: where everything belongs ------------------------------------------------------------------

const RANGE = [[45, 95], [95, 190], [190, 480], [480, 1300], [1300, 2800], [2100, 4200], [2800, 5600], [5600, 12000]];  // hertz: which part of the music moves which tab
// a page gets the space between y0 and y1. While that's little, its word takes all of it; the column and
// the block come up when there's nearly enough
const late = (v) => smooth((v - 0.5) / 0.42);
const wordShare = (k) => (k === HOME ? (phone ? 0.42 : 0.53) : phone ? 0.17 : H < 620 ? 0.22 : 0.29);
// on a phone: how high the name is, and a window that isn't the main thing (a very small one has no room for it)
const NAME_H = 112, band = () => (H < 620 ? -cut : Math.min(118, H * 0.14));
const sideHeight = (k) => ({ [HOME]: textH + 62, [DISCORD]: 72 + cut + 84 + cut + 50, [TELEGRAM]: NAME_H + cut + 50, [EMAIL]: NAME_H * 1.25 + cut + 50, [GITHUB]: NAME_H * 1.25 + cut + 50, [PLAYED]: 48 + cut + 72 + 30 + (band() > 0 ? band() + cut : 0), [LIST]: 48 + cut + 84 + cut + 58 + band() + cut })[k];
function part(k, y0, y1) {
    const full = H - (k ? bar : 0), h = Math.max(0, y1 - y0), o = clamp(h / full), r = late(o), m = Math.min(edge, h * 0.12), x = edge, w = W - 2 * edge, foot = k === LIST ? (phone ? 24 : 26) : 0;
    if (k === LOOK) {
        // no word and no column: the picture takes it all, down to a strip with the names of the four
        const strip = (phone ? 54 : clamp(H * 0.078, 48, 84)) * r;
        return { k, o, r, y0, y1, word: box(0, y0, W, 0), low: 0, side: box(0, y1 - strip, W, strip), block: box(0, y0, W, Math.max(0, h - strip)), foot: box(0, y1, W, 0) };
    }
    const A = full - 2 * edge, low = A * (1 - wordShare(k)) - cut, room = Math.max(1, h - 2 * m);
    const word = box(x, y0 + m, w, Math.max(1, room - (low + cut) * r)), y = word.y + word.h + cut * r, lh = Math.max(0, (low - foot) * r), p = { k, o, r, y0, y1, word, low: low - foot };
    if (phone) {
        const sh = sideHeight(k);
        // where somebody can be written to, what moves comes first and the buttons are at the thumb
        const bh = Math.max(0, lh - (sh + cut) * r), first = k === DISCORD || !!HANDLE[k];
        p.side = box(x, first ? y + bh + cut * r : y, w, sh * r);
        p.block = box(x, first ? y : y + (sh + cut) * r, w, bh);
    } else {
        p.side = box(x, y, sideW, lh);
        p.block = box(x + sideW + cut, y, w - sideW - cut, lh);
    }
    p.foot = box(x, y + lh + 4, w, 20);
    return p;
}
const rest = (k) => part(k, k ? bar : 0, H);
const over = (b, m = 0) => mouse.in && mouse.x >= b.x - m && mouse.x < b.x + b.w + m && mouse.y >= b.y - m && mouse.y < b.y + b.h + m;
function plan(t, dt) {
    const s = seen(), E = Math.min(1, dt * 10);
    player.listen();
    for (let k = 0; k < ALL; k++) {
        const v = player.playing && !still.matches ? player.level(...RANGE[k]) : 0;
        calm[k] += (v - calm[k]) * Math.min(1, dt * 0.9);
        const l = clamp((v - calm[k] * 0.82) * 3.4);
        loud[k] += (l - loud[k]) * Math.min(1, dt * (l > loud[k] ? 32 : 9));
    }
    if (player.playing && !still.matches) for (let i = 0; i < bins.length; i++) { const f = 60 * 2 ** ((i / bins.length) * 7), v = player.level(f, f * 1.16); bins[i] += (v - bins[i]) * Math.min(1, dt * 18); } else for (let i = 0; i < bins.length; i++) bins[i] *= 0.9;

    // the pages: one, or two while it changes
    const split = s.f ? mix(H, bar, s.f) : H, parts = [part(s.k, s.k ? bar : 0, split)];
    if (s.f) parts.push(part(s.n, split, H));
    const p = { s, parts, split, page: parts[s.f > 0.5 ? 1 : 0].k, at: (k) => parts.find((x) => x.k === k) };

    // the tabs: rows on the first page, then a bar. They get narrow first, like stairs, and then go up
    const away = s.k ? 1 : s.f, e1 = still.matches ? Number(away > 0.5) : smooth(away / 0.5), e2 = still.matches ? e1 : smooth((away - 0.34) / 0.6);
    for (let k = 0; k < ALL; k++) pull[k] += ((L && over(L.cells[k]) ? 1 : 0) - pull[k]) * E;
    const on = NAMES.map((_, k) => (s.k === HOME ? Number(k === (s.n > 0 ? s.n : 1)) : k === s.k ? 1 - s.f : k === s.n ? s.f : 0));
    const share = NAMES.map((n, k) => (phone ? 1 + on[k] * (n.length > 9 ? 5 : 4.4) : ([...n].reduce((a, c) => a + wide(c), 0) + 3) * (1 + 0.4 * on[k] + 0.18 * pull[k]))), all = share.reduce((a, c) => a + c, 0);
    let x = 0;
    p.barCells = share.map((v) => { const w = (W * v) / all, b = box(x, 0, w, bar); x += w; return b; });
    const home = p.at(HOME) || part(HOME, 0, bar), at0 = rest(HOME).block, gap = Math.max(3, cut * 0.5), tabbed = NAMES.map((_, k) => k).slice(1), rowH = (at0.h - (tabbed.length - 1) * gap) / tabbed.length;
    const grown = tabbed.map((k) => 1 + 0.42 * pull[k] * (1 - e1)), sum = grown.reduce((a, c) => a + c, 0);
    p.cells = [null];
    let ry = Math.min(at0.y, split - edge * (1 - e1) - at0.h);
    for (const k of tabbed) { const h = (rowH * tabbed.length * grown[k - 1]) / sum, c = p.barCells[k]; p.cells.push(box(mix(at0.x, c.x, e1), Math.max(0, mix(ry, 0, e2)), mix(at0.w, c.w, e1), mix(h, bar, e2))); ry += h + gap; }
    p.away = away; p.e1 = e1; p.e2 = e2;
    // stole.cc itself: what's above the rows, then the first tab
    const top0 = Math.min(at0.y, split - edge - at0.h), sideNow = phone ? (rest(HOME).side.h + cut) * (1 - smooth(away * 3)) : 0, slim = smooth(e2 * 1.7), bp = bar * 0.22, c0 = p.barCells[0];
    p.logo = box(mix(edge, c0.x + bp, e2), mix(edge, bp, e2), Math.max(1, mix(W - 2 * edge, c0.w - 2 * bp, slim)), Math.max(1, mix(Math.max(bar, top0 - edge - cut - sideNow), bar - 2 * bp, e2)));
    p.cells[0] = away < 1 ? box(0, 0, mix(W, c0.w, slim), p.logo.y + p.logo.h + mix(cut, bp, e2)) : c0;
    p.home = home;

    // the eye: in the O of the logo, then on its way to the block of the next page
    // on its way to another page it just goes with the logo
    const flies = s.k === HOME && s.n <= DISCORD, fly = flies ? smooth((away - 0.08) / 0.8) : 0;
    p.flies = s.k === HOME && (flies || away < 0.8);
    if (p.flies) {
        const o = tabs[0].letters[2]?.p, from = o ? box(o[0], o[1], Math.max(1, o[2]), Math.max(1, o[3])) : p.logo, to = rest(DISCORD).block;
        p.eye = { ...lerp(from, to, fly), round: 1 - fly, fly };
    } else if (p.at(DISCORD)) { const b = p.at(DISCORD).block, r = rest(DISCORD).block; p.eye = { ...box(b.x, b.y - (r.h - b.h) / 2, b.w, r.h), clip: b, round: 0, fly: 1 }; }
    return p;
}

// how wide each letter wants to be this moment: the pointer, the music, and a slow breath
const breath = (t, i, k) => (still.matches ? 0 : 0.1 * Math.sin(t * 0.8 - i * 0.7 + k * 1.9));
function swellFor(t, k, near, music = 0.45) {
    return (i, x, y) => {
        let v = 1 + breath(t, i, k) + loud[k % ALL] * (i % 2 ? 0.75 : -0.22) * music;
        if (mouse.in && near) v += near * 1.15 * Math.exp(-(((x - mouse.x) / (W * 0.085)) ** 2) - ((y - mouse.y) / (H * 0.2)) ** 2);
        return Math.max(0.35, v);
    };
}

// ---- the playlist: all songs at once, as stripes; the ones around the lens are big enough to read -------

const songs = tracks.map((t) => ({ t, title: plain(t.title.replace(/\s*[([].*$/, '')) || plain(t.title), hay: fold(`${t.title} ${t.artist} ${t.album || ''}`), on: 1, want: 1, y: 0, h: 0 }));
let lens = 0, lensMode = 'scroll', hot = 0, hotKey = 0;
function planRows(dt, b, along) {
    const E = Math.min(1, dt * 11);
    let n = 0;
    for (const s of songs) { s.on += (s.want - s.on) * (still.matches ? 1 : E); if (Math.abs(s.want - s.on) < 0.004) s.on = s.want; s.u = n + s.on / 2; n += s.on; }
    if (n < 0.01) { hot = -1; for (const s of songs) s.h = 0; return; }
    const inside = lensMode === 'mouse' && mouse.in && mouse.x > b.x && mouse.y > b.y && mouse.y < b.y + b.h;
    let aim = lens;
    if (lensMode === 'keys') aim = songs[hotKey]?.u ?? lens;
    else if (!inside) aim = along * n;
    else {
        // over a stripe too thin to read the lens goes there; over a readable one it stays put
        const at = songs.find((s) => s.h > 0 && mouse.y - b.y < s.y + s.h);
        if (at && at.h < 24) aim = at.u;
    }
    lens += (clamp(aim, 0, n) - lens) * (still.matches ? 1 : Math.min(1, dt * 12));
    const base = b.h / n, big = Math.max(clamp(b.h * 0.125, 52, 104), base), wideness = phone ? 2.1 : 2.5;
    let sum = 0;
    for (const s of songs) { s.h = s.on * mix(base, big, base >= big ? 1 : Math.exp(-(((s.u - lens) / wideness) ** 2))); sum += s.h; }
    // the lens takes from the rest: what's left over is shared by the stripes
    const lensH = songs.reduce((a, s) => a + (s.h > base * 1.6 ? s.h : 0), 0), rest = sum - lensH, k = base < big && rest > 0 ? Math.max(0.05, (b.h - lensH) / rest) : b.h / sum;
    let y = 0, near = 1e9;
    hot = -1;
    for (const [i, s] of songs.entries()) {
        if (base < big) { if (s.h <= base * 1.6) s.h *= k; } else s.h *= k;
        s.y = y; y += s.h;
        if (s.on < 0.5) continue;
        const d = inside ? (mouse.y - b.y >= s.y && mouse.y - b.y < s.y + s.h ? 0 : 1e9) : Math.abs(s.u - lens);
        if (d < near) { near = d; hot = i; }
    }
}

// ---- recently played -------------------------------------------------------------------------------------

let history = { recent: [], songs: [] }, live = null, played = [], playedSig = '';
const findSong = makeFinder(tracks), pyRows = $('#pyRows');
function setPlayed(items) {
    const sig = JSON.stringify(items.map((i) => [i.title, i.artist, i.at, i.now])), count = new Map(), old = new Map(played.map((r) => [r.key, r]));
    if (sig === playedSig) return;
    playedSig = sig;
    const next = items.map((item) => {
        const song = songKey(item.title, item.artist), n = (count.get(song) || 0) + 1, key = `${song}|${n}`;
        count.set(song, n);
        let r = old.get(key);
        old.delete(key);
        if (!r) {
            r = { key, title: plain(item.title.replace(/\s*[([].*$/, '')) || plain(item.title), s: null, li: el('li'), a: el('button'), who: el('span', 'who', item.artist), when: el('span', 'when'), art: null };
            const mine = r;
            r.a.type = 'button';
            r.a.append(el('span', 'sr', `Play ${item.title} by `), r.who, r.when);
            r.a.addEventListener('click', () => playRow(mine));
            r.li.append(r.a);
            r.found = findSong(item).then((t) => { if (t) { mine.art = t; inksOf(t); tellMini(); } return t; });
        }
        r.item = item;
        return r;
    });
    for (const r of old.values()) r.li.remove();
    played = next;
    pyRows.replaceChildren(...next.map((r) => r.li));
    tellTimes();
}
let playedRoom = null;
// a click on a row plays it. After that come the ones below it
async function playRow(r) {
    if (!r) return;
    if (started && r.art && r.art === player.current) { player.toggle(); return; }
    const t = r.art || await r.found;
    if (!t?.preview && !t?.file) { toast(`There’s no preview of ${r.item.title}`); return; }
    player.play(t, () => { const at = played.findIndex((x) => x.art === player.current); return at < 0 ? null : played.slice(at + 1).find((x) => x.art?.preview && x.art !== player.current)?.art; });
}
// the small player: what's on, or before anything was, the last song I heard
const mini = () => (started ? player.current : played.find((r) => r.art)?.art);
function tellMini() {
    const t = mini(), key = $('#mKey');
    dom['played.mini'].hidden = !t;
    if (!t) return;
    $('#mTitle').textContent = t.title;
    $('#mArtist').textContent = t.artist;
    $('#mLink').href = t.url || `https://music.apple.com/de/song/${t.id}`;
    key.setAttribute('aria-label', player.playing ? 'Pause' : `Play ${t.title}`);
    key.classList.toggle('is-on', player.playing);
}
function tellTimes() { const a = played[0]; if (!$('#pyFilter').value) labels[PLAYED] = !a ? '' : a.item.now ? 'playing now' : ago(a.item.at); for (const r of played) r.when.textContent = r.item.now ? 'Playing now' : ago(r.item.at); const at = player.current && history.songs.find((s) => songKey(s.title, s.artist) === songKey(player.current.title, player.current.artist)); $('#sPlayed').textContent = at ? `Played ${ago(at.at)}` : ''; }
function planPlayed(b, dt) {
    const max = phone ? 6 : 8, list = played.slice(0, max), n = list.length, inside = mouse.in && mouse.x > b.x && L?.at(PLAYED)?.o > 0.9;
    const share = list.map((r, i) => { const on = inside && r.s && mouse.y >= r.s.t[1] && mouse.y < r.s.t[1] + r.s.t[3] + cut; r.pull = mix(r.pull || 0, on ? 1 : 0, Math.min(1, dt * 12)); return (1 + 0.95 * Math.exp(-i / 1.3)) * (1 + 0.45 * r.pull) * (1 + 0.2 * loud[i % ALL]); });
    const sum = share.reduce((a, c) => a + c, 0), room = Math.min(b.h - cut * (n - 1), n * 190);
    let y = b.y;
    played.forEach((r, i) => { const off = i >= max; if (r.li.hidden !== off) r.li.hidden = off; });
    const was = playedRoom;
    playedRoom = { ...b };
    list.forEach((r, i) => { const h = Math.max(0, room * share[i] / sum), to = box(b.x, y, b.w, h); if (!was) r.s = new Spring(to); else if (!r.s) { r.s = new Spring(box(b.x, y + h, b.w, 0)); r.s.wait = i * 0.02; } else carry(r.s.p, was, b); r.s.aim(to); r.s.step(dt); y += h + cut; });
}
function searchPlayed() {
    const raw = $('#pyFilter').value, ws = raw.split(/\s+/).map(fold).filter(Boolean), also = $('#pyAlso'), meta = $('#pyMeta'), all = history.songs.length;
    also.replaceChildren();
    none[1] = false;
    if (!ws.length) {
        const list = live?.now ? [{ title: live.title, artist: live.artist, now: true }] : [];
        for (const p of history.recent.length ? history.recent : history.songs) { if (list.length >= 8) break; const prev = list[list.length - 1]; if (prev && songKey(prev.title, prev.artist) === songKey(p.title, p.artist)) continue; list.push(p); }
        setPlayed(list);
        meta.textContent = all ? `${all} songs, straight from my Mac` : 'Nothing from my Mac right now.';
        return;
    }
    const hit = (text) => { const f = fold(text); return ws.every((w) => f.includes(w)); }, found = history.songs.filter((x) => hit(`${x.title} ${x.artist} ${x.album}`)), groups = new Map();
    for (const x of found) for (const [kind, name] of [...x.artist.split(/\s*(?:,|&|\s+x\s+|\s+(?:feat|ft)\.?\s)\s*/i).filter(Boolean).map((n) => ['Artist', n]), ['Album', x.album.replace(/ - (Single|EP)$/, '')]]) {
        if (!name || !hit(name)) continue;
        const k = kind + fold(name), g = groups.get(k);
        if (g) g.count++; else groups.set(k, { kind, name, at: x.at, count: 1 });
    }
    also.replaceChildren(...[...groups.values()].sort((a, c) => c.count - a.count).slice(0, 2).map((g) => {
        const li = el('li'), btn = el('button', '', `${g.kind} `);
        btn.type = 'button';
        btn.append(el('span', 'go', g.name), ` ${g.count} ${g.count === 1 ? 'song' : 'songs'}`);
        btn.addEventListener('click', () => { $('#pyFilter').value = g.name; searchPlayed(); });
        li.append(btn);
        return li;
    }));
    meta.textContent = found.length ? `${found.length} of ${all} songs` : 'Nothing I played lately has that name.';
    none[1] = !found.length;
    setPlayed(found.slice(0, 8));
}

// ---- the columns: what stands where at the left of each page ----------------------------------------------

function column(p) {
    const s = p.side, w = s.w, low = phone ? sideHeight(p.k) : p.low, c = {}, line = phone ? 48 : 2.9 * ty, down = (y, h, x = 0, wide = w) => box(s.x + x, s.y + y, wide, Math.max(0, h));
    if (p.k === HOME) {
        const h = phone ? 40 : clamp(low * 0.24, 44, 5.4 * ty);
        c.text = box(s.x, s.y, w - (phone ? 0 : ty), null);
        c.clock = phone ? down(low - h, h, 0, w - 86) : down(low - h, h);
        c.place = phone ? down(low - h, h, w - 78, 78) : down(low - h - 1.75 * ty, 1.5 * ty);
    } else if (p.k === DISCORD) {
        const head = phone ? 72 : clamp(low * 0.17, 60, 6.4 * ty), acts = line + 2, y = head + cut, mid = low - head - acts - 2 * cut;
        c.head = down(0, head);
        c.acts = down(low - acts, acts);
        if (phone) { const a = person.doing ? w * 0.36 : w; c.status = down(y, mid, 0, a); c.doing = down(y, mid, a + cut, w - a - cut); } else { const a = person.doing ? clamp(mid * 0.32, 50, 190) : mid; c.status = down(y, a); c.doing = down(y + a + cut, mid - a - cut); }
        c.head.side = head;
    } else if (p.k === LOOK) {
        const say = phone ? 0 : 19 * ty, n = LOOKS.length, share = LOOKS.map((s, i) => ([...s].length + 2.6) * (1 + 0.16 * pickPull[i])), all = share.reduce((a, b) => a + b, 0);
        let x = 0;
        for (let i = 0; i < n; i++) { const wide = ((w - say) * share[i]) / all; c[`p${i}`] = box(s.x + x, s.y, wide, s.h); x += wide; }
        c.hint = phone ? null : box(s.x + x + ty, s.y, say - 2 * ty, s.h);
    } else if (HANDLE[p.k]) {
        // the name, a code for the phone (or what happened on GitHub), and the two things to do
        const acts = line + 2, room = low - acts - cut;
        c.acts = down(low - acts, acts);
        if (phone) c.name = down(0, room);
        else {
            const side = Math.min(w * 0.68, room * 0.46), more = side > 96 && (p.k !== GITHUB || !!days);
            c.name = down(0, more ? room - side - cut * 1.6 : room);
            if (more) { const y = room - side - cut * 0.2, wide = p.k === GITHUB ? w : side; c[p.k === GITHUB ? 'days' : 'qr'] = down(y, side, 0, wide); if (p.k !== GITHUB) c.text = down(y, side, side + cut, w - side - cut); else { c.days.h -= 1.9 * ty; c.text = down(y + side - 1.5 * ty, 1.5 * ty); } }
        }
    } else if (p.k === PLAYED) {
        // searching, the film, and under it the small player
        const more = phone ? 0 : line + ($('#pyAlso').childElementCount ? 4.4 * ty : cut), h = phone ? 72 : clamp(low * 0.17, 74, 6 * ty), foot = phone ? 0 : 2 * ty, y = low - foot - h, film = y - more - cut;
        c.find = down(0, line);
        c.also = phone ? null : down(line + 10, 4 * ty);
        c.film = phone ? (band() > 0 ? down(line + cut, band()) : null) : film > 60 ? down(more, film) : null;
        c.mini = phone ? down(low - 30 - h, h) : down(y, h);
        c.meta = phone ? down(low - 23, 20) : down(low - 1.6 * ty, 1.6 * ty);
    } else {
        c.find = down(0, line);
        const keyH = phone ? 58 : clamp(low * 0.12, 48, 4.6 * ty), kw = w - 2 * cut, grow = [1 + tilePull[0] * 0.3, 2 + tilePull[1] * 0.4, 1 + tilePull[2] * 0.3], all = grow[0] + grow[1] + grow[2];
        const vol = phone ? 0 : 32, keysY = low - keyH - (phone ? 0 : vol + cut);
        c.keys = [0, grow[0], grow[0] + grow[1]].map((v, i) => down(keysY, keyH, (kw * v) / all + cut * i, (kw * grow[i]) / all));
        if (phone) { const y = line + cut; c.cover = down(y, 84, 0, 84); c.text = down(y, 84, 84 + 12, w - 96); c.film = band() > 0 ? down(y + 84 + cut, band()) : null; c.time = c.vol = c.meta = null; } else {
            const y = line + 1.9 * ty, side = 5.3 * ty, top = keysY - side - cut, h = top - y - cut;
            c.meta = down(line + 0.35 * ty, 1.4 * ty);
            c.film = h > 70 ? down(y, h) : null;
            c.cover = down(top, side, 0, side); c.text = down(top, side, side + 12, w - side - 12); c.vol = down(low - vol, vol);
            c.time = null;
        }
        c.line = line;
    }
    return c;
}

// the two codes, for a phone in front of the screen: a row is a number, a bit is a square
const CODES = {
    [TELEGRAM]: '1fcfc7f 1053541 175b15d 1759b5d 174155d 104d441 1fd557f 12500 1056fce 160521e 4fea8b 1913729 12f6d41 1b31b22 16fcfbb 1325ded 144d5f4 18110 1fc5d51 1046711 174a3f7 1745ac3 1748d0d 10459f1 1fd7b49',
    [EMAIL]: '1fd6a7f 105a941 174935d 175765d 174f75d 104c841 1fd557f 18200 16e194b 934dac 149898 131e2ee 1a4d4cd 12767f 96a8a6 1406743 dd5fd 1c51d 1fdcd5b 105ef18 1744df0 175c2f7 17587fe 104fcf4 1fde097',
};
for (const k of [TELEGRAM, EMAIL]) CODES[k] = CODES[k].split(' ').map((r) => parseInt(r, 16));
function drawCode(k, b, c) {
    // whole pixels, or there'd be hairlines between the squares
    const m = Math.floor((b.w * dpr) / 28) / dpr, x0 = px(b.x + m), y0 = px(b.y + m);
    ctx.fillStyle = c[1];
    ctx.beginPath();
    CODES[k].forEach((row, y) => { for (let x = 0; x < 25; x++) if ((row >> (24 - x)) & 1) ctx.rect(x0 + x * m, y0 + y * m, m, m); });
    ctx.fill();
}

// GitHub: a square for each day of the last weeks, the darker the more happened. Asked for once, when
// somebody gets near that page, and kept for a while
const REPO = 'https://api.github.com/repos/philnotx-web/cmdsite';
let days = null, asked = false;
async function askGitHub() {
    asked = true;
    try {
        const kept = JSON.parse(sessionStorage.getItem('stole:github') || 'null');
        if (kept && Date.now() - kept.at < 9e5) days = kept;
        else {
            const get = async (url) => { const r = await fetch(url); if (r.status === 202) return null; if (!r.ok) throw new Error(r.status); return r.json(); };
            // the numbers are worked out on demand: the first one to ask has to wait a little
            let weeks = null;
            for (let i = 0; i < 4 && !weeks; i++) { if (i) await new Promise((yes) => setTimeout(yes, 2500 * i)); weeks = await get(`${REPO}/stats/commit_activity`); }
            if (!Array.isArray(weeks)) return;
            days = { at: Date.now(), last: Date.parse((await get(REPO)).pushed_at), list: weeks.flatMap((w) => w.days), start: weeks[0].week * 1000 };
            sessionStorage.setItem('stole:github', JSON.stringify(days));
        }
        tellGitHub();
        touched = performance.now();
    } catch { /* no answer: then the page is only the name and the film */ }
}
function tellGitHub() { if (days) $('#ghMeta').textContent = `Last push ${ago(days.last)}`; }
function drawDays(b, c) {
    if (!days || b.h < 40) return;
    const gap = 3, side = Math.floor((b.h - 6 * gap) / 7), n = Math.floor((b.w + gap) / (side + gap)), today = Math.floor((Date.now() - days.start) / 864e5), first = Math.floor(days.list.length / 7) - n;
    for (let x = 0; x < n; x++) for (let y = 0; y < 7; y++) {
        const i = (first + x) * 7 + y, v = days.list[i];
        if (v === undefined || i > today) continue;
        const s = v ? side * clamp(0.5 + v * 0.13, 0.5, 1) : Math.max(3, side * 0.16), bx = b.x + x * (side + gap) + (side - s) / 2, by = b.y + y * (side + gap) + (side - s) / 2;
        ctx.fillStyle = c[1]; ctx.fillRect(px(bx), px(by), px(s), px(s));
    }
}

// ---- draw ------------------------------------------------------------------------------------------------------

const px = (v) => Math.round(v * dpr) / dpr;
let small = '';
function fitText(text, w) {
    if (ctx.measureText(text).width <= w) return text;
    let n = text.length;
    while (n > 1 && ctx.measureText(`${text.slice(0, n)}…`).width > w) n--;
    return `${text.slice(0, n).trimEnd()}…`;
}
function drawWord(word, c, { fill = c[1], dot = null, to = -1, art = null, part = -1, film = null, but = -1 } = {}) {
    for (const set of [word.gone, word.letters]) {
        if (!set.length || (part === 0 && set !== word.gone) || (part === 1 && set !== word.letters)) continue;
        // the new word is pasted over the old one, with a clean edge around it
        if (set === word.letters && word.gone.length) { ctx.fillStyle = c[0]; for (const { p: [x, y, w, h] } of set) if (w > 0 && h > 0) ctx.fillRect(x - cut, y - cut, w + 2 * cut, h + 2 * cut); }
        const ink = new Path2D(), cutout = new Path2D(), special = new Path2D();
        for (const l of set) { const [x, y, w, h] = l.p; glyph(dot && l.c === dot ? special : ink, cutout, l.c, x, y, w, h, cut); }
        ctx.fillStyle = fill; ctx.fill(ink);
        if (dot) { ctx.fillStyle = c[2]; ctx.fill(special); }
        if (to > 0 && set === word.letters) {
            // what's been played: the cover shows through
            const done = new Path2D();
            set.forEach((l, i) => { const f = clamp(to - i); if (f > 0) done.rect(l.p[0] - 1, l.p[1] - 1, (l.p[2] + 2) * f, l.p[3] + 2); });
            ctx.save();
            ctx.clip(done); ctx.clip(ink);
            // flat, it's plain colour: the dots would be bigger than the letters
            ctx.fillStyle = c[2]; ctx.fillRect(0, 0, W, H);
            if (art?.show > 0 && print) { const s = Math.max(art.w, art.h); ctx.globalAlpha = art.show; ctx.drawImage(print, art.x + (art.w - s) / 2, art.y + (art.h - s) / 2, s, s); }
            ctx.restore();
        }
        if (film && set === word.letters) {
            // the letters are the window
            const through = new Path2D();
            set.forEach((l, i) => { if (i !== but) glyph(through, special, l.c, ...l.p, cut); });
            ctx.save(); ctx.clip(through); film(); ctx.restore();
        }
        ctx.fillStyle = c[0]; ctx.fill(cutout);
    }
}
function crop(d, x, y, w, h) {   // the middle of a cover, to fill any box
    const f = clamp(w / h, 0.02, 1), g = clamp(h / w, 0.02, 1);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(d, d.width * (1 - f) / 2, d.height * (1 - g) / 2, d.width * f, d.height * g, x, y, w, h);
}
function keySign(cx, cy, r, plays, colour) {   // two bars, or a triangle
    ctx.fillStyle = colour; ctx.beginPath();
    if (plays) { ctx.rect(cx - r * 0.84, cy - r, r * 0.6, r * 2); ctx.rect(cx + r * 0.24, cy - r, r * 0.6, r * 2); } else { ctx.moveTo(cx - r * 0.72, cy - r); ctx.lineTo(cx + r * 1.02, cy); ctx.lineTo(cx - r * 0.72, cy + r); ctx.closePath(); }
    ctx.fill();
}
function drawTile(s, kind, c) {
    const [x, y, w, h] = s.p;
    if (w < 3 || h < 3) return;
    ctx.fillStyle = c[1]; ctx.fillRect(x, y, w, h);
    if (Math.min(w, h) < 14) return;
    ctx.fillStyle = c[0];
    const cx = x + w / 2, cy = y + h / 2, r = Math.min(w * 0.5, h) * (kind === 'play' ? 0.31 : 0.24), long = clamp(w / h / 1.4, 1, 1.8);
    ctx.beginPath();
    const tri = (tx, dir) => { ctx.moveTo(tx - dir * r * 0.86 * long, cy - r); ctx.lineTo(tx + dir * r * 0.86 * long, cy); ctx.lineTo(tx - dir * r * 0.86 * long, cy + r); ctx.closePath(); };
    if (kind === 'play') { if (player.playing) { const bw = r * 0.62 * long; ctx.rect(cx - bw * 1.35, cy - r, bw, r * 2); ctx.rect(cx + bw * 0.35, cy - r, bw, r * 2); } else tri(cx + r * 0.1, 1); } else { const d = kind === 'next' ? 1 : -1, bar = Math.max(3, r * 0.34); tri(cx - d * bar * 0.7, d); ctx.rect(cx + d * (r * 0.86 * long) - (d > 0 ? bar * 0.7 : bar * 0.3), cy - r, bar, r * 2); }
    ctx.fill();
}
// a title fills its row, unless it's so short that nobody could read it any more
const broad = (title, w, h) => Math.min(w, [...title].reduce((a, c) => a + wide(c), 0) * h * 4.2);
function row(title, x, y, w, h, colour, back, swell, done = 0, pop = colour) {
    if (h < 4) return;
    const ink = new Path2D(), cutout = new Path2D();
    for (const l of setWord(title, x, y, w, h, { max: cut, swell })) glyph(ink, cutout, l.c, l.x, l.y, l.w, l.h, cut);
    ctx.fillStyle = colour; ctx.fill(ink);
    if (done > 0) { ctx.save(); ctx.beginPath(); ctx.rect(x - 1, y - 1, w * done + 1, h + 2); ctx.clip(); ctx.fillStyle = pop; ctx.fill(ink); ctx.restore(); }
    ctx.fillStyle = back; ctx.fill(cutout);
}
function drawRows(b, c, t) {
    if (b.h < 1) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
    const col = phone ? 104 : ty * 10.5, now = started ? player.current : null, even = b.h / songs.reduce((a, s) => a + s.on, 0) > 12;
    ctx.textBaseline = 'middle';
    for (const [i, s] of songs.entries()) {
        if (s.h < 0.001) continue;
        const y = px(b.y + s.y), y1 = px(b.y + s.y + s.h), h = y1 - y, k = inksOf(s.t), isHot = i === hot && s.h > 20, back = isHot ? c[1] : k[0], front = isHot ? c[0] : k[1];
        if (h <= 0) continue;
        ctx.fillStyle = back; ctx.fillRect(b.x, y, b.w, h);
        if (s.t === now) { ctx.fillStyle = isHot ? c[2] : c[1]; ctx.fillRect(b.x + b.w - 10, y - (h < 4 ? 1 : 0), 10, Math.max(4, h)); }
        if (h < 13) continue;
        const pad = clamp(h * 0.13, 1.5, 10);
        let x = b.x + pad;
        if (h >= 22) { const im = picture(s.t, 300); if (im.ok) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(im.img, b.x, y, h, h); } x = b.x + h + pad; }
        const tw = b.x + b.w - col - 14 - x, sw = s.t === now && player.playing ? (j, n) => 1 + 1.6 * bins[Math.floor((j / n) * bins.length * 0.8)] : isHot && !still.matches ? (j) => 1 + 0.16 * Math.sin(t * 3 - j * 0.8) : null;
        if (even && h < 24) { ctx.fillStyle = front; ctx.font = `700 13px ${small}`; ctx.fillText(fitText(s.t.title, tw), x, y + h / 2 + 1); } else row(s.title, x, y + pad, broad(s.title, tw, Math.max(h, 44)), h - 2 * pad, front, back, sw);
        const tx = b.x + b.w - col + 2, room = col - 20;
        ctx.fillStyle = front;
        if (h >= 17) { const f = h < 24 ? 13 : phone ? 14 : ty * 0.95, two = h >= f * 2.8; ctx.font = `600 ${f}px ${small}`; ctx.fillText(fitText(s.t.artist, room), tx, y + h / 2 + (two ? -f * 0.62 : 1)); if (two) ctx.fillText(mmss((s.t.ms || 0) / 1000), tx, y + h / 2 + f * 0.7); }
    }
    ctx.restore();
}
function drawPlayed(b, c) {
    if (b.h < 1) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
    const col = phone ? 112 : ty * 10.5;
    for (const r of played) {
        if (!r.s) continue;
        const [x, y, w, h] = r.s.p, now = r.item.now, back = now ? c[2] : c[1], front = now ? c[1] : c[0];
        if (h < 2) continue;
        ctx.fillStyle = back; ctx.fillRect(x, y, w, h);
        const im = r.art && picture(r.art, 300), side = Math.min(h, w * 0.3), m = clamp(h * 0.13, 2, 12), on = started && r.art && r.art === player.current, plays = on && player.playing;
        // under the pointer, and while it's on, the cover is the button
        if (on || (r.pull > 0.5 && r.art?.preview)) { ctx.fillStyle = on ? c[2] : front; ctx.fillRect(x, y, side, h); keySign(x + side / 2, y + h / 2, Math.min(side, h) * 0.27, plays, c[1]); } else if (im?.ok) crop(im.img, x, y, side, h); else { ctx.fillStyle = front; ctx.fillRect(x + m, y + m, side - 2 * m, h - 2 * m); }
        row(r.title, x + side + m, y + m, broad(r.title, w - side - 2 * m - col, h - 2 * m), h - 2 * m, front, back, plays ? (j, n) => 1 + 1.4 * bins[Math.floor((j / n) * bins.length * 0.8)] : now && !still.matches ? (j) => 1 + 0.3 * Math.sin(performance.now() / 300 - j) : null, on ? player.time / player.length : 0, now ? c[0] : c[2]);
    }
    ctx.restore();
}
// something to say on a dark block
function slab(b, word, c, hot = 0) {
    if (b.h < 1 || b.w < 1) return;
    ctx.fillStyle = c[1]; ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
    drawWord(word, [c[1], hot > 0.5 ? c[2] : c[0], c[2]]);
    ctx.restore();
}
function drawPart(p, c, t) {
    const { k, r, side: s, col } = p;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, p.y0, W, p.y1 - p.y0); ctx.clip();
    ctx.fillStyle = c[0]; ctx.fillRect(0, p.y0, W, p.y1 - p.y0);
    if (k === LIST && started) { const n = big[LIST].letters.length; drawWord(big[LIST], c, { to: player.time > 0 && !$('#plFilter').value ? (player.time / player.length) * n : -1, art: { ...p.word, show: 1 } }); } else if (k && k !== LOOK) drawWord(big[k], c);
    if (k === LOOK) { drawLook(p, c); ctx.restore(); return; }
    if (r > 0.01) {
        // below the word, and never over it while its letters are still on their way
        ctx.beginPath(); ctx.rect(0, Math.min(s.y, p.block.y) - cut / 2, W, H); ctx.clip();
        if (k === HOME) drawWord(extra.clock, c);
        if (k === DISCORD) {
            drawWord(extra.status, c);
            const a = person.doing, b = col.doing;
            if (a) {
                ctx.fillStyle = c[1]; ctx.fillRect(b.x, b.y, b.w, b.h);
                const im = a.art && a.art();
                if (im?.ok) crop(im.img, b.x, b.y, col.artW, col.artH);
                drawWord(extra.doing, [c[1], c[0], c[2]]);
                if (a.end && !phone) { const f = clamp((Date.now() - a.start) / (a.end - a.start)), h = 6, m = 12, y = b.y + b.h - m - h; ctx.fillStyle = c[0]; ctx.globalAlpha = 0.3; ctx.fillRect(b.x + m, y, b.w - 2 * m, h); ctx.globalAlpha = 1; ctx.fillRect(b.x + m, y, (b.w - 2 * m) * f, h); }
            }
            if (!eye) slab(p.block, extra.none, c);
        }
        if (col.qr) drawCode(k, col.qr, c);
        if (col.days) drawDays(col.days, c);
        if (HANDLE[k]) { drawWord(extra[ids[k]], c, { fill: reach[k] > 0.5 ? c[2] : c[1] }); drawFilm(k, p.block, full(p.block, rest(k).block), c); }
        if (col.film) { const f = col.film, b = { ...f, h: Math.min(f.h, s.y + s.h - f.y) }; drawFilm(k, b, f, c); }
        if (k === PLAYED) { if (none[1]) slab(p.block, extra.none, c); else drawPlayed(p.block, c); }
        if (k === LIST) {
            if (none[0]) slab(p.block, extra.none, c); else drawRows(p.block, c, t);
            const now = player.current, im = now?.art && (picture(now, 600).ok ? picture(now, 600) : picture(now, 300)), b = col.cover;
            if (b.h > 1) { ctx.fillStyle = c[1]; ctx.fillRect(b.x, b.y, b.w, b.h); if (im?.ok) crop(im.img, b.x, b.y, b.w, b.h); }
            drawTile(tiles.prev, 'prev', c); drawTile(tiles.play, 'play', c); drawTile(tiles.next, 'next', c);
        }
        if (p.eye) drawEye(p.eye);
    }
    ctx.restore();
}
// ---- the pictures ----------------------------------------------------------------------------------------------
// they have a canvas of their own, which lies over the sheet: it only has to be put in the right place

const lookAt = $('#look'), hold = { down: 0, on: false, x: 0.5, y: 0.5, near: 0 };
let look, lookSlow = 0, lookPace = 1 / 60, lookLast = 0, lookTurn = 0, lookSaid = '', lookWait = 0;
function runLook(p, dt) {
    // the real time since the last frame, however long it took: on a slow machine that's what counts
    const clock_ = performance.now(), real = Math.min(0.4, (clock_ - lookLast) / 1000);
    lookLast = clock_;
    const x = p.at(LOOK);
    // it gets ready when somebody is one page away
    if (look === undefined && Math.abs(p.page - LOOK) < 2 && performance.now() > 1500) { look = makeLook(lookAt); if (look) look.show(0); }
    const on = x && look && !look.lost() && x.block.h > 1;
    if (!on) { if (lookSaid) { lookSaid = ''; lookAt.style.visibility = 'hidden'; } if (look && !x && look.pinned) look.pinned = false; return; }
    const r = rest(LOOK).block, b = full(x.block, r), inside = over(x.block) && !still.matches;
    hold.near += ((inside ? 1 : 0) - hold.near) * Math.min(1, dt * 6);
    if (inside || hold.on) { hold.x = clamp((mouse.x - b.x) / b.w); hold.y = clamp(1 - (mouse.y - b.y) / b.h); }
    if (hold.down && performance.now() - hold.down > 170) hold.on = true;
    // without motion one picture is enough, until something changes. On a slow machine it gets coarser, then slower
    const now = still.matches ? [W, H, dpr, look.now, look.wanted, hold.on, hold.on && hold.x, hold.on && hold.y].join() : '';
    lookWait += real;
    if (!still.matches || now !== look.shown || look.turn < 1 || look.lens > 0.01 || !look.drawn) if (!(lookTurn++ % (look.each || 1))) { look.draw({ w: r.w, h: r.h, dpr, dt: Math.min(0.4, lookWait), mouse: [hold.x, hold.y], near: hold.near, press: hold.on, beat: player.playing ? loud[0] : 0, level: player.playing ? calm[1] : 0, still: still.matches }); lookWait = 0; look.shown = now; }
    if (!still.matches && x.o > 0.99 && look.drawn && look.at > 0.8 && !look.fixed) {
        const k = 1 - Math.exp(-Math.min(real, 0.25) * 1.3);
        lookSlow = mix(lookSlow, real > 0.024 ? 1 : 0, k); lookPace = mix(lookPace, real, k);
        if (lookSlow > 0.7) {
            lookSlow = 0;
            // no faster than before, but steady: then the screen itself runs at 30 (a phone that saves power), and coarser is no use
            if (look.before && lookPace < 0.037 && lookPace > look.before[0] * 0.92) { look.quality = look.before[1]; look.fixed = true; } else {
                look.before = [lookPace, look.quality];
                if (look.quality > 0.4) look.quality *= 0.75; else look.each = Math.min(3, (look.each || 1) + 1);
            }
        }
    }
    const said = [W, r.h, b.y.toFixed(1), x.block.y.toFixed(1), x.block.h.toFixed(1), look.drawn].join();
    if (said === lookSaid) return;
    lookSaid = said;
    const s = lookAt.style;
    s.width = `${r.w}px`; s.height = `${r.h}px`; s.transform = `translateY(${b.y.toFixed(1)}px)`; s.visibility = look.drawn ? 'visible' : 'hidden';
    const top = x.block.y - b.y; s.clipPath = `inset(${top.toFixed(1)}px 0 ${Math.max(0, r.h - top - x.block.h).toFixed(1)}px 0)`;
}
const posters = {};
function drawLook(p, c) {
    const { col, block: b, r } = p, now = look ? (look.wanted >= 0 ? look.wanted : look.now) : lookPick;
    // until the first one is there, and where there's no WebGL: a picture of the picture
    if (!look?.drawn || look.lost()) { const img = posters[now] ||= Object.assign(new Image(), { src: lookFile(`${LOOKS[now].toLowerCase()}.jpg`), onload: () => { touched = performance.now(); } }); if (img.complete && img.naturalWidth) { const f = full(b, rest(LOOK).block); ctx.save(); ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip(); const z = Math.max(f.w / img.naturalWidth, f.h / img.naturalHeight), w = img.naturalWidth * z, h = img.naturalHeight * z; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, f.x + (f.w - w) / 2, f.y + (f.h - h) / 2, w, h); ctx.restore(); } }
    if (r < 0.01) return;
    if (drawLook.said !== now) { drawLook.said = now; LOOKS.forEach((_, i) => dom[`visuals.p${i}`].setAttribute('aria-pressed', String(i === now))); }
    LOOKS.forEach((_, i) => {
        const q = col[`p${i}`], on = i === now, word = extra.look[i];
        drawWord(word, c, { fill: !on && pickPull[i] > 0.5 ? INKS[LIST][0] : c[1] });
        if (!on) return;
        // how long it's been there: the light part grows over the name
        const f = !look || still.matches ? 1 : look.along, x = px(q.x), w = px(q.w * f);
        ctx.save(); ctx.beginPath(); ctx.rect(x, q.y, w, q.h); ctx.clip();
        ctx.fillStyle = c[1]; ctx.fillRect(q.x, q.y, q.w, q.h);
        drawWord(word, [c[1], c[0], c[2]]);
        ctx.restore();
        ctx.fillStyle = c[1]; ctx.fillRect(q.x, q.y, q.w, 3); ctx.fillRect(q.x, q.y + q.h - 3, q.w, 3); ctx.fillRect(q.x + q.w - 3, q.y, 3, q.h);
    });
}
// the window keeps its size while the page moves: more and more of it comes to light
const full = (b, r) => box(b.x, b.y - (r.h - b.h) / 2, b.w, r.h);
let step = 0.016;
// without WebGL: one picture of the film, in the page's two colours and with lines across
const stills = {};
function drawStill(k, clip, b, c) {
    const img = stills[k] ||= Object.assign(new Image(), { src: tapeAt(`${FILM[k]}.jpg`), onload: () => { touched = performance.now(); } });
    ctx.save();
    ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip();
    ctx.fillStyle = c[1]; ctx.fillRect(b.x, b.y, b.w, b.h);
    if (img.complete && img.naturalWidth) {
        const z = Math.max(b.w / img.naturalWidth, b.h / img.naturalHeight), w = img.naturalWidth * z, h = img.naturalHeight * z, all = (how, color) => { ctx.globalCompositeOperation = how; ctx.fillStyle = color; ctx.fillRect(b.x, b.y, b.w, b.h); };
        ctx.drawImage(img, b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
        if (k === EMAIL) all('difference', '#fff');
        all('saturation', '#888'); all('color-burn', '#999'); all('multiply', c[0]); all('lighten', c[1]);
        ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = c[1];
        for (let y = b.y; y < b.y + b.h; y += 4) ctx.fillRect(b.x, y, b.w, 1.5);
    }
    ctx.restore();
}
function drawFilm(k, clip, b, c, { char = 0, heat = null, edge = 1, alpha = 1 } = {}) {
    if (clip.w < 2 || clip.h < 2) return;
    const x = px(b.x), y = px(b.y), w = px(b.x + b.w) - x, h = px(b.y + b.h) - y, near = over(clip) && !still.matches;
    if (!tapes || tapes.lost()) { drawStill(k, clip, box(x, y, w, h), c); return; }
    glass[k] += ((near ? 1 : 0) - glass[k]) * 0.12;
    tapes.draw(FILM[k], { w, h, dpr, char: char || clamp(w / 150, phone ? 4.4 : 4.6, 6.4), time: performance.now() / 1000, dt: step, inks: c, heat, edge, lamp: [(mouse.x - x) / w, 1 - (mouse.y - y) / h, glass[k]], beat: player.playing ? loud[k === LIST ? 0 : 1] : 0, still: still.matches, each: eyeEach });
    ctx.save();
    ctx.beginPath(); ctx.rect(clip.x, clip.y, clip.w, clip.h); ctx.clip();
    ctx.globalAlpha = alpha;
    tapes.onto(ctx, x, y, w, h);
    ctx.restore();
}
function drawEye(e) {
    if (!eye || e.w < 2 || e.h < 2) return;
    const x = px(e.x), y = px(e.y), w = px(e.x + e.w) - x, h = px(e.y + e.h) - y, clip = e.clip || { x, y, w, h };
    ctx.save();
    ctx.beginPath(); ctx.roundRect(clip.x, clip.y, clip.w, clip.h, e.round * Math.min(w, h) / 2); ctx.clip();
    const s = mind.state, tall = Math.max(2.02, 3.02 / (w / h)), char = mix(phone ? 3.6 : 4.6, clamp(Math.min(h / 74, w / 92), phone ? 4.6 : 6, 9.5), e.fly);
    if (!(eyeTurn++ % eyeEach)) eye.draw({ w, h, dpr, char, ...s, view: [0, 0.03, tall] });
    eye.onto(ctx, x, y, w, h);
    ctx.restore();
}
const labels = ['', '', '@intodus', 'p@stole.cc', 'philnotx-web', '4 pictures', '', `${tracks.length} songs`];
function drawTabs(p, t) {
    const own = INKS[HOME];
    if (p.away >= 1) { ctx.fillStyle = own[0]; const b = p.cells[0]; ctx.fillRect(b.x, 0, b.w + 1, bar); }
    const lit = tapes ? 1 - smooth((p.e2 - 0.1) / 0.5) : 0;
    drawWord(tabs[0], own, lit > 0.01 ? { film: () => drawFilm(HOME, box(0, 0, W, H), p.logo, own, { alpha: lit, heat: FIRE, edge: 0.4, char: phone ? 4.4 : 5.2 }), but: 2 } : {});
    ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    for (let k = 1; k < ALL; k++) {
        const b = p.cells[k], c = inksFor(k), x = px(b.x), w = px(b.x + b.w) - x, y = px(b.y), h = px(b.y + b.h) - y;
        ctx.fillStyle = c[0]; ctx.fillRect(x, y, w, h);
        drawWord(tabs[k], c);
        const seen = 1 - smooth(p.e1 * 3.5);
        if (seen > 0.02) { ctx.globalAlpha = seen; ctx.fillStyle = c[1]; ctx.font = `600 ${phone ? 15 : ty}px ${small}`; ctx.fillText(labels[k], b.x + b.w - (phone ? 10 : ty * 0.9), b.y + b.h / 2 + 1); ctx.globalAlpha = 1; }
    }
    ctx.textAlign = 'left';
}
function drawSheet(p, t) {
    for (const x of p.parts) {
        if (x.k === LIST && wipe) {
            // the next poster is pasted over this one, starting at the title
            const e = 1 - (1 - clamp(wipe.t)) ** 3, f = wipe.from;
            drawPart(x, wipe.old, t);
            ctx.save();
            ctx.beginPath(); ctx.rect(0, mix(f.y, 0, e), W, mix(f.h, H, e)); ctx.clip();
            drawPart(x, songInks, t);
            ctx.restore();
        } else drawPart(x, inksFor(x.k), t);
    }
    drawTabs(p, t);
    if (p.flies) drawEye(p.eye);
}

// ---- the small print and the buttons, laid over the sheet -------------------------------------------------------

const laid = new WeakMap();
function put(e, b) {
    if (!b) { if (laid.get(e) !== '') { laid.set(e, ''); e.style.transform = 'translate(-9999px, 0)'; } return; }
    const s = `${b.x.toFixed(1)}|${b.y.toFixed(1)}|${b.w.toFixed(1)}|${b.h === null ? 'auto' : b.h.toFixed(1)}`;
    if (laid.get(e) === s) return;
    laid.set(e, s);
    e.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px)`;
    e.style.width = `${Math.max(0, b.w).toFixed(1)}px`;
    e.style.height = b.h === null ? '' : `${Math.max(0, b.h).toFixed(1)}px`;
}
const panels = $$('.panel'), links = $$('.tabs a'), ids = panels.map((p) => p.id);
const dom = Object.fromEntries($$('[data-at]').map((e) => [e.dataset.at, e]));
const keys = [$('#bPrev'), $('#bPlay'), $('#bNext')], seekIn = $('#seek');
function lay(p) {
    links.forEach((a, k) => put(a, p.cells[k]));
    panels.forEach((e, k) => {
        const x = p.at(k), v = !x ? 0 : k === HOME ? 1 - smooth(p.away * 6) : smooth((x.r - 0.72) / 0.24), str = v.toFixed(2);
        if (e.dataset.v !== str) { e.dataset.v = str; e.style.opacity = str; e.classList.toggle('is-open', v > 0.02); }
        if (v <= 0.02) return;
        // small print that's on its way with its page is cut off where the page ends
        const cutOff = x.r > 0.999 ? 'none' : `polygon(0 ${x.y0.toFixed(1)}px, ${W}px ${x.y0.toFixed(1)}px, ${W}px ${x.y1.toFixed(1)}px, 0 ${x.y1.toFixed(1)}px)`;
        if (e._cut !== cutOff) { e._cut = cutOff; e.style.clipPath = cutOff; }
        const c = x.col, id = ids[k];
        for (const name in c) { const d = dom[`${id}.${name}`]; if (d) put(d, c[name]); }
        if (dom[`${id}.block`]) put(dom[`${id}.block`], x.block);
        if (dom[`${id}.word`]) put(dom[`${id}.word`], x.word);
        if (dom[`${id}.foot`]) put(dom[`${id}.foot`], x.foot);
        if (k === LIST) { put(seekIn, x.word); c.keys.forEach((b, i) => put(keys[i], b)); }
        if (k === PLAYED) {
            const wide = phone ? 112 : ty * 10.5;
            if (pyRows._col !== wide) { pyRows._col = wide; pyRows.style.setProperty('--col', `${wide}px`); }
            for (const r of played) if (r.s) { const [rx, ry, rw, rh] = r.s.p; put(r.li, box(rx - x.block.x, ry - x.block.y, rw, rh)); const tight = rh < ty * 2.6; if (r.tight !== tight) { r.tight = tight; r.who.hidden = tight; } r.li.classList.toggle('is-now', !!r.item.now); }
        }
    });
}

// ---- every frame ---------------------------------------------------------------------------------------------------

let along = 0, last = 0, clockText = '00:00:00', slow = 0, lastY = -1, touched = 0, shownTime = '';
const lastAsked = { [PLAYED]: '', [LIST]: '' }, FIELD = { [PLAYED]: $('#pyFilter'), [LIST]: $('#plFilter') };
const clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', second: '2-digit' });
// what stands on a page's word: its name, or what's being searched for
function headline(k) {
    const q = FIELD[k] ? plain(FIELD[k].value) : '', turn = !q !== !lastAsked[k];
    lastAsked[k] = q;
    if (q) return { words: q.split(' '), sep: ' ', text: q, roll: turn };
    if (k === LIST) return { words: TITLE, sep: ' ', text: TITLE.join(' '), roll: turn };
    return { words: NAMES[k].split(' '), sep: ' ', text: NAMES[k], roll: true };
}
function aimPart(p, t, awayNow) {
    const { k, col, block: b, r } = p, live = [];
    const set = (word, list, text, roll, room, ride) => { if (text) { word.aim(list, text, roll, room, ride); live.push(word); } };
    reach[k] += (((HANDLE[k] ? over(col.name) : over(p.word)) ? 1 : 0) - reach[k]) * 0.16;
    if (k === LOOK) {
        LOOKS.forEach((name, i) => {
            const b = col[`p${i}`], m = b.h * 0.2; pickPull[i] += ((over(b) ? 1 : 0) - pickPull[i]) * 0.16;
            const swell = swellFor(t, i, pickPull[i], 0.3);
            set(extra.look[i], setWord(name, b.x + m * 1.2, b.y + m, b.w - 2.4 * m, b.h - 2 * m, { max: cut, swell: (at, n) => swell(at, b.x + (b.w * (at + 0.5)) / n, b.y + b.h / 2) }), name, false, b);
        });
        return live;
    }
    if (k) {
        const h = headline(k), beat = k === LIST && player.playing ? (i, x, y) => 1.5 * bins[(i * 5 + 3) % bins.length] - 0.3 : () => 0, swell = swellFor(t, k, over(p.word, cut) ? 1 : 0);
        set(big[k], fit(h.words, h.sep, p.word, phone ? 0.5 : 0.42, (i, x, y) => swell(i, x, y) + beat(i), big[k], rest(k).word), h.text, h.roll, p.word, 0.88);
    }
    if (k === HOME) {
        const c = col.clock, up = 1 - smooth(awayNow * 5);
        if (up > 0.02) set(extra.clock, setWord(clockText, c.x, c.y + c.h * (1 - up), c.w, c.h * up, { max: cut, swell: (i) => (i > 5 && !still.matches ? 1 + 0.7 * Math.exp(-(t - tick) * 5) : 1) }), clockText.replace(/\d/g, '0'), false, c);
    } else if (k === DISCORD) {
        const said = copied.discord > last ? 'COPIED' : (STATUS[person.status] || '').toUpperCase(), a = person.doing;
        if (said) set(extra.status, fit(SAID[said] || said.split(' '), SAID[said] ? '' : ' ', col.status, phone ? 0.5 : 0.8, swellFor(t, 2, over(col.status) ? 1 : 0), extra.status), said, true, col.status);
        if (a) {
            const d = col.doing, m = phone ? 8 : 12, im = a.art && a.art(), art = im?.ok ? Math.min(d.h, d.w * (phone ? 0.32 : 0.42)) : 0, text = phone ? 24 : 2.8 * ty, foot = phone ? 3 : a.end ? 26 : 10;
            const nameH = d.h - text - foot - 1.6 * m;
            col.artW = art; col.artH = phone ? d.h : Math.min(art, nameH + m * 1.4);
            col.words = box(d.x + (phone ? art : 0) + m, d.y + d.h - text - foot, d.w - (phone ? art : 0) - 2 * m, text);
            set(extra.doing, fit(a.words, ' ', box(d.x + art + m, d.y + m, d.w - art - 2 * m, nameH), 0.6, null, extra.doing), a.words.join(' '), true, d);
        }
        if (!eye) set(extra.none, fit(['@PH1LV'], '', pad(b, cut * 1.5), 0.5, swellFor(t, 1, 0)), '@PH1LV', true, b);
    } else if (HANDLE[k]) {
        const id = ids[k], words = copied[id] > last ? ['CO', 'PIED'] : HANDLE[k], word = extra[id];
        set(word, fit(words, '', col.name, phone ? 0.5 : 0.62, swellFor(t, k + 1, over(col.name) ? 1 : 0), word), words.join(''), true, col.name);
    } else {
        const i = k === PLAYED ? 1 : 0;
        if (none[i]) set(extra.none, fit(['NO', 'SUCH', 'SONG'], ' ', pad(b, cut * 1.6), 0.6, swellFor(t, k, over(b) ? 1 : 0), extra.none), 'NO SUCH SONG', true, b);
    }
    return live;
}
function frame(ms) {
    requestAnimationFrame(frame);
    // when nobody does anything the sheet only breathes: half the frames are enough for that
    const busy = L?.at(LOOK) || player.playing || wipe || ms - mouse.at < 2500 || scrollY !== lastY || ms < 4000 || ms - touched < 2500;
    lastY = scrollY;
    if (!busy && (slow ^= 1)) return;
    const dt = clamp((ms - last) / 1000, 0.001, 0.05), t = ms / 1000;
    if (L && busy && ms > 3000) { eyeSlow = mix(eyeSlow, ms - last > 24 ? 1 : 0, 0.05); if (eyeSlow > 0.7 && eyeEach < 3) { eyeEach++; eyeSlow = 0; } }
    last = ms; step = dt;
    if (L?.at(LIST)) L.at(LIST).col.keys.forEach((b, i) => { tilePull[i] += ((over(b) ? 1 : 0) - tilePull[i]) * Math.min(1, dt * 10); });
    const now = clockFmt.format(new Date());
    if (now !== clockText) { clockText = now; tick = t; $('#clock').textContent = now; tellDoing(); }
    const p = plan(t, dt), live = [];
    for (const x of p.parts) x.col = column(x);
    L = p;
    if (tapes) { const films = (list) => list.map((k) => FILM[k]).filter(Boolean), open = p.parts.map((x) => x.k); tapes.run(films(open), ms > 1200 ? films([p.page - 1, p.page, p.page + 1]) : [], still.matches); }
    if (!asked && p.page >= TELEGRAM) askGitHub();
    if (p.at(DISCORD) && !p.flies) p.at(DISCORD).eye = p.eye;
    for (const x of p.parts) live.push(...aimPart(x, t, p.away));
    // the words of the pages that are closed start over when they open again
    for (const w of [...big, ...Object.values(extra).flat()]) if (live.includes(w)) w.step(dt); else if (w.text !== null) w.clear();
    // the logo and the tabs are always there. On a phone's bar the closed ones are a single letter
    const two = phone && p.e2 < 0.2, o = 1.5 - 0.5 * p.e2;
    const logo = (i, x, y) => swellFor(t, 0, over(p.cells[0]) ? (1 - p.e2) * pull[0] : 0)(i, x, y) * (i === 2 ? o : 1), one = phone ? 1 - smooth((p.e2 - 0.15) * 2.2) : 1;
    tabs[0].aim(one < 0.98 ? setWord('STOLE.CC', p.logo.x, p.logo.y, p.logo.w, p.logo.h, { max: cut, gap: cutFor(p.logo.h, cut) * one, swell: (i) => (i ? one : 1) }) : fit(two ? ['STOLE', '.CC'] : ['STOLE.CC'], '', p.logo, 0.42, logo), 'STOLE.CC', false, p.logo, 0.94);
    for (let k = 1; k < ALL; k++) {
        const c = p.cells[k], m = mix(clamp(c.h * 0.16, 4, 14), bar * 0.24, p.e2), label = mix(phone ? 104 : ty * 7.5, 0, p.e1), side = phone ? Math.min(m, c.w * 0.2) : m, inner = box(c.x + side, c.y + m, c.w - 2 * side - label, c.h - 2 * m), open = !phone ? 1 : Math.max(1 - p.e1, smooth((c.w / W) * 3.2 - 0.6)), s = swellFor(t, k, pull[k], player.playing ? 0.6 : 0);
        tabs[k].aim(setWord(NAMES[k], inner.x, inner.y, inner.w, inner.h, { max: cut, gap: open < 0.02 ? 0 : cutFor(Math.min(inner.h, inner.w / NAMES[k].length), cut) * open, swell: (i, n) => (i ? open : 1) * s(i, inner.x + ((i + 0.5) / n) * inner.w, c.y) }), NAMES[k], false, inner);
    }
    for (const w of tabs) w.step(dt);
    if (p.eye) {
        // it looks at the pointer while that moves, else around
        const e = p.eye, cx = e.x + e.w / 2, cy = e.y + e.h / 2, far = Math.max(e.w, W * 0.3) * 0.62, near = mouse.in && ms - mouse.at < 2600;
        mind.step(dt, { look: near ? [(mouse.x - cx) / far, -(mouse.y - cy) / (far * 0.8)] : null, mood: person.status || 'online', beat: loud[0], still: still.matches });
    }
    // the cat in the playlist's name sleeps until there's music
    cat.eyes += ((player.playing && t % 4.3 > 0.16 ? 1 : 0) - cat.eyes) * Math.min(1, dt * 14);
    cat.tail = still.matches ? 0 : 0.5 + 0.5 * Math.sin(t * (player.playing ? 3.1 : 1.1)) + 0.6 * loud[0];
    const list = p.at(LIST), old = p.at(PLAYED);
    if (list) { const now = scrolled(); if (now.k === LIST) along = now.along; else if (!detour) along = 0; planRows(dt, list.block, along); [tiles.prev, tiles.play, tiles.next].forEach((s, i) => { const b = list.col.keys[i]; s.p = [b.x, b.y, b.w, b.h]; }); }
    if (list || old) songTime();
    if (old) planPlayed(old.block, dt); else playedRoom = null;
    runLook(p, dt);
    lay(p);
    paintPage(p.page);
    if (wipe && (wipe.t += dt / 0.62) >= 1) wipe = null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSheet(p, t);
}

// ---- wiring ----------------------------------------------------------------------------------------------------------

function songTime() {
    const s = `${mmss(player.time)} / ${mmss(player.length)}`;
    if (s !== shownTime) { shownTime = s; $('#tNow').textContent = s; $('#mTime').textContent = started ? s : '0:30'; }
    const v = Math.round((player.time / player.length) * 1000);
    if (document.activeElement !== seekIn) seekIn.value = v;
    const bar = $('#mBar'), p = started ? v : 0;
    if (document.activeElement !== bar && +bar.value !== p) bar.value = p;
    if (bar._p !== bar.value) { bar._p = bar.value; bar.style.setProperty('--p', `${bar.value / 10}%`); }
}
const player = makePlayer($('#audio'), tracks, {
    album: PLAYLIST.name, onFail: toast,
    onState() {
        $('#bPlay').setAttribute('aria-label', player.playing ? 'Pause' : 'Play');
        // from the first song on, the page has the colours of its cover
        if (player.playing && !started) { started = true; setInks(inksOf(player.current), L?.at(LIST)?.word); makePrint(player.current, inksOf(player.current)); }
        if (started) document.title = player.playing ? `${player.current.title}, stole.cc` : 'stole.cc';
        tellMini();
    },
    onTrack(t) {
        $('#sTitle').textContent = t.title;
        $('#sArtist').textContent = t.artist;
        $('#sLink').href = t.url || `https://music.apple.com/de/song/${t.id}`;
        const n = tracks.indexOf(t);
        if (n >= 0) hotKey = n;
        if (started) { setInks(inksOf(t), L?.at(LIST)?.word); makePrint(t, inksOf(t)); }
        picture(t, 300); picture(t, 600);
        tellTimes(); tellMini();
    },
});

keys[0].addEventListener('click', () => player.prev());
keys[1].addEventListener('click', () => player.toggle());
keys[2].addEventListener('click', () => player.next());
const vol = $('#vol'), paintVol = () => vol.style.setProperty('--p', `${vol.value}%`);
vol.value = player.volume; paintVol();
vol.addEventListener('input', () => { player.volume = +vol.value; paintVol(); });
seekIn.addEventListener('input', () => player.seek(seekIn.value / 1000));
$('#mBar').addEventListener('input', (e) => { if (started) player.seek(e.target.value / 1000); });
$('#mKey').addEventListener('click', () => { if (started) player.toggle(); else playRow(played.find((r) => r.art)); });

const isOpen = (k) => { const s = scrolled(); return s.k === k && !s.raw; };
const listAlong = () => { const vis = songs.filter((s) => s.want), i = vis.findIndex((s) => s.t === player.current); return started && i >= 0 ? (i + 0.5) / vis.length : 0; };
const open = (k) => {
    lensMode = 'scroll';
    const s = scrolled(), at = k === LIST ? listAlong() : k ? 0.3 : 0;
    // between two pages, or without motion: just scroll
    if (s.raw || detour || s.k === k || still.matches) go(k, at);
    else { detour = { from: s.k, to: k, at: performance.now() }; goal = k; scrollTo({ top: starts[k] + holds[k] * at + (k ? 1 : 0), behavior: 'instant' }); }
    window.history.replaceState(null, '', k ? `#${ids[k]}` : location.pathname); };
links.forEach((a, k) => { a.draggable = false; a.addEventListener('click', (e) => { e.preventDefault(); if (isOpen(k)) { if (k === HOME) mind.poke(); return; } open(k); }); });
// the name is as long as the song: a click on a letter goes to that moment
dom['playlist.word'].addEventListener('click', (e) => {
    if (!started || $('#plFilter').value) return;
    const all = big[LIST].letters, i = all.findIndex((l) => e.clientX >= l.p[0] - cut / 2 && e.clientX <= l.p[0] + l.p[2] + cut / 2 && e.clientY >= l.p[1] - cut / 2 && e.clientY <= l.p[1] + l.p[3] + cut / 2);
    if (i < 0) return;
    if (!player.playing) player.toggle();
    player.seek((i + clamp((e.clientX - all[i].p[0]) / all[i].p[2])) / all.length);
});
dom['discord.block'].addEventListener('click', () => mind.poke());
// the pictures: a click startles what's in them, holding on puts a magnifying glass there
{
    const b = dom['visuals.block'], up = (e) => { if (hold.down && !hold.on && e.type === 'pointerup') look?.poke(((e.clientX / W) * 2 - 1) * (W / rest(LOOK).block.h), 1 - ((e.clientY - bar) / rest(LOOK).block.h) * 2); hold.down = 0; hold.on = false; if (e.pointerType === 'touch') mouse.in = false; };
    b.addEventListener('pointerdown', (e) => { if (e.button) return; mouse.x = e.clientX; mouse.y = e.clientY; hold.down = performance.now(); });
    b.addEventListener('pointermove', (e) => { if (hold.down) { mouse.x = e.clientX; mouse.y = e.clientY; } });
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, up);
    b.addEventListener('touchmove', (e) => { if (hold.on) e.preventDefault(); }, { passive: false });
    b.addEventListener('contextmenu', (e) => { if (hold.on) e.preventDefault(); });
    LOOKS.forEach((_, i) => dom[`visuals.p${i}`].addEventListener('click', () => { lookPick = i; look?.show(i, true); touched = performance.now(); }));
}
// a click on a window: the tape jumps
for (const k of [TELEGRAM, EMAIL, GITHUB, PLAYED, LIST]) (dom[`${ids[k]}.film`] || dom[`${ids[k]}.block`]).addEventListener('click', () => tapes?.poke(FILM[k]));
$$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const text = b.dataset.copy;
    try { await navigator.clipboard.writeText(text); copied[b.dataset.of] = performance.now() + 1500; touched = performance.now(); toast(`${text.replace('https://', '')} copied`); } catch { toast(text); }
}));

addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    if (Math.abs(e.clientX - mouse.x) + Math.abs(e.clientY - mouse.y) > 2) lensMode = 'mouse';
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.in = true; mouse.at = performance.now();
}, { passive: true });
root.addEventListener('pointerleave', () => { mouse.in = false; });
addEventListener('wheel', () => { lensMode = 'scroll'; }, { passive: true });
addEventListener('touchmove', () => { lensMode = 'scroll'; mouse.in = false; }, { passive: true });
addEventListener('pointerdown', () => { touched = performance.now(); }, { passive: true });

// the playlist: a click plays, the arrow keys go through it, typing presses the others flat
const rows = dom['playlist.block'], meta = $('#plMeta');
songs.forEach((s, i) => { const o = el('div', '', `${s.t.title} by ${s.t.artist}`); o.id = `s${i}`; o.setAttribute('role', 'option'); o.setAttribute('aria-selected', 'false'); s.o = o; rows.append(o); });
const choose = (i) => { if (i < 0) return; player.play(songs[i].t); songs.forEach((s, n) => s.o.setAttribute('aria-selected', String(n === i))); };
rows.addEventListener('click', (e) => {
    const y = e.clientY - L.at(LIST).block.y, i = songs.findIndex((s) => s.h > 0 && y >= s.y && y < s.y + s.h);
    if (i < 0) return;
    if (songs[i].h >= 20) choose(i);
    else { const vis = songs.filter((s) => s.want); lensMode = 'scroll'; go(LIST, (vis.indexOf(songs[i]) + 0.5) / vis.length); }
});
// from the list or from the search field
function steer(e) {
    const vis = songs.map((s, i) => (s.want ? i : -1)).filter((i) => i >= 0), at = Math.max(0, vis.indexOf(lensMode === 'keys' ? hotKey : hot));
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + 8, PageUp: at - 8, ...(e.currentTarget === rows ? { Home: 0, End: vis.length - 1 } : null) }[e.key];
    if (to !== undefined) { e.preventDefault(); lensMode = 'keys'; hotKey = vis[clamp(to, 0, vis.length - 1)] ?? 0; e.currentTarget.setAttribute('aria-activedescendant', `s${hotKey}`); touched = performance.now(); } else if (e.key === 'Enter' && hot >= 0) { e.preventDefault(); choose(hot); }
}
for (const x of [rows, $('#plFilter')]) x.addEventListener('keydown', steer);
const long = (s) => `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
function filterSongs() {
    const ws = $('#plFilter').value.split(/\s+/).map(fold).filter(Boolean);
    let n = 0;
    for (const s of songs) { s.want = ws.every((w) => s.hay.includes(w)) ? 1 : 0; s.o.hidden = !s.want; n += s.want; }
    none[0] = !n;
    meta.textContent = ws.length ? (n ? `${n} of ${tracks.length} songs` : 'No songs match') : `${tracks.length} songs, ${long(tracks.reduce((a, t) => a + (t.ms || 0), 0) / 1000)}`;
    touched = performance.now();
}
$('#plFilter').addEventListener('input', (e) => {
    filterSongs();
    // the first hit is the big one; without a word it's the scroll's turn again
    e.currentTarget.removeAttribute('aria-activedescendant');
    if (e.currentTarget.value.trim()) { lensMode = 'keys'; hotKey = Math.max(0, songs.findIndex((s) => s.want)); } else lensMode = 'scroll';
});
filterSongs();
if (PLAYLIST.url) $('#plOpen').href = PLAYLIST.url;
$('#pyFilter').addEventListener('input', () => { touched = performance.now(); searchPlayed(); });
$$('.find input').forEach((f) => f.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (f.value) { f.value = ''; f.dispatchEvent(new Event('input')); } else f.blur(); } }));

addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (/INPUT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range')) return;
    const onKey = e.target.closest?.('button, a, [role="listbox"]'), ranged = e.target.type === 'range', s = scrolled();
    if ((e.key === ' ' && !onKey) || e.key === 'k') { e.preventDefault(); player.toggle(); } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !ranged) { const to = clamp((goal >= 0 ? goal : Math.round(s.q)) + (e.key === 'ArrowRight' ? 1 : -1), 0, LAST); open(to); } else if (e.key === 'n') player.next(); else if (e.key === 'p') player.prev(); else if (e.key === 'l') player.seek((player.time + 5) / player.length); else if (e.key === 'j') player.seek((player.time - 5) / player.length); else if (/^[1-8]$/.test(e.key)) open(e.key - 1); else if (e.key === '/') { e.preventDefault(); const k = isOpen(PLAYED) ? PLAYED : LIST, was = isOpen(k); if (!was) open(k); setTimeout(() => FIELD[k].focus({ preventScroll: true }), was ? 0 : 900); }
});

// ---- Discord, and what's on at my Mac ------------------------------------------------------------------------------------

const SAID = { ONLINE: ['ON', 'LINE'], OFFLINE: ['OFF', 'LINE'], IDLE: ['ID', 'LE'] };
const STATUS = { online: 'online', idle: 'idle', dnd: 'do not disturb', offline: 'offline' }, VERB = { 0: 'Playing', 1: 'Streaming', 2: 'Listening to', 3: 'Watching', 5: 'Competing in' }, CDN = 'https://cdn.discordapp.com';
const photo = (src) => { const key = `!${src}`; let p = pictures.get(key); if (!p) { const img = new Image(); p = { img, ok: false }; img.onload = () => { p.ok = true; }; img.src = src; pictures.set(key, p); } return p; };
const span = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600); return h ? `${h}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : mmss(s); };
let onDiscord = null, onMac = null;
// what's going on: something on Discord, else a song on my Mac, else nothing (and then the status gets all the room)
function setDoing() {
    const a = onDiscord || onMac, was = person.doing;
    if (a?.key !== was?.key) { person.doing = a; if (a) a.words = plain(a.name).split(' ').slice(0, 5); } else if (a) Object.assign(was, { detail: a.detail, start: a.start, end: a.end });
    const now = person.doing;
    dom['discord.words'].hidden = !now;
    if (now) { $('#dVerb').textContent = now.verb; $('#dDetail').textContent = now.detail || ''; tellDoing(); }
}
function tellDoing() { const a = person.doing; if (a) $('#dTime').textContent = a.end ? `${span(Math.min(Date.now(), a.end) - a.start)} / ${span(a.end - a.start)}` : a.start ? `for ${span(Date.now() - a.start)}` : ''; }
function artOf(a) {
    const id = a.assets?.large_image || a.assets?.small_image;
    if (!id) return null;
    const src = id.startsWith('mp:') ? `https://media.discordapp.net/${id.slice(3)}` : id.startsWith('spotify:') ? `https://i.scdn.co/image/${id.slice(8)}` : a.application_id ? `${CDN}/app-assets/${a.application_id}/${id}.png?size=256` : '';
    return src ? () => photo(src) : null;
}
watch('832332232982528000', {
    onPerson(d) {
        const u = d.discord_user || {}, st = STATUS[d.discord_status] ? d.discord_status : 'offline', g = u.primary_guild, tag = $('#dTag');
        person.status = st;
        labels[DISCORD] = STATUS[st];
        dom['discord.head'].hidden = false;
        $('#dName').textContent = u.global_name || u.username || 'stole';
        const src = u.avatar ? `${CDN}/avatars/${u.id}/${u.avatar}.${u.avatar.startsWith('a_') ? 'gif' : 'png'}?size=256` : `${CDN}/embed/avatars/0.png`;
        if ($('#dAvatar').getAttribute('src') !== src) $('#dAvatar').src = src;
        tag.hidden = !(g?.identity_enabled && g.tag);
        if (!tag.hidden) { tag.lastElementChild.textContent = g.tag; tag.title = `Server tag ${g.tag}`; if (g.badge) tag.firstElementChild.src = `${CDN}/clan-badges/${g.identity_guild_id}/${g.badge}.png?size=32`; }
        // Discord doesn't tell anyone else whether an account has Nitro, so it's said here
        if (!$('#dNitro').getAttribute('src')) $('#dNitro').src = `${CDN}/badge-icons/2ba85e8026a8614b640c2837bcdfe21b.png`;
        const where = d.active_on_discord_desktop ? 'desktop' : d.active_on_discord_mobile ? 'phone' : d.active_on_discord_web ? 'browser' : '';
        $('#dSub').textContent = `@${u.username}${st !== 'offline' && where ? `, on ${where}` : ''}`;
        $('#dSay').textContent = `Status: ${STATUS[st]}`;
        const acts = d.activities || [], own = acts.find((a) => a.type === 4 && a.state), a = acts.find((x) => x.type !== 4 && x.name !== 'Spotify');
        $('#dOwn').textContent = own ? own.state : '';
        if (d.spotify) { const s = d.spotify; onDiscord = { key: `s${s.track_id}`, verb: 'Listening to', name: s.song.replace(/\s*[([].*$/, ''), detail: s.artist.replaceAll(';', ','), start: s.timestamps?.start, end: s.timestamps?.end, art: s.album_art_url ? () => photo(s.album_art_url) : null }; } else onDiscord = a ? { key: `${a.application_id || ''}${a.name}`, verb: VERB[a.type] || 'Playing', name: a.name, detail: a.details || a.state || '', start: a.timestamps?.start || a.created_at, end: a.timestamps?.end, art: artOf(a) } : null;
        setDoing();
        touched = performance.now();
    },
    onLive(item, raw) {
        live = item;
        const key = item?.now ? `m${songKey(item.title, item.artist)}` : '';
        if (!key) onMac = null;
        else if (onMac?.key !== key) {
            const mine = onMac = { key, verb: 'Listening to', name: item.title.replace(/\s*[([].*$/, ''), detail: item.artist, art: null };
            findSong(item).then((t) => { if (t) mine.art = () => picture(t, 300); });
        }
        if (onMac && raw?.at && raw.duration) { onMac.start = raw.at - (raw.position || 0) * 1000; onMac.end = onMac.start + raw.duration * 1000; }
        setDoing();
        searchPlayed();
    },
    onPlayed(h) { history = h; searchPlayed(); tellTimes(); },
});
setInterval(() => { tellTimes(); tellGitHub(); }, 30000);
searchPlayed();

// ---- start ------------------------------------------------------------------------------------------------------------------

small = getComputedStyle(document.body).fontFamily;
paintPanels();
new ResizeObserver(([e]) => { textH = e.contentRect.height; }).observe(dom['home.text']);
measure();
new ResizeObserver(measure).observe(root);
addEventListener('resize', measure);
player.load(tracks[Math.floor(Math.random() * tracks.length)], false);
const from = ids.indexOf(location.hash.slice(1));
if (from > 0) scrollTo(0, starts[from] + 1);
requestAnimationFrame(frame);
// for looking at it while it's being built
if (/^(localhost|127\.)/.test(location.hostname)) { window.__pick = (q) => player.load(tracks.find((t) => t.title.toLowerCase().startsWith(q.toLowerCase())), false); window.__go = (k, a) => { lensMode = 'scroll'; scrollTo(0, starts[k] + holds[k] * a); }; window.__page = { get look() { return look; }, player, songs, mind, person, setDoing, get L() { return L; }, tabs, big, extra, loud, bins, tapes, askGitHub, get starts() { return starts; }, get holds() { return holds; }, scrolled, started() { started = true; setInks(inksOf(player.current), L?.at(LIST)?.word); makePrint(player.current, inksOf(player.current)); } }; }
