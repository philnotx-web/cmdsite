// The player's backdrops: what's behind the visualizer, drawn with WebGL.
//
//   const bd = createBackdrop(canvas, { reduceMotion });
//   bd.set('gradient', ['#ff5f6d', '#ffc371', '#6a5cff', '#00d2ff']);  // a theme and its colours
//   bd.levels(bass, loud);   // once a frame, 0..1: the picture breathes with the music
//   bd.stop();               // for the 'cover' theme, which is made of the blurred cover instead
//
// One shader, a mode per theme:
//   gradient  four soft blobs of colour drifting round each other, the space between them gently warped
//   aurora    curtains of light over a dark sky, slowly folding
//   silk      a sheet of colour folded over itself (noise warped by noise), with a sheen on the folds
//   midnight  almost black, a low glow of the first colour, fine grain
// All of it at half the screen's resolution (soft colour needs no more) and dithered, so the
// gradients don't band. With reduced motion it's drawn once and stands still.

const MODES = { gradient: 0, aurora: 1, silk: 2, midnight: 3 };

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime, uMode, uBass, uLoud;
uniform vec3 uC0, uC1, uC2, uC3;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return v;
}
float blob(vec2 uv, vec2 c, float r) { vec2 d = uv - c; return exp(-dot(d, d) / (r * r)); }

void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    float aspect = uRes.x / uRes.y;
    vec2 q = vec2(uv.x * aspect, uv.y);
    float t = uTime;
    vec3 col;

    if (uMode < 0.5) {
        // gradient: four blobs on slow, different orbits, the space warped a little
        vec2 w = q + 0.12 * vec2(fbm(q * 1.6 + t * 0.05) - 0.5, fbm(q * 1.6 - t * 0.04 + 7.0) - 0.5);
        float r = 0.55 + 0.08 * uBass;
        vec2 c0 = vec2(aspect * (0.25 + 0.18 * sin(t * 0.11)), 0.30 + 0.20 * cos(t * 0.13));
        vec2 c1 = vec2(aspect * (0.75 + 0.15 * cos(t * 0.09 + 1.0)), 0.70 + 0.18 * sin(t * 0.12 + 2.0));
        vec2 c2 = vec2(aspect * (0.55 + 0.25 * sin(t * 0.07 + 4.0)), 0.20 + 0.15 * sin(t * 0.10 + 1.0));
        vec2 c3 = vec2(aspect * (0.20 + 0.15 * cos(t * 0.08 + 3.0)), 0.85 + 0.10 * cos(t * 0.11));
        float b0 = blob(w, c0, r), b1 = blob(w, c1, r), b2 = blob(w, c2, r * 0.9), b3 = blob(w, c3, r * 0.85);
        float sum = b0 + b1 + b2 + b3 + 0.0001;
        col = (uC0 * b0 + uC1 * b1 + uC2 * b2 + uC3 * b3) / sum;
        col *= (0.45 + 0.35 * smoothstep(0.0, 1.2, sum)) * (0.92 + 0.12 * uBass);
    } else if (uMode < 1.5) {
        // aurora: three curtains, each a band that wanders up and down, streaked like falling light
        vec3 sky = mix(uC0 * 0.10, uC0 * 0.02, uv.y);
        col = sky;
        for (int i = 0; i < 3; i++) {
            float k = float(i);
            float h = 0.52 + 0.16 * k * 0.5 + 0.14 * (fbm(vec2(q.x * 0.9 + t * (0.025 + 0.01 * k), k * 3.1)) - 0.5) * 2.0;
            float dy = (uv.y - h) * (8.0 - k * 1.5);
            float band = exp(-dy * dy);  // (pow() of a negative number is undefined in GLSL)
            float streak = 0.55 + 0.45 * fbm(vec2(q.x * 14.0 + k * 5.0, t * 0.15 + uv.y * 1.5));
            float fade = smoothstep(h - 0.35, h, uv.y) * (1.0 - smoothstep(h, h + 0.45, uv.y));
            vec3 c = i == 0 ? uC1 : (i == 1 ? uC2 : uC3);
            col += c * band * streak * (0.3 + 0.28 * fade) * (0.7 + 0.35 * uLoud);
        }
    } else if (uMode < 2.5) {
        // silk: noise warped by noise, a ramp through the colours, a sheen where it folds
        vec2 p = q * 1.25;
        vec2 a = vec2(fbm(p + t * 0.035), fbm(p + vec2(5.2, 1.3) - t * 0.03));
        vec2 b = vec2(fbm(p + 3.5 * a + vec2(1.7, 9.2) + t * 0.02), fbm(p + 3.5 * a + vec2(8.3, 2.8)));
        float f = fbm(p + 3.0 * b);
        col = mix(uC0, uC1, smoothstep(0.15, 0.6, f));
        col = mix(col, uC2, smoothstep(0.45, 0.85, length(b) * 0.8));
        col = mix(col, uC3, smoothstep(0.6, 0.95, a.y) * 0.6);
        float sheen = pow(smoothstep(0.35, 0.9, f), 3.0);
        col += sheen * 0.22 * (1.0 + uBass);
        col *= 0.62 + 0.25 * f;
    } else {
        // midnight: dark, a low glow of the colours, grain
        col = vec3(0.012, 0.013, 0.018);
        col += uC0 * 0.26 * blob(q, vec2(aspect * 0.18, -0.05), 0.8) * (1.0 + 0.6 * uBass);
        col += uC1 * 0.16 * blob(q, vec2(aspect * 0.92, 1.05), 0.75);
        col += (hash(gl_FragCoord.xy + floor(t * 24.0)) - 0.5) * 0.018;
    }

    // a vignette, so the edges where the words sit stay calm, and dither against banding
    vec2 v = uv - 0.5;
    col *= 1.0 - 0.35 * dot(v, v) * 1.6;
    col += (hash(gl_FragCoord.xy * 0.73 + t) - 0.5) / 255.0;
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export const hexToRgb = (h) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
    if (!m) return [0, 0, 0];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function createBackdrop(canvas, { reduceMotion } = {}) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'low-power' });
    if (!gl) return { set() {}, levels() {}, stop() {}, ok: false };

    const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
        return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = Object.fromEntries(['uRes', 'uTime', 'uMode', 'uBass', 'uLoud', 'uC0', 'uC1', 'uC2', 'uC3'].map((n) => [n, gl.getUniformLocation(prog, n)]));

    let mode = 0, raf = 0, running = false, t0 = performance.now(), bass = 0, loud = 0;
    // the colours ease from one set to the next, so a change of theme or colour glides
    const cur = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], want = cur.map((c) => [...c]);
    let first = true;

    function size() {
        const scale = 0.5;
        const w = Math.max(2, Math.min(1280, Math.round(innerWidth * scale))), h = Math.max(2, Math.round(w * (innerHeight / innerWidth)));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        gl.viewport(0, 0, w, h);
    }
    addEventListener('resize', () => { size(); if (!raf && running) draw(performance.now()); });
    size();

    let last = performance.now();
    function draw(now) {
        raf = 0;
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        const k = first ? 1 : 1 - Math.exp(-dt * 2.2);
        first = false;
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) cur[i][j] += (want[i][j] - cur[i][j]) * k;
        gl.uniform2f(u.uRes, canvas.width, canvas.height);
        gl.uniform1f(u.uTime, reduceMotion?.matches ? 12 : (now - t0) / 1000);
        gl.uniform1f(u.uMode, mode);
        gl.uniform1f(u.uBass, bass);
        gl.uniform1f(u.uLoud, loud);
        ['uC0', 'uC1', 'uC2', 'uC3'].forEach((n, i) => gl.uniform3f(u[n], cur[i][0] / 255, cur[i][1] / 255, cur[i][2] / 255));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const settling = want.some((c, i) => c.some((x, j) => Math.abs(x - cur[i][j]) > 0.5));
        if (running && !document.hidden && (!reduceMotion?.matches || settling)) raf = requestAnimationFrame(draw);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && running && !raf) { last = performance.now(); raf = requestAnimationFrame(draw); } });

    return {
        ok: true,
        set(name, colours) {
            mode = MODES[name] ?? 0;
            const list = (colours || []).map(hexToRgb);
            for (let i = 0; i < 4; i++) want[i] = [...(list[i] || list[list.length - 1] || [0, 0, 0])];
            running = true;
            if (!raf) { last = performance.now(); raf = requestAnimationFrame(draw); }
        },
        levels(b, l) { bass = bass + (b - bass) * 0.3; loud = loud + (l - loud) * 0.2; },
        stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
    };
}
