// The little equalizer at the top left, in place of a logo: thin, tall bars in a row.
//
//   import { createMiniEq } from './mini-eq.js';
//   const eq = createMiniEq(canvas, { reduceMotion, audio });  // audio: { analyser, playing, palette }
//   eq.wake();    // after audio changed (playing, palette)
//   eq.theme();   // after the theme changed
//
// Each bar is a column of segments; segments lit one above the other join into one bar. While
// music plays, each bar stretches from the middle up and down as far as its band is loud. With
// nothing playing (before the first song, or paused) the segments spell stole.cc. Every segment
// is on a spring of its own, a little underdamped, so going from one to the other it overshoots
// and settles, as if it found its place by itself; going back to the name it settles in a wave
// from the left. When the page opens the bars grow up from the bottom into the name. The colours
// are always the cover's: a gradient across from its low colour to its high one.

import { reader } from './term/audio.js';

// the name in a pixel font, 6 rows tall (top to bottom); # is a lit dot
const FONT = {
    s: ['....', '.###', '#...', '.##.', '...#', '###.'],
    t: ['.#..', '####', '.#..', '.#..', '.#..', '..##'],
    o: ['....', '.##.', '#..#', '#..#', '#..#', '.##.'],
    l: ['##..', '.#..', '.#..', '.#..', '.#..', '.##.'],
    e: ['....', '.##.', '#..#', '####', '#...', '.###'],
    '.': ['..', '..', '..', '..', '..', '#.'],
    c: ['....', '.###', '#...', '#...', '#...', '.###'],
    4: ['#..#', '#..#', '#..#', '####', '...#', '...#'],
    0: ['.##.', '#..#', '#..#', '#..#', '#..#', '.##.'],
};
const NAME = 'stole.cc';
const ROWS = 10;  // the name takes the middle six; the music stretches out from the middle
const BASE = 2;   // the name's bottom row

// the name (or other text) as columns of dots: name[col][row], row 0 at the bottom
function nameDots(text) {
    const cols = [];
    [...text].forEach((ch, i) => {
        const g = FONT[ch];
        if (i) cols.push(new Array(ROWS).fill(0));  // a gap between letters
        for (let x = 0; x < g[0].length; x++) {
            const col = new Array(ROWS).fill(0);
            for (let y = 0; y < 6; y++) col[BASE + 5 - y] = g[y][x] === '#' ? 1 : 0;
            cols.push(col);
        }
    });
    return cols;
}

export function createMiniEq(canvas, { reduceMotion, audio = {}, text = NAME, barWidth = 0.5 } = {}) {
    const ctx = canvas.getContext('2d');
    const name = nameDots(text);
    const COLS = name.length;
    const n = COLS * ROWS;
    const v = new Float32Array(n), vel = new Float32Array(n), target = new Float32Array(n);
    const delay = new Float32Array(n);    // seconds before a dot starts for its new place
    const stiff = new Float32Array(n);    // each its own, a little: they don't move as one block
    for (let i = 0; i < n; i++) { const h = Math.sin(i * 12.9898) * 43758.5453; stiff[i] = 150 + 60 * (h - Math.floor(h)); }
    const a = reader({ low: [150, 150, 160], mid: [150, 150, 160], high: [150, 150, 160] });
    const bands = new Float32Array(COLS);
    let W = 0, H = 0, dpr = 1, off = 'rgba(128,128,128,.12)';
    let mode = 'name', raf = 0, last = 0, visible = true, seeded = false;

    function size() {
        const r = canvas.getBoundingClientRect();
        dpr = Math.min(devicePixelRatio || 1, 2);
        W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        draw();
    }
    function theme() {
        // the empty places: the page's ink, very faint
        const probe = document.createElement('span');
        probe.style.color = 'var(--ink)';
        document.body.appendChild(probe);
        const m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g) || [128, 128, 128];
        probe.remove();
        off = `rgba(${m[0]},${m[1]},${m[2]},.09)`;
        wake();
    }

    // where every dot wants to be: the name, or the music
    function aim(now) {
        const playing = !!(audio.playing && audio.analyser);
        const was = mode;
        mode = playing ? 'music' : 'name';
        if (mode === 'name') {
            for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) target[c * ROWS + r] = name[c][r];
            // back to the name: settling in a wave from the left
            if (was === 'music') for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) delay[c * ROWS + r] = now + c * 0.018 + r * 0.01;
        } else {
            a.bands(bands, 30, 7);
            // from the middle, up and down at once, as far as the band is loud
            const mid = (ROWS - 1) / 2;
            for (let c = 0; c < COLS; c++) {
                const half = Math.min(1, 0.08 + bands[c] * 1.15) * (ROWS / 2);
                for (let r = 0; r < ROWS; r++) target[c * ROWS + r] = Math.max(0, Math.min(1, half - (Math.abs(r - mid) - 0.5)));
            }
            if (was === 'name') for (let i = 0; i < n; i++) delay[i] = 0;
        }
    }

    function draw() {
        if (!W) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        const p = W / COLS, bw = Math.max(1.4, p * barWidth), rh = H / ROWS, gap = Math.min(1.4, rh * 0.28);
        const round = typeof ctx.roundRect === 'function';
        const bar = (x, y, w, h, rTop, rBottom) => {
            ctx.beginPath();
            if (round) ctx.roundRect(x, y, w, h, [rTop, rTop, rBottom, rBottom]); else ctx.rect(x, y, w, h);
            ctx.fill();
        };
        for (let c = 0; c < COLS; c++) {
            const x = c * p + (p - bw) / 2;
            // the bar's track, faint, the whole height
            ctx.fillStyle = off;
            bar(x, gap / 2, bw, H - gap, bw / 2, bw / 2);
            const col = a.colour(c / (COLS - 1));
            for (let r = 0; r < ROWS; r++) {
                const i = c * ROWS + r, k = v[i];
                if (k <= 0.02) continue;
                // joined to the one above or below if that's lit too; rounded where a bar ends
                const up = r < ROWS - 1 && v[i + 1] > 0.4, down = r > 0 && v[i - 1] > 0.4;
                const y = H - (r + 1) * rh + (up ? 0 : gap / 2), h = rh - (up ? 0 : gap / 2) - (down ? 0 : gap / 2);
                const w = bw * Math.min(1.3, 0.6 + 0.4 * k);  // an overshoot shows as a bar a touch too wide
                ctx.fillStyle = `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${Math.min(1, k).toFixed(3)})`;
                // joined pieces overlap a little, so no seam shows where they meet
                bar(x + (bw - w) / 2, y - (up ? 0.75 : 0), w, h + (up ? 0.75 : 0) + (down ? 0.75 : 0), up ? 0 : w / 2, down ? 0 : w / 2);
            }
        }
    }

    function frame(t) {
        raf = 0;
        const now = t / 1000;
        const dt = Math.min(0.05, last ? now - last : 0.016);
        last = now;
        a.update({ audio, dt, now, reduce: false });
        aim(now);
        let moving = audio.playing ? 1 : 0;
        for (let i = 0; i < n; i++) {
            if (now < delay[i]) { moving = 1; continue; }
            if (reduceMotion?.matches) { v[i] = target[i]; vel[i] = 0; continue; }
            // a spring, a little underdamped: it overshoots, then settles
            const acc = stiff[i] * (target[i] - v[i]) - 13 * vel[i];
            vel[i] += acc * dt;
            v[i] += vel[i] * dt;
            if (Math.abs(target[i] - v[i]) > 0.003 || Math.abs(vel[i]) > 0.01) moving = 1;
        }
        // the colours still easing to a new cover's (the first cover's are taken at once)
        const want = audio.palette;
        if (want && !seeded) { seeded = true; for (const k of ['low', 'mid', 'high']) a.palette[k].splice(0, 3, ...want[k]); if (want.w) a.palette.w.splice(0, 3, ...want.w); }
        if (want && ['low', 'mid', 'high'].some((k) => want[k].some((x, j) => Math.abs(x - a.palette[k][j]) > 1))) moving = 1;
        draw();
        if (moving && visible) raf = requestAnimationFrame(frame);
    }
    function wake() { if (!raf && visible) { last = 0; raf = requestAnimationFrame(frame); } }

    // opening: the columns grow up from the bottom into the name, row after row
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) delay[c * ROWS + r] = performance.now() / 1000 + 0.15 + r * 0.06 + c * 0.006;
    new ResizeObserver(size).observe(canvas);
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(canvas);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    theme();
    size();
    wake();
    return { wake, theme };
}
