// The backdrops of the themes that paint the whole page: aurora, chrome and holo.
//
//   import { createBackdrop } from './bg.js';
//   const bg = createBackdrop({ audio, reduceMotion });   // audio: what the terminal gets too
//   bg.theme('aurora');                                   // or any other theme: then it rests
//
// Each is a fragment shader on one canvas fixed behind the page, drawn at a fraction of the
// screen's resolution (it's all soft, so nobody sees it) and only while the page is visible.
//
//   aurora  a night sky: stars, curtains of light rolling over it and a dark ridge at the bottom
//   chrome  liquid metal: a flowing surface reflecting a bright studio, a sheen of colour where
//           it turns away from the eye
//   holo    a holographic foil: soft rainbow films drifting over pearl white, fine lines, glints
//
// All three take their colours partly from the current cover (the same palette the visualizers
// use, with its shifts when the sound changes character) and move with the music: the bass
// lifts and brightens them, a kick gives a short flash. With reduced motion they stand still.

import { reader } from './term/audio.js';

const COMMON = `
precision highp float;
uniform vec2 u_res;
uniform float u_time, u_bass, u_mid, u_high, u_beat, u_live, u_scroll;
uniform vec3 u_c1, u_c2, u_c3;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
    return v;
}
float fbm3(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 3; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
    return v;
}
vec3 vivid(vec3 c, float s) { float l = dot(c, vec3(0.299, 0.587, 0.114)); return clamp(mix(vec3(l), c, s), 0.0, 1.0); }
`;

const SHADERS = {
    // ---- a night sky with the northern lights ----
    aurora: `
void main() {
    vec2 uv = gl_FragCoord.xy / u_res;
    float asp = u_res.x / u_res.y;
    vec2 p = vec2(uv.x * asp, uv.y);
    float t = u_time + u_scroll * 2.6;   // scrolling stirs the curtains
    // the sky, darkest at the top
    vec3 col = mix(vec3(0.018, 0.024, 0.05), vec3(0.006, 0.008, 0.02), uv.y);
    // stars, each twinkling at its own pace
    vec2 sp = p - vec2(0.0, u_scroll * 0.1);   // and the stars drift by, far off
    vec2 cell = floor(sp * 90.0);
    float h = hash(cell);
    if (h > 0.988) {
        vec2 c = (cell + 0.5 + 0.6 * (vec2(hash(cell + 7.1), hash(cell + 3.3)) - 0.5)) / 90.0;
        float d = length(sp - c) * u_res.y * 0.9;
        float tw = 0.55 + 0.45 * sin(t * (1.0 + 3.0 * hash(cell + 1.7)) + h * 40.0);
        col += vec3(0.75, 0.82, 1.0) * exp(-d * d * 1.6) * tw * (0.25 + 0.75 * pow(fract(h * 97.0), 3.0)) * smoothstep(0.15, 0.5, uv.y);
    }
    // the curtains: the cover's colours, kept bright and lively, mixed with the lights' own green
    vec3 green = vec3(0.2, 1.0, 0.62), violet = vec3(0.55, 0.32, 1.0);
    vec3 cLow = mix(green, vivid(u_c1, 1.4), 0.55);
    vec3 cMid = mix(vec3(0.15, 0.85, 0.95), vivid(u_c2, 1.4), 0.55);
    vec3 cTop = mix(violet, vivid(u_c3, 1.4), 0.55);
    float lift = 0.8 + 0.4 * u_bass * u_live;
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float x = p.x * (0.55 + 0.12 * fi) + fi * 2.3;
        float base = 0.58 + 0.09 * fi + 0.11 * sin(x * 1.4 + t * (0.05 + 0.02 * fi)) + 0.14 * (fbm3(vec2(x * 0.7, t * 0.025 + fi * 4.0)) - 0.5);
        float d = uv.y - base;
        // rays: fine streaks along the curtain, drifting sideways
        float ray = fbm(vec2(x * 9.0 + fbm3(vec2(x * 1.5, t * 0.05 + fi)) * 3.0 - t * 0.06, fi * 7.0 + t * 0.02));
        ray = min(1.4, pow(ray, 2.2) * 3.0);
        float above = smoothstep(-0.015, 0.02, d) * exp(-max(d, 0.0) * (5.5 - 0.8 * u_bass * u_live));
        float edge = exp(-abs(d) * 70.0);
        float a = (above * ray + edge * 0.6 * ray) * (0.75 - 0.14 * fi) * lift;
        vec3 c = mix(cLow, cMid, smoothstep(0.0, 0.12, d));
        c = mix(c, cTop, smoothstep(0.08, 0.35, d));
        glow += c * a;
    }
    col += glow * (1.0 + 0.25 * u_beat * u_live);
    // the light's haze over the whole sky
    col += (cMid * 0.04 + cLow * 0.02) * (0.6 + 0.6 * u_mid * u_live) * smoothstep(0.0, 0.7, uv.y);
    // a dark ridge along the bottom, with the lights faintly on it
    float ridge = 0.11 + 0.06 * fbm3(vec2(p.x * 2.2, 3.0)) + 0.02 * noise(vec2(p.x * 14.0, 1.0));
    float land = smoothstep(ridge + 0.002, ridge - 0.002, uv.y);
    col = mix(col, vec3(0.004, 0.006, 0.012) + glow * 0.035, land);
    // never so bright that light text on it gets hard to read
    col = (1.0 - exp(-col * 1.35)) * 0.8;
    // vignette, and a little grain against banding
    col *= 1.0 - 0.35 * pow(length(uv - 0.5) * 1.25, 2.0);
    col += (hash(gl_FragCoord.xy + fract(t)) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
}`,

    // ---- liquid metal ----
    chrome: `
float field(vec2 p, float t) {
    vec2 q = vec2(fbm3(p + vec2(0.0, t)), fbm3(p + vec2(5.2, 1.3) - t));
    return fbm3(p + 2.6 * q + vec2(1.7 * t, 9.2));
}
void main() {
    vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y * 1.7;
    p.y -= u_scroll * 0.42;   // it lies deeper than the page: goes by at a quarter of the speed
    float t = u_time * 0.045 + u_bass * u_live * 0.04;
    float e = 0.012;
    float h = field(p, t), hx = field(p + vec2(e, 0.0), t), hy = field(p + vec2(0.0, e), t);
    float k = 0.55 + 0.35 * u_bass * u_live;
    vec3 n = normalize(vec3(-(hx - h) / e * k, -(hy - h) / e * k, 1.0));
    vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
    // a bright studio: soft boxes above, a darker floor, a warm and a cool side
    float sky = smoothstep(-0.3, 0.7, r.y);
    float boxes = smoothstep(0.55, 0.95, 0.5 + 0.5 * sin(r.x * 5.0 + r.y * 2.0 + 1.3)) * smoothstep(0.0, 0.5, r.y);
    float bands = 0.5 + 0.5 * sin(r.y * 9.0 + h * 6.0);
    vec3 col = mix(vec3(0.58, 0.6, 0.64), vec3(0.93, 0.94, 0.96), sky);
    col = mix(col, vec3(0.78, 0.8, 0.84), bands * 0.35);
    col += boxes * 0.22;
    col = mix(col, col * vec3(1.02, 0.99, 0.95), smoothstep(0.0, 0.8, r.x));
    // a sheen of colour where the surface turns away: thin-film, tinted by the cover
    float fres = pow(1.0 - n.z, 1.6);
    vec3 film = 0.5 + 0.5 * cos(6.2832 * (h * 2.2 + fres * 1.4 + vec3(0.0, 0.33, 0.67)));
    film = mix(film, vivid(mix(u_c1, u_c2, h), 1.3), 0.45);
    col = mix(col, col * (0.75 + 0.5 * film), clamp(fres * 1.6, 0.0, 0.55));
    // a flash on a kick
    col += u_beat * u_live * 0.06 * boxes;
    // kept light, so dark text stays easy to read on it
    col = 0.5 + 0.48 * col;
    col *= 1.0 - 0.18 * pow(length(gl_FragCoord.xy / u_res - 0.5) * 1.3, 2.0);
    col += (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
}`,

    // ---- holographic foil ----
    holo: `
void main() {
    vec2 uv = gl_FragCoord.xy / u_res;
    vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
    p.y -= u_scroll * 0.25;
    float t = u_time * 0.05;
    // the foil's crumple: slow, large
    vec2 w = vec2(fbm(p * 1.3 + vec2(t, -t * 0.7)), fbm(p * 1.3 + vec2(4.1 - t * 0.6, 2.7 + t)));
    float h = fbm(p * 1.8 + w * 1.6);
    float s = h * 2.4 + dot(p, vec2(0.9, 0.5)) + t * 0.6 + u_bass * u_live * 0.25;
    vec3 rainbow = 0.5 + 0.5 * cos(6.2832 * (s + vec3(0.0, 0.33, 0.67)));
    // the cover's colours woven in
    vec3 tint = mix(mix(u_c1, u_c2, smoothstep(0.3, 0.7, h)), u_c3, smoothstep(0.6, 0.9, fract(s * 0.5)));
    rainbow = mix(rainbow, vivid(tint, 1.4), 0.35);
    vec3 pearl = vec3(0.955, 0.95, 0.97);
    vec3 col = mix(pearl, rainbow, 0.26 + 0.1 * u_mid * u_live);
    // fine diffraction lines, shimmering as they drift
    float lines = 0.5 + 0.5 * sin((p.x * 0.8 + p.y) * 520.0 + h * 30.0 + u_time * 0.6);
    col += (rainbow - 0.5) * 0.05 * lines;
    // a soft highlight sweeping across
    float sweep = exp(-pow((dot(p, vec2(0.7, 0.7)) - sin(t * 1.3) * 0.9) * 2.2, 2.0));
    col += sweep * 0.06;
    // glints
    vec2 gp = gl_FragCoord.xy / 6.0, cell = floor(gp), local = fract(gp) - 0.5;
    float g = hash(cell);
    if (g > 0.993) col += vec3(1.0) * exp(-dot(local, local) * 22.0) * pow(0.5 + 0.5 * sin(u_time * (2.0 + 4.0 * fract(g * 31.0)) + g * 60.0), 12.0) * (0.45 + 0.6 * u_high * u_live);
    col += u_beat * u_live * 0.035;
    col = min(col, vec3(1.0));
    col *= 1.0 - 0.08 * pow(length(uv - 0.5) * 1.3, 2.0);
    col += (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
}`,
};
// how finely each is drawn, as a part of the screen's pixels (chrome is the most work)
const SCALE = { aurora: 0.5, chrome: 0.42, holo: 0.5 };

export const FX_THEMES = Object.keys(SHADERS);

export function createBackdrop({ audio, reduceMotion }) {
    const root = document.documentElement;
    const canvas = document.createElement('canvas');
    canvas.className = 'backdrop';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    if (!gl) return { theme() {}, scroll() {} };
    document.body.prepend(canvas);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const vs = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';
    const programs = {};
    function program(name) {
        if (name in programs) return programs[name];
        const make = (type, src) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('backdrop', name, gl.getShaderInfoLog(s)); return null; }
            return s;
        };
        const v = make(gl.VERTEX_SHADER, vs), f = make(gl.FRAGMENT_SHADER, COMMON + SHADERS[name]);
        let p = null;
        if (v && f) {
            p = gl.createProgram();
            gl.attachShader(p, v); gl.attachShader(p, f);
            gl.bindAttribLocation(p, 0, 'a');
            gl.linkProgram(p);
            if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn('backdrop', name, gl.getProgramInfoLog(p)); p = null; }
        }
        if (p) {
            const u = {};
            for (const k of ['u_res', 'u_time', 'u_bass', 'u_mid', 'u_high', 'u_beat', 'u_live', 'u_scroll', 'u_c1', 'u_c2', 'u_c3']) u[k] = gl.getUniformLocation(p, k);
            p.u = u;
        }
        return (programs[name] = p);
    }

    const a = reader();
    let current = null, raf = 0, last = 0, clock = 0, w = 0, h = 0, depth = 0, depthTo = 0;
    const t0 = performance.now();

    function size() {
        const s = SCALE[current] || 0.5;
        w = Math.max(2, Math.round(innerWidth * s));
        h = Math.max(2, Math.round(innerHeight * s));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    }
    function draw(now) {
        const p = program(current);
        if (!p) { stop(); root.classList.remove('fx-on'); return; }
        const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
        last = now;
        a.update({ audio, now: now / 1000, dt, reduce: false });
        if (!reduceMotion.matches) clock += dt;
        size();
        gl.viewport(0, 0, w, h);
        gl.useProgram(p);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const u = p.u, c = (k) => a.colour(k).map((x) => x / 255);
        gl.uniform2f(u.u_res, w, h);
        gl.uniform1f(u.u_time, clock + 40);
        gl.uniform1f(u.u_bass, a.bass);
        gl.uniform1f(u.u_mid, a.mid);
        gl.uniform1f(u.u_high, a.high);
        gl.uniform1f(u.u_beat, reduceMotion.matches ? 0 : a.beat);
        gl.uniform1f(u.u_live, a.live);
        depth += (depthTo - depth) * (1 - Math.exp(-dt / 0.09));
        gl.uniform1f(u.u_scroll, reduceMotion.matches ? 0 : depth);
        gl.uniform3fv(u.u_c1, c(0.1));
        gl.uniform3fv(u.u_c2, c(0.5));
        gl.uniform3fv(u.u_c3, c(0.9));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function loop(now) {
        raf = 0;
        if (!current || document.hidden) return;
        draw(now);
        // still: a frame now and then is enough (the colours still follow the cover)
        if (reduceMotion.matches) { setTimeout(() => { if (!raf) raf = requestAnimationFrame(loop); }, 500); return; }
        raf = requestAnimationFrame(loop);
    }
    function start() { if (!raf && current) { last = performance.now(); raf = requestAnimationFrame(loop); } }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    addEventListener('resize', () => { if (current) { size(); draw(performance.now()); } });

    return {
        // how far down the page is, in screens
        scroll({ px }) { depthTo = px / Math.max(1, innerHeight); },
        theme(name) {
            const fx = name in SHADERS ? name : null;
            if (fx === current) return;
            current = fx;
            if (!fx) { stop(); root.classList.remove('fx-on'); return; }
            if (!program(fx)) { current = null; root.classList.remove('fx-on'); return; }
            clock = (performance.now() - t0) / 1000;
            size();
            draw(performance.now());  // the first frame right away, before the theme shows
            root.classList.add('fx-on');
            start();
        },
    };
}
