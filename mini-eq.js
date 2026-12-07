// The little equalizer at the top left, in place of a logo: the name drawn in characters.
//
//   import { createMiniEq } from './mini-eq.js';
//   const eq = createMiniEq(canvas, { reduceMotion, audio });  // audio: { analyser, playing, palette }
//   eq.wake();          // after audio changed (playing, palette)
//   eq.theme();         // after the theme changed
//
// The name is set in Tektur, then drawn in characters, each cell as dense as the letters are
// there (# % * + :), sharp, in a monospace face. While music plays the cells re-form into columns
// that stretch from the middle up and down as far as their band is loud; with nothing playing they
// form the name again. Every cell that changes runs through random characters first and then
// locks, like something being decoded; at rest, a cell flickers now and then.
//
// Every column is on a spring of its own, a little underdamped, and they go one after the other,
// in a wave from the left. When the page opens the name builds up from the bottom. The colours are
// always the cover's, each taking as much of the way across as it has of the cover (a little darker
// on a light page, so the name reads).

import { reader } from './term/audio.js';

const NAME = 'stole.cc';
const FONT = 'Tektur';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
const RAMP = ' .:-=+*#%@';
const NOISE = '#%&@$*+=/\\<>[]{}01';

export function createMiniEq(canvas, { reduceMotion, audio = {}, text = NAME } = {}) {
    const ctx = canvas.getContext('2d');
    const a = reader({ low: [150, 150, 160], mid: [150, 150, 160], high: [150, 150, 160], w: [1 / 3, 1 / 3, 1 / 3] });
    const still = () => !!reduceMotion?.matches;
    let W = 0, H = 0, dpr = 1, ink = [128, 128, 128], raf = 0, last = 0, visible = true, seeded = false, ready = false;
    let born = 0;          // when the name started to build up
    let mode = 'name';

    // ---- the columns of characters, each on a spring ----
    let N = 0, m, vel, delay, stiff, bands, lvl;
    const springs = (n) => {
        N = n;
        m = new Float32Array(n); vel = new Float32Array(n); delay = new Float32Array(n); stiff = new Float32Array(n);
        lvl = new Float32Array(n);
        bands = new Float32Array(Math.max(8, n));
        for (let i = 0; i < n; i++) { const h = Math.sin(i * 12.9898) * 43758.5453; stiff[i] = 120 + 60 * (h - Math.floor(h)); }
    };

    // ---- the name as cells of characters ----
    let cols = 0, rows = 0, cw = 4, chh = 6, rest = [], cur = [], want = [], until = null;
    function layoutAscii() {
        rows = Math.max(8, Math.round(H / 4.6));
        chh = H / rows;
        cw = chh * 0.6;
        cols = Math.floor(W / cw);
        springs(cols);
        // the name, drawn big and fine at the screen's own proportions (a cell is taller than
        // wide), then read back as how much of each cell it covers
        const S = 8, c = document.createElement('canvas');
        const cellW = S, cellH = Math.round(S / 0.6);
        c.width = cols * cellW; c.height = rows * cellH;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.font = `700 100px ${FONT}`;
        const w100 = x.measureText(text).width;
        const px = Math.min(((c.width * 0.97) / w100) * 100, c.height * 1.02);
        x.font = `700 ${px}px ${FONT}`;
        x.textBaseline = 'middle';
        x.fillStyle = '#fff';
        x.fillText(text, (c.width - x.measureText(text).width) / 2, c.height / 2 + px * 0.04);
        const d = x.getImageData(0, 0, c.width, c.height).data;
        rest = [];
        for (let r = 0; r < rows; r++) {
            for (let k = 0; k < cols; k++) {
                let s = 0;
                for (let yy = 0; yy < cellH; yy++) for (let xx = 0; xx < cellW; xx++) s += d[((r * cellH + yy) * c.width + k * cellW + xx) * 4 + 3];
                const cover = s / (cellW * cellH * 255);
                rest.push(cover < 0.12 ? ' ' : cover > 0.82 ? '#' : cover > 0.6 ? '%' : cover > 0.4 ? '*' : cover > 0.25 ? '+' : ':');
            }
        }
        cur = new Array(cols * rows).fill(' ');
        want = new Array(cols * rows).fill(' ');
        until = new Float32Array(cols * rows).fill(0);
    }

    function size() {
        const r = canvas.getBoundingClientRect();
        dpr = Math.min(devicePixelRatio || 1, 2);
        W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        if (!ready) return;
        layoutAscii();
        born = performance.now() / 1000;
        mode = 'name';
        wake();
    }
    function theme() {
        const probe = document.createElement('span');
        probe.style.color = 'var(--ink)';
        document.body.appendChild(probe);
        ink = (getComputedStyle(probe).color.match(/\d+(\.\d+)?/g) || [128, 128, 128]).slice(0, 3).map(Number);
        probe.remove();
        wake();
    }

    // ---- where everything wants to be ----
    function aim(now) {
        const playing = !!(audio.playing && audio.analyser);
        const next = playing ? 'music' : 'name';
        if (next !== mode) {
            mode = next;
            // a wave from the left: each column a little after the one before
            for (let i = 0; i < N; i++) delay[i] = now + (i / N) * 0.45;
        }
        if (playing) {
            a.bands(bands, 30, 7);
            for (let i = 0; i < N; i++) lvl[i] = Math.min(1, 0.06 + bands[Math.floor((i / N) * bands.length)] * 1.15);
        }
    }
    const onLight = () => ink[0] + ink[1] + ink[2] < 384;  // dark ink: a light page
    const tone = (c) => (onLight() ? [c[0] * 0.72, c[1] * 0.72, c[2] * 0.72] : c);
    const rgba = (c, al) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${al.toFixed(3)})`;

    function drawAscii(now, elapsed) {
        let busy = false;  // a cell still scrambling
        ctx.font = `700 ${(chh * 1.02).toFixed(2)}px ${MONO}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        const mid = (rows - 1) / 2;
        for (let k = 0; k < cols; k++) {
            const col = tone(a.colour(k / Math.max(1, cols - 1)));
            const on = Math.max(0, Math.min(1, m[k]));
            const half = lvl[k] * (rows / 2);
            for (let r = 0; r < rows; r++) {
                const i = r * cols + k;
                // building up at the start, from the bottom row up
                const t0 = born + 0.1 + ((rows - 1 - r) / rows) * 0.5 + (k / cols) * 0.25;
                if (!still() && now < t0) continue;
                // what this cell should say: the name, or a piece of a column of the music
                let g = rest[i];
                if (on > 0.5) {
                    const dd = Math.abs(r - mid) + 0.5;
                    g = dd <= half ? (dd > half - 1 ? ':' : '|') : ' ';
                }
                if (g !== want[i]) {
                    want[i] = g;
                    until[i] = now + (still() ? 0 : 0.1 + Math.random() * 0.3);  // a short scramble, then it locks
                }
                // now and then, while it rests, a cell flickers
                // (as often per second however often it's drawn)
                if (mode === 'name' && !still() && want[i] !== ' ' && now > until[i] && Math.random() < 0.0008 * elapsed / 0.016) until[i] = now + 0.12;
                const scrambling = now < until[i];
                if (scrambling) busy = true;
                cur[i] = scrambling ? NOISE[(Math.random() * NOISE.length) | 0] : want[i];
                if (cur[i] === ' ') continue;
                ctx.fillStyle = scrambling ? rgba([col[0] * 0.6 + 100, col[1] * 0.6 + 100, col[2] * 0.6 + 100], 0.9) : rgba(col, 1);
                ctx.fillText(cur[i], (k + 0.5) * cw, (r + 0.5) * chh);
            }
        }
        return busy;
    }

    function frame(t) {
        raf = 0;
        const now = t / 1000, elapsed = Math.min(0.5, last ? now - last : 0.016), dt = Math.min(0.05, elapsed);
        last = now;
        a.update({ audio, dt, now, reduce: false });
        const pal = audio.palette;
        if (pal && !seeded) { seeded = true; for (const k of ['low', 'mid', 'high']) a.palette[k].splice(0, 3, ...pal[k]); if (pal.w) a.palette.w.splice(0, 3, ...pal.w); }
        aim(now);
        // the springs: 0 is the name, 1 the music
        let moving = !!audio.playing || now - born < 1.6;
        const target = mode === 'music' ? 1 : 0;
        for (let i = 0; i < N; i++) {
            if (now < delay[i]) { moving = true; continue; }
            if (still()) { m[i] = target; vel[i] = 0; continue; }
            vel[i] += (stiff[i] * (target - m[i]) - 12 * vel[i]) * dt;
            m[i] += vel[i] * dt;
            if (Math.abs(target - m[i]) > 0.002 || Math.abs(vel[i]) > 0.01) moving = true;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        const busy = drawAscii(now, elapsed);
        if (!visible || document.hidden) return;
        if (moving) raf = requestAnimationFrame(frame);
        // resting, the name still lives: the odd flicker. For that, thirty frames a second while a cell
        // scrambles and nine while none does are plenty (and half the work, or less, of every frame)
        else if (!still()) restTimer = setTimeout(() => { restTimer = 0; if (!raf) raf = requestAnimationFrame(frame); }, busy ? 30 : 110);
    }
    let restTimer = 0;
    function wake() { if (!raf && visible && ready) { clearTimeout(restTimer); restTimer = 0; last = 0; raf = requestAnimationFrame(frame); } }

    new ResizeObserver(size).observe(canvas);
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(canvas);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    theme();
    // nothing until the face is here: the name appears whole, in it, not in a stand-in
    (document.fonts ? document.fonts.load(`700 40px ${FONT}`).catch(() => {}) : Promise.resolve()).then(() => {
        ready = true;
        size();
    });
    return { wake, theme };
}
