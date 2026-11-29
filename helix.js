// A DNA double helix drawn in glowing ASCII on a canvas, for stole.cc.
//
//   import { createHelix } from './helix.js';
//   const helix = createHelix(container, { reduceMotion, background, onStatus });
//
// background is the colour behind it (a CSS hex colour), onStatus({ state, fps, cols, rows }) is
// told what it's doing: when that changes, and twice a second while it's running.
//
// Every frame the helix is a cloud of points: two backbones (ribbons wound round the axis, shaded
// with characters from a density ramp) and the base pairs between them, written as their letters,
// A T G C. The points are turned, projected onto a character grid with a depth buffer and drawn as
// text on black; the glow comes from that picture scaled down and back up, added on top.
//
// It runs in rounds: stars, sparks swirling in to build it from the bottom up, a while turning,
// then it blows away and fades, and it starts over. It can be spun by dragging. Off screen, or in
// a hidden tab, it stops drawing.

const TAU = Math.PI * 2;
const RAMP = '.,-~=+*#%@';
const STRANDS = [[40, 214, 255], [255, 70, 210]];  // cyan, magenta
const BASES = { A: [255, 138, 36], T: [84, 236, 118], G: [176, 108, 255], C: [255, 216, 60] };
const PAIR = { A: 'T', T: 'A', G: 'C', C: 'G' };

const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;
const easeInOut = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };

// a small seeded random, so the sequence and the scatter are the same every time
function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// one round, in seconds
const T = { stars: 0.5, build: 2.8, show: 7.6, blow: 2.4, dark: 0.7 };
const ROUND = T.stars + T.build + T.show + T.blow + T.dark;

// the shape
const LENGTH = 3.6;
const RADIUS = 0.7;
const TURNS = 2.2;
const RIBBON = 0.095;  // half the backbone's width, along the axis
const RUNGS = 24;

export function createHelix(host, opts = {}) {
    const reduce = opts.reduceMotion;
    const background = /^#[0-9a-f]{6}$/i.test(opts.background || '') ? opts.background : '#04050a';
    const canvas = document.createElement('canvas');
    canvas.className = 'helix-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'A DNA double helix in glowing ASCII letters, turning slowly.');
    host.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const glowA = document.createElement('canvas');
    const glowB = document.createElement('canvas');
    const gctxA = glowA.getContext('2d');
    const gctxB = glowB.getContext('2d');

    // ---- the points ----------------------------------------------------------------------------
    const R = rng(20261129);
    const points = [];
    const scatter = (p) => {
        // where it comes from and where it goes: somewhere on a wide shell round the helix
        const z = R() * 2 - 1, a = R() * TAU, r = 1.4 + R() * 2.2, s = Math.sqrt(1 - z * z);
        p.sx = Math.cos(a) * s * r; p.sy = z * r * 0.8; p.sz = Math.sin(a) * s * r;
        p.j = R();
        return p;
    };
    for (const strand of [0, 1]) {
        for (let i = 0; i <= 560; i++) {
            for (let k = 0; k < 9; k++) points.push(scatter({ kind: 0, strand, u: i / 560, v: (k / 8) * 2 - 1 }));
        }
    }
    for (let n = 0; n < RUNGS; n++) {
        const base = 'ATGC'[Math.floor(R() * 4)];
        const u = 0.02 + (n + 0.5) / RUNGS * 0.96;
        for (let s = 0; s <= 30; s++) {
            const f = 0.05 + (s / 30) * 0.9;  // from one backbone's inner edge to the other's
            for (const off of [-0.5, 0.5]) {
                points.push(scatter({ kind: 1, u, f, off, letter: f < 0.5 ? base : PAIR[base] }));
            }
        }
    }

    // the line a backbone follows; the helix's axis bends a little along its length
    const axisX = (u) => 0.16 * Math.sin(u * Math.PI * 1.6 + 0.4);
    const axisZ = (u) => 0.1 * Math.cos(u * Math.PI * 1.3);
    const angle = (u, strand, spin) => u * TURNS * TAU + spin + strand * Math.PI * 0.82;  // a major and a minor groove

    const stars = Array.from({ length: 110 }, () => ({ x: R(), y: R(), p: R() * TAU, s: 0.5 + R() * 1.5 }));

    // ---- size -----------------------------------------------------------------------------------
    let W = 0, H = 0, dpr = 1, cw = 6, ch = 10, cols = 0, rows = 0, zbuf, cellCh, cellCol, nStars = stars.length;
    function resize() {
        const r = host.getBoundingClientRect();
        dpr = Math.min(devicePixelRatio || 1, 2);
        W = Math.max(1, Math.round(r.width));
        H = Math.max(1, Math.round(r.height));
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        canvas.style.width = `${W}px`;
        canvas.style.height = `${H}px`;
        glowA.width = Math.max(1, Math.round(W / 4)); glowA.height = Math.max(1, Math.round(H / 4));
        glowB.width = Math.max(1, Math.round(W / 14)); glowB.height = Math.max(1, Math.round(H / 14));
        cw = W < 480 ? 5 : 6;
        ch = Math.round(cw * 1.66);
        cols = Math.floor(W / cw);
        rows = Math.floor(H / ch);
        zbuf = new Float32Array(cols * rows);
        cellCh = new Array(cols * rows);
        cellCol = new Uint8Array(cols * rows * 3);
        nStars = Math.round(Math.min(stars.length, Math.max(16, (W * H) / 7000)));  // as many as fit, not as many as a full screen has
        draw(performance.now());
    }

    // ---- where in the round we are ----------------------------------------------------------------
    let start = performance.now();
    function phase(now) {
        if (reduce?.matches) return { build: 2, blow: -1, stars: 1, fade: 1, state: 'still' };
        const tau = ((now - start) / 1000) % ROUND;
        const tb = tau - T.stars;
        const tw = tb - T.build - T.show;
        return {
            build: tb / T.build,  // below 0: not started; 0..1 building; above 1: built
            blow: tw / T.blow,    // 0..1 blowing away
            stars: tw > T.blow ? 1 - easeInOut((tw - T.blow) / T.dark) : easeInOut(tau / T.stars),
            fade: tw > T.blow ? 0 : 1,
            state: tb < 0 ? 'sequencing' : tb < T.build ? 'assembling' : tw < 0 ? 'spinning' : tw < T.blow ? 'dispersing' : 'idle',
        };
    }

    // ---- spinning it by hand ------------------------------------------------------------------------
    let spinBy = 0, spinVel = 0, dragging = null, lastT = performance.now();
    canvas.addEventListener('pointerdown', (e) => {
        dragging = { x: e.clientX, t: e.timeStamp };
        canvas.setPointerCapture(e.pointerId);
        canvas.classList.add('is-dragging');
        wake();
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - dragging.x, dt = Math.max(1, e.timeStamp - dragging.t);
        spinBy += dx * 0.012;
        spinVel = (dx * 0.012) / (dt / 1000);
        dragging = { x: e.clientX, t: e.timeStamp };
        wake();
    });
    const drop = () => { dragging = null; canvas.classList.remove('is-dragging'); };
    canvas.addEventListener('pointerup', drop);
    canvas.addEventListener('pointercancel', drop);

    // ---- one frame -------------------------------------------------------------------------------
    const LIGHT = (() => { const l = [-0.5, 0.45, -0.75]; const m = Math.hypot(...l); return l.map((v) => v / m); })();

    function draw(now) {
        if (!cols) return;
        const ph = phase(now);
        if (ph.state !== state) { state = ph.state; report(); }
        const time = now / 1000;
        const dt = Math.min(0.05, (now - lastT) / 1000);
        lastT = now;
        if (!dragging && spinVel) {
            spinBy += spinVel * dt;
            spinVel *= Math.exp(-dt * 2.2);
            if (Math.abs(spinVel) < 0.01) spinVel = 0;
        }
        const spin = (reduce?.matches ? 0 : time * 0.7) + spinBy;
        const yaw = reduce?.matches ? 0 : Math.sin(time * 0.23) * 0.3;
        const tilt = -0.28, lean = 0.16;
        const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), cl = Math.cos(lean), sl = Math.sin(lean);
        const dist = 7;
        const unit = Math.min(cols / 3, (rows * 1.66) / 4.5);  // columns per unit, near the middle
        const scale = unit * dist;
        const hx = cols / 2, hy = rows / 2;
        zbuf.fill(0);
        cellCh.fill(null);

        // turn a point (or a direction) into view space: lean in the picture, swing, tilt
        let vx = 0, vy = 0, vz = 0;
        const view = (x, y, z) => {
            const X = x * cl - y * sl, Y = x * sl + y * cl;
            const X2 = X * cy + z * sy, Z = -X * sy + z * cy;
            vx = X2; vy = Y * ct - Z * st; vz = Y * st + Z * ct;
        };

        for (let n = 0; n < points.length; n++) {
            const p = points[n];
            // building: each point swirls in from its own spot, the bottom first
            let fly = 0;
            if (ph.build < 1) {
                const k = (ph.build - p.u * 0.62 - p.j * 0.12) / 0.3;
                if (k <= 0) continue;
                fly = 1 - easeOut(k);
                if (fly > 0.3 && p.j > 0.22) continue;  // only some show far out: a trail of sparks
            }
            // blowing away: the top first, carried off to the right, thinning out
            let gone = 0;
            if (ph.blow > 0) {
                const k = (ph.blow - (1 - p.u) * 0.45 - p.j * 0.15) / 0.4;
                if (k >= 1) continue;
                if (k > 0) {
                    gone = easeOut(k);
                    if (gone > 0.1 && p.j < 0.7) continue;
                }
            }
            if (ph.fade <= 0) continue;

            const u = p.u;
            const ax = axisX(u), ay = (u - 0.5) * LENGTH, az = axisZ(u);
            let x, y, z, nx, ny, nz, col;
            if (p.kind === 0) {
                const a = angle(u, p.strand, spin);
                const c = Math.cos(a), s = Math.sin(a);
                x = ax + c * RADIUS; y = ay + p.v * RIBBON; z = az + s * RADIUS;
                nx = c; ny = 0; nz = s;  // a ribbon on the cylinder faces out from the axis
                col = STRANDS[p.strand];
            } else {
                const a0 = angle(u, 0, spin), a1 = angle(u, 1, spin);
                const x0 = Math.cos(a0) * RADIUS, z0 = Math.sin(a0) * RADIUS, x1 = Math.cos(a1) * RADIUS, z1 = Math.sin(a1) * RADIUS;
                x = ax + x0 + (x1 - x0) * p.f; y = ay + p.off * 0.045; z = az + z0 + (z1 - z0) * p.f;
                nx = 0; ny = 1; nz = 0;  // the base pairs lie flat
                col = BASES[p.letter];
            }
            if (fly > 0) {
                // swirl round the axis on the way in
                const w = fly * 2.4, c = Math.cos(w), s = Math.sin(w);
                const ox = x + p.sx * fly, oz = z + p.sz * fly;
                x = ox * c - oz * s; z = ox * s + oz * c;
                y += p.sy * fly - fly * 0.4;
            }
            if (gone > 0) {
                const g2 = gone * gone;
                x += g2 * 2.6 + p.sx * gone * 0.5 + Math.sin(p.j * 40 + gone * 6) * 0.15 * gone;
                y += gone * 0.7 + p.sy * gone * 0.45;
                z += p.sz * gone * 0.5;
            }

            view(x, y, z);
            const ooz = 1 / (vz + dist);
            const px = Math.floor(hx + vx * scale * ooz);
            const py = Math.floor(hy - (vy * scale * ooz) / 1.66);
            if (px < 0 || px >= cols || py < 0 || py >= rows) continue;
            const cell = py * cols + px;
            if (ooz <= zbuf[cell]) continue;
            const depth = clamp01((vz + 1.2) / 2.4);  // 0 near, 1 far

            // light: both faces of a ribbon are lit, so turn the normal towards the viewer
            view(nx, ny, nz);
            if (vz > 0) { vx = -vx; vy = -vy; vz = -vz; }
            const d = vx * LIGHT[0] + vy * LIGHT[1] + vz * LIGHT[2];
            const lum = Math.pow(d * 0.5 + 0.5, 1.3);
            let k = 1.05 - depth * 0.45;
            let glyph;
            if (fly > 0.04) {
                glyph = fly > 0.45 ? '.' : fly > 0.15 ? '+' : '*';
                k *= 1.25;
            } else if (gone > 0.04) {
                glyph = p.kind === 1 ? p.letter : gone > 0.5 ? '.' : '+';
                k *= 1.1 - gone * 0.75;
            } else if (p.kind === 1) {
                glyph = p.letter;
                k *= 0.8 + 0.3 * lum;
            } else {
                glyph = RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round((0.08 + 0.84 * lum) * (RAMP.length - 1))))];
                k *= 0.5 + 0.7 * lum;
            }
            // a little white where the light catches a backbone
            const spec = p.kind === 0 && fly <= 0.04 && gone <= 0.04 ? Math.pow(Math.max(0, d), 14) * 0.45 : 0;
            zbuf[cell] = ooz;
            cellCh[cell] = glyph;
            cellCol[cell * 3] = Math.min(255, col[0] * k + 255 * spec);
            cellCol[cell * 3 + 1] = Math.min(255, col[1] * k + 255 * spec);
            cellCol[cell * 3 + 2] = Math.min(255, col[2] * k + 255 * spec);
        }

        // ---- the text, on black ----
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        ctx.font = `600 ${Math.round(cw / 0.6)}px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`;
        ctx.textBaseline = 'top';
        if (ph.stars > 0.01) {
            for (let i = 0; i < nStars; i++) {
                const s = stars[i];
                const a = ph.stars * (0.18 + 0.32 * (0.5 + 0.5 * Math.sin(time * s.s * 1.7 + s.p)));
                ctx.fillStyle = `rgba(196,214,255,${a.toFixed(3)})`;
                ctx.fillText(s.s > 1.75 ? '+' : '.', ((s.x + time * 0.004 * s.s) % 1) * W, s.y * H);
            }
        }
        // the cells, grouped by colour so each colour is set once
        const groups = new Map();
        for (let i = 0; i < cellCh.length; i++) {
            if (!cellCh[i]) continue;
            const key = ((cellCol[i * 3] & 0xf8) << 16) | ((cellCol[i * 3 + 1] & 0xf8) << 8) | (cellCol[i * 3 + 2] & 0xf8);
            const list = groups.get(key);
            if (list) list.push(i); else groups.set(key, [i]);
        }
        for (const [key, list] of groups) {
            ctx.fillStyle = `rgb(${key >> 16},${(key >> 8) & 255},${key & 255})`;
            for (const i of list) ctx.fillText(cellCh[i], (i % cols) * cw, ((i / cols) | 0) * ch);
        }

        // ---- two glows over it, a tight one and a wide one, and the night's blue last ----
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        gctxA.imageSmoothingQuality = 'medium';  // mipmapped, so the glow doesn't shimmer
        gctxA.drawImage(canvas, 0, 0, glowA.width, glowA.height);
        gctxB.drawImage(glowA, 0, 0, glowB.width, glowB.height);
        ctx.globalCompositeOperation = 'lighter';
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'low';
        ctx.globalAlpha = 0.9;
        ctx.drawImage(glowA, 0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = 0.85;
        ctx.drawImage(glowB, 0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = 1;
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = 'source-over';
    }

    // ---- what it's doing, for whoever wants to show it --------------------------------------------
    let state = '', fps = 0, frames = 0, fpsFrom = 0;
    function report() { opts.onStatus?.({ state, fps: Math.round(fps), cols, rows }); }
    function count(now) {
        if (!fpsFrom || now - fpsFrom > 1500) { fpsFrom = now; frames = 0; return; }  // (re)starting: no count yet
        frames++;
        if (now - fpsFrom >= 500) { fps = (frames * 1000) / (now - fpsFrom); fpsFrom = now; frames = 0; report(); }
    }

    // ---- the loop: only while it's on screen and the tab is visible -----------------------------
    let raf = 0, onScreen = true;
    const still = () => reduce?.matches && !dragging && !spinVel;
    const loop = (now) => {
        raf = 0;
        draw(now);
        count(now);
        if (onScreen && !document.hidden && !still()) raf = requestAnimationFrame(loop);
    };
    function wake() { if (!raf) raf = requestAnimationFrame(loop); }
    new ResizeObserver(resize).observe(host);
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) wake(); }).observe(host);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastT = performance.now(); wake(); } });
    reduce?.addEventListener?.('change', wake);
    resize();
    wake();

    return {
        // start the round over: stars, then it builds again
        restart() { start = performance.now(); wake(); },
    };
}
