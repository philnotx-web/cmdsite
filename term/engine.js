// The terminal beside the playlist: a screen of glowing ASCII that runs one program at a time.
//
//   import { createTerm, PROGRAMS } from './term/engine.js';
//   const term = createTerm(host, { reduceMotion, background, onStatus, onClick });
//   term.run('helix');           // or any name in PROGRAMS: each is its own module in this folder
//   term.setAudio({ analyser, audio, playing, track, palette });  // for the visualizer
//
// A program draws each frame onto a grid of characters, with a depth buffer for 3D ones. This
// module owns the canvas: it sizes the grid, draws the characters on black, adds a glow (the
// picture scaled down and back up, added on top), runs the loop only while the screen is visible,
// turns horizontal drags into a spin the program can use, and tells onClick about plain clicks.
//
// A program module exports create(env, options) returning { frame(g) }, where frame draws into g
// and returns what it's doing (a word for the status line). See the g object below.
//
// Or it's a smooth one: { vector: true, draw(ctx, w, h, g) } draws lines and shapes with a canvas
// context instead of characters, on a canvas of its own above the other (sharp, at full
// resolution); the glow is made from it the same way. The visualizers are these, apart from the
// one in characters (viz).

export const PROGRAMS = [
    { name: 'helix', cmd: './helix --glow' },
    { name: 'lily', cmd: './lily --burn' },
    { name: 'dragon', cmd: './dragon --fire' },
    { name: 'ouroboros', cmd: './ouroboros --loop' },
    { name: 'rain', cmd: './make-it-rain' },
    { name: 'viz', cmd: './viz --ascii', viz: true },
    { name: 'terrain', cmd: './viz --terrain', viz: true },
    { name: 'ring', cmd: './viz --ring', viz: true },
    { name: 'waves', cmd: './viz --waves', viz: true },
    { name: 'orb', cmd: './viz --orb', viz: true },
    { name: 'bars', cmd: './viz --bars', viz: true },
    { name: 'logo', cmd: './stole --3d' },
];

const TAU = Math.PI * 2;
const ASPECT = 1.66;  // a character cell is this many times taller than wide

// a small seeded random, so what's random looks the same every time
export function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
export const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
export const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;
export const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export function norm3(x, y, z) { const m = Math.hypot(x, y, z) || 1; return [x / m, y / m, z / m]; }

// Light for a surface, from its normal in view space (the viewer looks along +z). Facing away, the
// normal is turned round, so thin things are lit on both sides. After l(nx, ny, nz):
//   l.d     how straight the light falls on it, -1..1
//   l.lum   wrapped diffuse light, 0..1, never flat black on the shadow side
//   l.spec  a highlight where the light glances off towards the viewer (Blinn), 0..1
//   l.rim   how edge-on it is to the viewer: a glow round the outline, 0..1
//   l.back  how much light shines through from behind (for thin, lit-from-behind things)
export function lighting(dir, power = 24, wrap = 1.3) {
    const [lx, ly, lz] = norm3(...dir);
    const [hx, hy, hz] = norm3(lx, ly, lz - 1);  // halfway between the light and the viewer
    const l = (nx, ny, nz) => {
        // seen from behind (it faces away) with the light on its far side: light comes through
        const back = nz > 0 ? Math.max(0, nx * lx + ny * ly + nz * lz) : 0;
        if (nz > 0) { nx = -nx; ny = -ny; nz = -nz; }
        const d = nx * lx + ny * ly + nz * lz;
        l.d = d;
        l.lum = Math.pow(d * 0.5 + 0.5, wrap);
        l.spec = Math.pow(Math.max(0, nx * hx + ny * hy + nz * hz), power);
        l.rim = (1 + nz) ** 2;
        l.back = back;
        return l;
    };
    l.d = 0; l.lum = 0; l.spec = 0; l.rim = 0; l.back = 0;
    return l;
}

// A picture drawn once on a hidden canvas, to read colours (or heights) from: draw(ctx, w, h).
export function texture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    draw(x, w, h);
    const data = x.getImageData(0, 0, w, h).data;
    // at(u, v) with u, v in 0..1: the index of that pixel's red in data
    return { w, h, data, at: (u, v) => ((Math.min(h - 1, Math.max(0, (v * h) | 0)) * w + Math.min(w - 1, Math.max(0, (u * w) | 0))) * 4) };
}

// A camera: roll in the picture plane, then yaw round the vertical, then tilt towards the viewer,
// then perspective. After p(x, y, z): c.x, c.y are the cell (as floats), c.z is 1/depth (bigger is
// nearer). After n(x, y, z): c.nx, c.ny, c.nz is that direction in view space.
export function camera({ roll = 0, yaw = 0, tilt = 0, dist = 6, unit, cx, cy }) {
    const cr = Math.cos(roll), sr = Math.sin(roll), cy_ = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
    const k = unit * dist;
    const c = {
        x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0,
        p(x, y, z) {
            const X = x * cr - y * sr, Y = x * sr + y * cr;
            const X2 = X * cy_ + z * sy, Z = -X * sy + z * cy_;
            const Y2 = Y * ct - Z * st, Z2 = Y * st + Z * ct;
            const ooz = 1 / (Z2 + dist);
            c.x = cx + X2 * k * ooz;
            c.y = cy - (Y2 * k * ooz) / ASPECT;
            c.z = ooz;
        },
        n(x, y, z) {
            const X = x * cr - y * sr, Y = x * sr + y * cr;
            const X2 = X * cy_ + z * sy, Z = -X * sy + z * cy_;
            c.nx = X2; c.ny = Y * ct - Z * st; c.nz = Y * st + Z * ct;
        },
    };
    return c;
}

export const isViz = (name) => !!PROGRAMS.find((p) => p.name === name)?.viz;

export function createTerm(host, opts = {}) {
    const reduce = opts.reduceMotion;
    const background = /^#[0-9a-f]{6}$/i.test(opts.background || '') ? opts.background : '#04050a';
    const clear = !!opts.transparent;  // no background of its own: what's behind the canvas shows through
    const canvas = document.createElement('canvas');
    canvas.className = 'term-canvas';
    host.appendChild(canvas);
    // the smooth programs draw on this one, over the other; it lets clicks through
    const vcanvas = document.createElement('canvas');
    vcanvas.className = 'term-canvas term-vcanvas';
    vcanvas.style.pointerEvents = 'none';
    host.appendChild(vcanvas);
    const vctx = vcanvas.getContext('2d');
    const ctx = canvas.getContext('2d');
    const glowA = document.createElement('canvas');
    const glowB = document.createElement('canvas');
    const gctxA = glowA.getContext('2d');
    const gctxB = glowB.getContext('2d');

    const R = rng(20261129);
    const stars = Array.from({ length: 110 }, () => ({ x: R(), y: R(), p: R() * TAU, s: 0.5 + R() * 1.5 }));

    // ---- the grid a program draws into ------------------------------------------------------------
    const g = {
        cols: 0, rows: 0, aspect: ASPECT,
        t: 0, dt: 0, now: 0,      // seconds since the program started, since the last frame, and a clock
        spin: 0,                  // radians the viewer has turned it by dragging
        reduce: false,            // draw something still
        stars: 0,                 // how bright the stars behind are, 0 for none
        glow: 1,                  // how strong the glow is
        audio: {},                // what setAudio was given
        zbuf: null, glyph: null, rgb: null, lit: null, edge: null,
        // a character at a cell, if it's nearer than what's there (z is 1/depth)
        put(px, py, z, ch, r, gg, b, lum = -1) {
            px |= 0; py |= 0;
            if (px < 0 || px >= g.cols || py < 0 || py >= g.rows) return false;
            const i = py * g.cols + px;
            if (z <= g.zbuf[i]) return false;
            g.zbuf[i] = z; g.glyph[i] = ch; g.lit[i] = lum;
            g.rgb[i * 3] = r; g.rgb[i * 3 + 1] = gg; g.rgb[i * 3 + 2] = b;
            return true;
        },
        // a character at a cell, over whatever is there
        set(px, py, ch, r, gg, b) {
            px |= 0; py |= 0;
            if (px < 0 || px >= g.cols || py < 0 || py >= g.rows) return;
            const i = py * g.cols + px;
            g.glyph[i] = ch; g.zbuf[i] = 1e9; g.lit[i] = -1;
            g.rgb[i * 3] = r; g.rgb[i * 3 + 1] = gg; g.rgb[i * 3 + 2] = b;
        },
        text(px, py, str, r, gg, b) {
            for (let j = 0; j < str.length; j++) if (str[j] !== ' ') g.set(px + j, py, str[j], r, gg, b);
        },
        // where a surface's depth jumps (its outline, or one part in front of another), draw the line
        // as - | / \ along it. Only cells put with a lum (0..1) count as surface.
        edges(threshold = 0.05) {
            const { cols, rows, zbuf, lit, glyph, edge } = g;
            for (let py = 0; py < rows; py++) {
                for (let px = 0; px < cols; px++) {
                    const i = py * cols + px;
                    if (lit[i] < 0) continue;
                    const here = zbuf[i];
                    const left = px > 0 ? zbuf[i - 1] : 0, right = px < cols - 1 ? zbuf[i + 1] : 0;
                    const up = py > 0 ? zbuf[i - cols] : 0, down = py < rows - 1 ? zbuf[i + cols] : 0;
                    const jump = Math.max(Math.abs(here - left), Math.abs(here - right), Math.abs(here - up), Math.abs(here - down)) / here;
                    if (jump <= threshold) continue;
                    const gx = (right > 1e8 ? here : right) - (left > 1e8 ? here : left);
                    const gy = ((down > 1e8 ? here : down) - (up > 1e8 ? here : up)) / ASPECT;
                    if (!gx && !gy) continue;
                    const a = ((Math.atan2(gx, -gy) * 180) / Math.PI + 360) % 180;  // the line's own direction
                    glyph[i] = a < 22.5 || a >= 157.5 ? '-' : a < 67.5 ? '\\' : a < 112.5 ? '|' : '/';
                    edge[i] = 1;
                }
            }
        },
    };

    let W = 0, H = 0, dpr = 1, cw = 6, chH = 10, nStars = stars.length;
    function resize() {
        // the layout size, not the box on screen: that's scaled while the window grows or shrinks
        dpr = Math.min(devicePixelRatio || 1, 2);
        W = Math.max(1, host.clientWidth);
        H = Math.max(1, host.clientHeight);
        for (const c of [canvas, vcanvas]) {
            c.width = Math.round(W * dpr);
            c.height = Math.round(H * dpr);
            c.style.width = `${W}px`;
            c.style.height = `${H}px`;
        }
        glowA.width = Math.max(1, Math.round(W / 4)); glowA.height = Math.max(1, Math.round(H / 4));
        glowB.width = Math.max(1, Math.round(W / 14)); glowB.height = Math.max(1, Math.round(H / 14));
        // small cells for detail: about 120 across a narrow screen, never smaller than legible
        cw = Math.min(6.5, Math.max(3.6, W / 118));
        chH = cw * ASPECT;
        g.cols = Math.floor(W / cw);
        g.rows = Math.floor(H / chH);
        const n = g.cols * g.rows;
        g.zbuf = new Float32Array(n);
        g.glyph = new Array(n);
        g.rgb = new Uint8Array(n * 3);
        g.lit = new Float32Array(n);
        g.edge = new Uint8Array(n);
        nStars = Math.round(Math.min(stars.length, Math.max(16, (W * H) / 7000)));  // as many as fit
        draw(performance.now());
    }

    // ---- dragging spins it; a click without a drag is a click -----------------------------------
    let spinVel = 0, press = null, dragging = false;
    canvas.addEventListener('pointerdown', (e) => {
        press = { x: e.clientX, y: e.clientY, lx: e.clientX, t: e.timeStamp };
        dragging = false;
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!press) return;
        if (!dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
            dragging = true;
            canvas.classList.add('is-dragging');
        }
        if (!dragging) return;
        const dx = e.clientX - press.lx, dt = Math.max(1, e.timeStamp - press.t);
        g.spin += dx * 0.012;
        spinVel = (dx * 0.012) / (dt / 1000);
        press.lx = e.clientX; press.t = e.timeStamp;
        wake();
    });
    const release = (e, cancelled) => {
        if (!press) return;
        if (!dragging && !cancelled) opts.onClick?.(e);
        press = null;
        dragging = false;
        canvas.classList.remove('is-dragging');
    };
    canvas.addEventListener('pointerup', (e) => release(e, false));
    canvas.addEventListener('pointercancel', (e) => release(e, true));

    // ---- the program ------------------------------------------------------------------------------
    let prog = null, progName = '', progStart = 0, state = '', runId = 0, lastT = performance.now();
    async function run(name, options = {}) {
        const id = ++runId;
        if (!PROGRAMS.some((p) => p.name === name)) throw new Error(`${name}: command not found`);
        const mod = await import(`./${name}.js`);
        if (id !== runId) return;  // another was asked for meanwhile
        prog = mod.create({ rng, reduce: !!reduce?.matches }, options);
        progName = name;
        progStart = performance.now();
        g.spin = 0; spinVel = 0; g.stars = 0; g.glow = 1;
        state = '';
        vctx.setTransform(1, 0, 0, 1, 0, 0);
        vctx.clearRect(0, 0, vcanvas.width, vcanvas.height);
        for (const c of [canvas, vcanvas]) c.classList.remove('is-off');
        wake();
    }
    // stop: the screen goes dark until the next run
    function stop() {
        runId++;
        prog = null;
        progName = '';
        state = '';
        for (const c of [canvas, vcanvas]) c.classList.add('is-off');
    }
    // load a program's code ahead of time, so it starts at once when it's asked for
    const preload = (name) => { if (PROGRAMS.some((p) => p.name === name)) import(`./${name}.js`).catch(() => {}); };

    // ---- one frame ----------------------------------------------------------------------------------
    function draw(now) {
        if (!g.cols) return;
        const dt = Math.min(0.05, (now - lastT) / 1000);
        lastT = now;
        if (!dragging && spinVel) {
            g.spin += spinVel * dt;
            spinVel *= Math.exp(-dt * 2.2);
            if (Math.abs(spinVel) < 0.01) spinVel = 0;
        }
        g.zbuf.fill(0); g.glyph.fill(null); g.lit.fill(-1); g.edge.fill(0);
        g.dt = dt;
        g.now = now / 1000;
        g.t = (now - progStart) / 1000;
        g.reduce = !!reduce?.matches;
        if (prog?.vector) {
            vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            vctx.globalCompositeOperation = 'source-over';
            vctx.globalAlpha = 1;
            vctx.clearRect(0, 0, W, H);
            vcanvas.dataset.used = '1';
            const s = prog.draw(vctx, W, H, g) || '';
            if (s !== state) { state = s; report(); }
            vctx.setTransform(1, 0, 0, 1, 0, 0);
            vctx.globalCompositeOperation = 'source-over';
            vctx.globalAlpha = 1;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
            if (clear) ctx.clearRect(0, 0, canvas.width, canvas.height);
            else { ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
            gctxA.imageSmoothingQuality = 'medium';
            gctxA.clearRect(0, 0, glowA.width, glowA.height);
            gctxB.clearRect(0, 0, glowB.width, glowB.height);
            gctxA.drawImage(vcanvas, 0, 0, glowA.width, glowA.height);
            gctxB.drawImage(glowA, 0, 0, glowB.width, glowB.height);
            ctx.globalCompositeOperation = 'lighter';
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'low';
            // never more than it was made for: loud passages must not burn out to white
            const k = Math.max(0, Math.min(1, g.glow));
            ctx.globalAlpha = 0.85 * k;
            ctx.drawImage(glowA, 0, 0, canvas.width, canvas.height);
            ctx.globalAlpha = 0.75 * k;
            ctx.drawImage(glowB, 0, 0, canvas.width, canvas.height);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
            return;
        }
        if (prog) {
            const s = prog.frame(g) || '';
            if (s !== state) { state = s; report(); }
        }

        // the characters, on black (and nothing on the smooth canvas)
        if (vcanvas.dataset.used) { vctx.setTransform(1, 0, 0, 1, 0, 0); vctx.clearRect(0, 0, vcanvas.width, vcanvas.height); delete vcanvas.dataset.used; }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        if (clear) ctx.clearRect(0, 0, W, H);
        else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
        ctx.font = `600 ${(cw / 0.6).toFixed(2)}px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`;
        ctx.textBaseline = 'top';
        if (prog && g.stars > 0.01) {
            for (let i = 0; i < nStars; i++) {
                const s = stars[i];
                const a = g.stars * (0.18 + 0.32 * (0.5 + 0.5 * Math.sin(g.now * s.s * 1.7 + s.p)));
                ctx.fillStyle = `rgba(196,214,255,${a.toFixed(3)})`;
                ctx.fillText(s.s > 1.75 ? '+' : '.', ((s.x + g.now * 0.004 * s.s) % 1) * W, s.y * H);
            }
        }
        // grouped by colour, so each colour is set once
        const groups = new Map();
        const { glyph, rgb, cols } = g;
        for (let i = 0; i < glyph.length; i++) {
            if (!glyph[i]) continue;
            const key = ((rgb[i * 3] & 0xf8) << 16) | ((rgb[i * 3 + 1] & 0xf8) << 8) | (rgb[i * 3 + 2] & 0xf8);
            const list = groups.get(key);
            if (list) list.push(i); else groups.set(key, [i]);
        }
        for (const [key, list] of groups) {
            ctx.fillStyle = `rgb(${key >> 16},${(key >> 8) & 255},${key & 255})`;
            for (const i of list) ctx.fillText(glyph[i], (i % cols) * cw, ((i / cols) | 0) * chH);
        }

        // two glows over it, a tight one and a wide one, and the screen's own colour last
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        gctxA.imageSmoothingQuality = 'medium';  // mipmapped, so the glow doesn't shimmer
        if (clear) { gctxA.clearRect(0, 0, glowA.width, glowA.height); gctxB.clearRect(0, 0, glowB.width, glowB.height); }
        gctxA.drawImage(canvas, 0, 0, glowA.width, glowA.height);
        gctxB.drawImage(glowA, 0, 0, glowB.width, glowB.height);
        ctx.globalCompositeOperation = 'lighter';
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'low';
        ctx.globalAlpha = Math.min(0.9, 0.9 * g.glow);
        ctx.drawImage(glowA, 0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = Math.min(0.85, 0.85 * g.glow);
        ctx.drawImage(glowB, 0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = 1;
        if (!clear) { ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        ctx.globalCompositeOperation = 'source-over';
    }

    // ---- what it's doing, for the status line -----------------------------------------------------
    let fps = 0, frames = 0, fpsFrom = 0;
    function report() { opts.onStatus?.({ program: progName, state, fps: Math.round(fps), cols: g.cols, rows: g.rows }); }
    function count(now) {
        if (!fpsFrom || now - fpsFrom > 1500) { fpsFrom = now; frames = 0; return; }  // (re)starting: no count yet
        frames++;
        if (now - fpsFrom >= 500) { fps = (frames * 1000) / (now - fpsFrom); fpsFrom = now; frames = 0; report(); }
    }

    // ---- the loop: only while there's a program, it's on screen and the tab is visible ------------
    let raf = 0, onScreen = true;
    const still = () => reduce?.matches && !dragging && !spinVel;
    const loop = (now) => {
        raf = 0;
        draw(now);
        count(now);
        if (prog && onScreen && !document.hidden && !still()) raf = requestAnimationFrame(loop);
    };
    function wake() { if (!raf) raf = requestAnimationFrame(loop); }
    new ResizeObserver(resize).observe(host);
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) wake(); }).observe(host);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastT = performance.now(); wake(); } });
    reduce?.addEventListener?.('change', wake);
    resize();

    return {
        run,
        stop,
        preload,
        get program() { return progName; },
        // what's playing, for the visualizer: { analyser, audio, playing, track }
        setAudio(a) { Object.assign(g.audio, a); wake(); },
    };
}
