// The visualizers: a screen that glows and moves with the music. /music and /player are this; the
// terminal on the homepage has it beside its programs in characters (gpu.js).
//
//   import { createTerm, PROGRAMS } from './term/engine.js';
//   const term = createTerm(host, { reduceMotion, background, onStatus, onClick });
//   term.run('terrain');         // or any name in PROGRAMS: each is its own module in this folder
//   term.setAudio({ analyser, audio, playing, track, palette });
//
// This module owns the canvases, adds a glow (the picture scaled down and back up, added on top),
// runs the loop only while the screen is visible, turns horizontal drags into a spin the program
// can use, and tells onClick about plain clicks.
//
// A program module exports create(env, options). Most return { vector: true, draw(ctx, w, h, g) }
// and draw lines and shapes with a canvas context, sharp, at full resolution. One (viz) returns
// { frame(g) } and draws in characters, onto a grid of them. Both return a word for the status line.

export const PROGRAMS = [
    { name: 'viz', cmd: './viz --ascii', viz: true },
    { name: 'terrain', cmd: './viz --terrain', viz: true },
    { name: 'ring', cmd: './viz --ring', viz: true },
    { name: 'waves', cmd: './viz --waves', viz: true },
    { name: 'orb', cmd: './viz --orb', viz: true },
    { name: 'bars', cmd: './viz --bars', viz: true },
];

const ASPECT = 1.66;  // a character cell is this many times taller than wide

export const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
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

    // ---- the grid a program draws into ------------------------------------------------------------
    const g = {
        cols: 0, rows: 0, aspect: ASPECT,
        t: 0, dt: 0, now: 0,      // seconds since the program started, since the last frame, and a clock
        spin: 0,                  // radians the viewer has turned it by dragging
        reduce: false,            // draw something still
        glow: 1,                  // how strong the glow is
        audio: {},                // what setAudio was given
        glyph: null, rgb: null,
        // a character at a cell
        set(px, py, ch, r, gg, b) {
            px |= 0; py |= 0;
            if (px < 0 || px >= g.cols || py < 0 || py >= g.rows) return;
            const i = py * g.cols + px;
            g.glyph[i] = ch;
            g.rgb[i * 3] = r; g.rgb[i * 3 + 1] = gg; g.rgb[i * 3 + 2] = b;
        },
        text(px, py, str, r, gg, b) {
            for (let j = 0; j < str.length; j++) if (str[j] !== ' ') g.set(px + j, py, str[j], r, gg, b);
        },
    };

    let W = 0, H = 0, dpr = 1, cw = 6, chH = 10;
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
        g.glyph = new Array(n);
        g.rgb = new Uint8Array(n * 3);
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
        prog = mod.create({ reduce: !!reduce?.matches }, options);
        progName = name;
        progStart = performance.now();
        g.spin = 0; spinVel = 0; g.glow = 1;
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
        g.glyph.fill(null);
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
