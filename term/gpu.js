// The terminal's art: scenes in real 3D, drawn on the graphics card and shown in characters.
//
//   import { createScreen, ART } from './term/gpu.js';
//   const screen = createScreen(host, { reduceMotion, background, onStatus, onClick });
//   await screen.run('heart');      // any name in ART: each is a module in term/art/
//   screen.setAudio({ analyser, audio, playing, palette });
//
// Three steps for every frame:
//   1  the scene, a fragment shader (term/art/<name>.js), at 2×3 points per character
//   2  one pixel per character: the six points are compared with the shape of every character, and
//      the one that fits best is taken. So edges come out as / | \ _ and corners as L or 7, and not
//      just as darker or lighter letters.
//   3  the characters themselves, from an atlas in the page's own monospace font, in the scene's
//      colours, with a glow that's the scene blurred (its mipmaps)
// The work for the processor is next to nothing. It runs only while it's on the screen.
//
// A module exports `glsl`: a function `vec3 scene(vec2 p)` that returns light (any brightness; it's
// rolled off), with p from -1 to 1 along the shorter side, y up. Everything in COMMON is there for
// it. `still`: the second that's shown to whoever asked for less motion.

import { reader } from './audio.js';
import { pacer } from './pace.js';

export const ART = [
    { name: 'stole', cmd: './stole.cc --heist' },
    { name: 'ph1lv', cmd: './ph1lv --molten' },
    { name: 'heart', cmd: './heart --chrome' },
    { name: 'dragon', cmd: './dragon --fire' },
    { name: 'cat', cmd: './cat --watch' },
    { name: 'blackhole', cmd: './blackhole --fall' },
    { name: 'ouroboros', cmd: './ouroboros --knot' },
    { name: 'lily', cmd: './lily --burn' },
    { name: 'rain', cmd: './make-it-rain' },
    { name: 'helix', cmd: './helix --glow' },
    { name: 'sea', cmd: './sea --moon' },
    { name: 'tunnel', cmd: './viz --tunnel', viz: true },
];

const COMMON = `#version 300 es
precision highp float;
uniform vec2 u_res;            // the picture's size in points
uniform vec2 u_size;           // the screen's, in CSS pixels
uniform float u_time;          // seconds since it started
uniform float u_spin;          // turned by dragging, radians
uniform vec2 u_mouse;          // where the pointer is, like p; follows it softly
uniform float u_bass, u_mid, u_high, u_beat, u_live;
uniform vec3 u_c1, u_c2, u_c3; // the cover's colours (or the default ones), as light
uniform sampler2D u_words;     // term/banners.png: distances to the edges of the banners' letters
uniform float u_wide;          // how many times wider than high
uniform sampler2D u_bands;     // the sound: across, bass to treble; up, now to a few seconds ago
out vec4 o;

#define PI 3.14159265
#define TAU 6.2831853
float sat(float x) { return clamp(x, 0.0, 1.0); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + 1.0), f.x), f.y), f.z);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float smin(float a, float b, float k) { float h = sat(0.5 + 0.5 * (b - a) / k); return mix(b, a, h) - k * h * (1.0 - h); }
float box(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float box(vec2 p, vec2 b) { vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
float capsule(vec3 p, vec3 a, vec3 b, float r) { vec3 q = p - a, d = b - a; return length(q - d * sat(dot(q, d) / dot(d, d))) - r; }
float cone(vec3 p, vec3 a, vec3 b, float ra, float rb) { vec3 q = p - a, d = b - a; float h = sat(dot(q, d) / dot(d, d)); return (length(q - d * h) - mix(ra, rb, h)) * 0.85; }
float ball(vec3 p, vec3 r) { float k = length(p / r); return k * (k - 1.0) / length(p / (r * r)); }  // an ellipsoid

// a row of the banners: q in rows' heights from its middle, positive inside (also in rows' heights)
float word(vec2 q, float row) {
    vec2 uv = vec2(q.x / 4.0 + 0.5, 0.5 - q.y);
    vec2 in_ = clamp(uv, vec2(0.004, 0.02), vec2(0.996, 0.98));
    float d = (texture(u_words, vec2(in_.x, (in_.y + row) / 5.0)).r * 255.0 - 128.0) / 127.0 * 20.0 / 128.0;
    return d - length((uv - in_) * vec2(4.0, 1.0));
}
// a sound band k (0..1) as it was some seconds ago
float band(float k, float ago) { return texture(u_bands, vec2(k, 1.0 - ago / 4.0)).r; }
// a camera: a ray through p from eye to target
vec3 ray(vec2 p, vec3 eye, vec3 at, float zoom) {
    vec3 f = normalize(at - eye), r = normalize(cross(f, vec3(0, 1, 0))), u = cross(r, f);
    return normalize(p.x * r + p.y * u + zoom * f);
}
// what chrome mirrors: a dark room with long lamps in the song's colours
vec3 room(vec3 d) {
    float up = d.y * 0.5 + 0.5;
    vec3 c = mix(vec3(0.012, 0.014, 0.03), u_c1 * 0.12, up * up);
    c += vec3(1.0, 0.98, 0.95) * 2.6 * smoothstep(0.86, 0.95, d.y);
    c += mix(u_c3, vec3(1.0), 0.35) * 2.4 * smoothstep(0.1, 0.02, abs(d.x + 0.55 + d.y * 0.25)) * smoothstep(-0.5, 0.2, d.y);
    c += mix(u_c1, vec3(1.0), 0.2) * 2.0 * smoothstep(0.08, 0.02, abs(d.x - 0.7 - d.y * 0.15)) * smoothstep(-0.7, 0.0, d.y);
    c += u_c2 * 0.9 * smoothstep(0.16, 0.0, abs(d.y + 0.12)) * smoothstep(0.2, 1.0, abs(d.z));
    return c;
}
// the chrome of old car badges: ground, a hard bright horizon, sky
vec3 badge(vec3 d, vec3 tint) {
    float y = d.y + 0.10 * sin(d.x * 3.0);
    vec3 c = y < 0.0 ? mix(vec3(0.02, 0.02, 0.04), mix(tint, vec3(0.5), 0.35) * 0.9, pow(sat(1.0 + y * 1.5), 3.0))
        : mix(vec3(1.7, 1.75, 1.9), mix(tint, vec3(0.6, 0.75, 1.0), 0.5) * 0.35, pow(sat(y * 1.7), 0.55));
    return c + vec3(1.5) * smoothstep(0.82, 0.95, d.y) + tint * 0.8 * smoothstep(0.12, 0.0, abs(d.x - 0.6));
}
vec3 lights(float k) { return k < 0.5 ? mix(u_c1, u_c2, k * 2.0) : mix(u_c2, u_c3, k * 2.0 - 1.0); }
float speck(vec2 p, float n) {  // faint stars
    vec2 c = floor(p * n); float h = hash(c + 3.7);
    return h > 0.985 ? smoothstep(0.5, 0.0, length(fract(p * n) - 0.5)) * (0.5 + 0.5 * sin(u_time * (1.0 + 3.0 * hash(c)) + h * 90.0)) : 0.0;
}
vec3 scene(vec2 p);
void main() {
    vec2 p = (gl_FragCoord.xy / u_res - 0.5) * u_size / min(u_size.x, u_size.y) * 2.0;
    vec3 c = max(scene(p), 0.0);
    c = 1.0 - exp(-c * 1.15);
    o = vec4(sqrt(c), 1.0);
}
`;

// one pixel per character: rgb its colour, a which one
const CELLS = `#version 300 es
precision highp float;
uniform sampler2D u_scene, u_shapes;
uniform vec2 u_grid;
uniform float u_in, u_clock;
uniform int u_n;
out vec4 o;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
    ivec2 cell = ivec2(gl_FragCoord.xy);
    vec3 col = vec3(0.0); float w = 1e-4, top = 0.0, s[6];
    for (int k = 0; k < 6; k++) {
        vec3 c = texelFetch(u_scene, cell * ivec2(2, 3) + ivec2(k & 1, k >> 1), 0).rgb;
        float l = max(dot(c, vec3(0.35, 0.5, 0.15)), max(c.r, max(c.g, c.b)) * 0.72);
        l = max(0.0, l - 0.13) * 1.15;            // what's nearly dark stays empty, only the glow is there
        s[k] = l; top = max(top, l); col += c * (l + 0.02); w += l + 0.02;
    }
    col /= w;
    // a little more contrast within the cell, so an edge picks a character with that edge
    for (int k = 0; k < 6; k++) s[k] = top > 0.0 ? pow(s[k] / top, 1.7) * min(1.0, top * 1.12) : 0.0;
    // even areas get a mix of characters of that weight, not one repeated
    for (int k = 0; k < 6; k++) s[k] = max(0.0, s[k] + (hash(vec2(cell) * 1.7 + float(k) * 13.0) - 0.5) * 0.36 * min(1.0, s[k] * 3.0));
    float best = 1e9; int pick = 0;
    for (int i = 0; i < u_n; i++) {
        vec4 a = texelFetch(u_shapes, ivec2(i, 0), 0), b = texelFetch(u_shapes, ivec2(i, 1), 0);
        vec4 da = a - vec4(s[0], s[1], s[2], s[3]); vec2 db = b.xy - vec2(s[4], s[5]);
        float d = dot(da, da) + dot(db, db);
        if (d < best) { best = d; pick = i; }
    }
    // coming in (and going): characters at random until each cell's turn comes
    vec2 at = gl_FragCoord.xy / u_grid;
    float turn = hash(vec2(cell)) * 0.55 + 0.45 * length(at - 0.5) * 1.3;
    if (u_in < 1.0) {
        float k = u_in * 1.25;
        if (k < turn) { pick = 0; col = vec3(0.0); }
        else if (k < turn + 0.22) { pick = pick == 0 ? 0 : 1 + int(hash(vec2(cell) + floor(u_clock * 22.0)) * float(u_n - 1)); col = mix(col, vec3(0.75, 0.95, 1.0), 0.5); }
    }
    float m = max(col.r, max(col.g, col.b));
    o = vec4(m > 0.0 ? col / m * pow(m, 0.62) : col, float(pick) / 255.0);
}`;

const SHOW = `#version 300 es
precision highp float;
uniform sampler2D u_cells, u_atlas, u_scene;
uniform vec2 u_cell, u_at, u_full;     // a character's size and where the grid starts, in pixels
uniform ivec2 u_grid;
uniform vec3 u_paper;
uniform float u_glow;
out vec4 o;
void main() {
    vec2 px = gl_FragCoord.xy - u_at;
    ivec2 cell = ivec2(floor(px / u_cell));
    vec3 c = u_paper;
    vec2 uv = (gl_FragCoord.xy - u_at) / (vec2(u_grid) * u_cell);
    // the glow, from three sizes of the blurred scene
    vec3 g = textureLod(u_scene, uv, 2.2).rgb, g2 = textureLod(u_scene, uv, 4.0).rgb, g3 = textureLod(u_scene, uv, 5.4).rgb;
    c += (g * g * 0.17 + g2 * g2 * 0.22 + g3 * g3 * 0.26) * u_glow;
    if (cell.x >= 0 && cell.y >= 0 && cell.x < u_grid.x && cell.y < u_grid.y) {
        vec4 t = texelFetch(u_cells, cell, 0);
        int i = int(t.a * 255.0 + 0.5);
        vec2 in_ = px - vec2(cell) * u_cell;
        ivec2 a = ivec2(i & 15, i >> 4) * ivec2(u_cell) + ivec2(in_.x, u_cell.y - 1.0 - in_.y);
        c += t.rgb * texelFetch(u_atlas, a, 0).r;
    }
    o = vec4(min(c, 1.0), 1.0);
}`;

const VERT = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));  // the space first
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
const ASPECT = 1.66;
const BANDS = 64, AGO = 96;
const light = (c) => c.map((x) => (x / 255) ** 1.6);

let wordsImage = null;  // the banners' letters, loaded once
const words = () => (wordsImage ||= new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = no;
    im.src = new URL('./banners.png', import.meta.url).href;
}));

export const isArt = (name) => ART.some((p) => p.name === name);

export function createScreen(host, opts = {}) {
    const reduce = opts.reduceMotion;
    const canvas = document.createElement('canvas');
    canvas.className = 'term-canvas';
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return null;
    host.appendChild(canvas);
    const paper = /^#[0-9a-f]{6}$/i.test(opts.background || '') ? [1, 3, 5].map((i) => parseInt(opts.background.slice(i, i + 2), 16) / 255) : [0.02, 0.022, 0.035];

    // ---- programs, textures, buffers ---------------------------------------------------------------
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const vs = shader(gl.VERTEX_SHADER, VERT);
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    function link(src) {
        const p = gl.createProgram(), f = shader(gl.FRAGMENT_SHADER, src);
        gl.attachShader(p, vs); gl.attachShader(p, f);
        gl.bindAttribLocation(p, 0, 'a');
        gl.linkProgram(p);
        const u = {};
        return {
            p,
            // compiling can take a moment: waited for without holding up the page, where that's possible
            async ready() {
                if (parallel) while (!gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) await new Promise((ok) => setTimeout(ok, 16));
                if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p) || 'shader');
                const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
                for (let i = 0; i < n; i++) { const k = gl.getActiveUniform(p, i).name; u[k] = gl.getUniformLocation(p, k); }
                return this;
            },
            u,
            free() { gl.deleteProgram(p); gl.deleteShader(f); },
        };
    }
    const tex = (min, mag) => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
    };
    const T = {
        scene: tex(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR), cells: tex(gl.NEAREST, gl.NEAREST), atlas: tex(gl.NEAREST, gl.NEAREST),
        shapes: tex(gl.NEAREST, gl.NEAREST), words: tex(gl.LINEAR, gl.LINEAR), bands: tex(gl.LINEAR, gl.LINEAR),
    };
    const fbo = (t) => { const f = gl.createFramebuffer(); return { f, on() { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); } }; };
    const F = { scene: fbo(T.scene), cells: fbo(T.cells) };
    const cellsProg = link(CELLS), showProg = link(SHOW);
    const history = new Uint8Array(BANDS * AGO);
    gl.bindTexture(gl.TEXTURE_2D, T.bands);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, BANDS, AGO, 0, gl.RED, gl.UNSIGNED_BYTE, history);
    let haveWords = false;
    const loadWords = words().then((im) => {
        gl.bindTexture(gl.TEXTURE_2D, T.words);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, im);
        haveWords = true;
    }).catch(() => {});

    // ---- the characters: drawn once at the size they're shown, and what shape each one has ---------
    let W = 0, H = 0, dpr = 1, cw = 8, ch = 13, cols = 0, rows = 0;
    function atlas() {
        const c = document.createElement('canvas');
        c.width = cw * 16; c.height = ch * 6;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
        x.fillStyle = '#fff'; x.textBaseline = 'alphabetic'; x.textAlign = 'center';
        x.font = `600 ${(ch * 0.94).toFixed(1)}px ${FONT}`;
        const wide = x.measureText('M').width;
        x.font = `600 ${(ch * 0.94 * Math.min(1, (cw * 1.04) / wide)).toFixed(1)}px ${FONT}`;
        CHARS.forEach((s, i) => x.fillText(s, ((i & 15) + 0.5) * cw, (i >> 4) * ch + ch * 0.77));
        const px = x.getImageData(0, 0, c.width, c.height).data;
        const one = new Uint8Array(c.width * c.height);
        for (let i = 0; i < one.length; i++) one[i] = px[i * 4];
        gl.bindTexture(gl.TEXTURE_2D, T.atlas);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, c.width, c.height, 0, gl.RED, gl.UNSIGNED_BYTE, one);
        // six numbers each: how much ink is in the lower left, lower right, middle left … of its cell
        const shape = new Float32Array(CHARS.length * 6), most = new Float32Array(6);
        CHARS.forEach((_, i) => {
            const ox = (i & 15) * cw, oy = (i >> 4) * ch;
            for (let k = 0; k < 6; k++) {
                const x0 = (k & 1) * cw / 2, y0 = (2 - (k >> 1)) * ch / 3;
                let s = 0, n = 0;
                for (let y = Math.floor(y0); y < y0 + ch / 3; y++) for (let q = Math.floor(x0); q < x0 + cw / 2; q++) { s += one[(oy + y) * c.width + ox + q] || 0; n++; }
                shape[i * 6 + k] = s / n / 255;
                most[k] = Math.max(most[k], s / n / 255);
            }
        });
        const data = new Uint8Array(CHARS.length * 2 * 4);
        CHARS.forEach((_, i) => { for (let k = 0; k < 6; k++) data[(k < 4 ? i * 4 + k : (CHARS.length + i) * 4 + k - 4)] = Math.min(255, (shape[i * 6 + k] / most[k]) * 255); });
        gl.bindTexture(gl.TEXTURE_2D, T.shapes);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, CHARS.length, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
    function resize() {
        if (resize.done && (host.clientWidth < 40 || host.clientHeight < 40)) return;  // closed: it keeps its size
        const nw = Math.max(1, host.clientWidth), nh = Math.max(1, host.clientHeight), nd = Math.min(devicePixelRatio || 1, 2);
        if (nw === W && nh === H && nd === dpr && cols) return;
        W = nw; H = nh; dpr = nd;
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
        // whole pixels per character keep them sharp; about 100 across a small window, more in a big one
        const want = Math.min(7.6, Math.max(4, Math.sqrt(W * H) / 118));
        const was = cw;
        cw = Math.max(4, Math.round(want * dpr)); ch = Math.round(cw * ASPECT);
        cols = Math.max(1, Math.floor(canvas.width / cw)); rows = Math.max(1, Math.floor(canvas.height / ch));
        if (was !== cw || !resize.done) { atlas(); resize.done = true; }
        gl.bindTexture(gl.TEXTURE_2D, T.scene);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols * 2, rows * 3, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.bindTexture(gl.TEXTURE_2D, T.cells);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        report();
        if (prog) draw(performance.now(), 0);
    }

    // ---- dragging spins it; a click without a drag is a click --------------------------------------
    let spin = 0, spinVel = 0, press = null, dragging = false;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0, seen: 0 };
    canvas.addEventListener('pointerdown', (e) => {
        press = { x: e.clientX, y: e.clientY, lx: e.clientX, t: e.timeStamp };
        dragging = false;
        canvas.setPointerCapture(e.pointerId);
    });
    addEventListener('pointermove', (e) => {
        if (onScreen && prog && e.pointerType === 'mouse') {
            const r = canvas.getBoundingClientRect(), m = Math.min(r.width, r.height) / 2;
            mouse.tx = Math.max(-3, Math.min(3, (e.clientX - r.left - r.width / 2) / m));
            mouse.ty = Math.max(-3, Math.min(3, -(e.clientY - r.top - r.height / 2) / m));
            mouse.seen = performance.now();
        }
        if (!press) return;
        if (!dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) { dragging = true; canvas.classList.add('is-dragging'); }
        if (!dragging) return;
        const dx = e.clientX - press.lx, dt = Math.max(1, e.timeStamp - press.t);
        spin += dx * 0.012;
        spinVel = (dx * 0.012) / (dt / 1000);
        press.lx = e.clientX; press.t = e.timeStamp;
        wake();
    }, { passive: true });
    const release = (e, cancelled) => {
        if (!press) return;
        if (!dragging && !cancelled) opts.onClick?.(e);
        press = null; dragging = false;
        canvas.classList.remove('is-dragging');
    };
    canvas.addEventListener('pointerup', (e) => release(e, false));
    canvas.addEventListener('pointercancel', (e) => release(e, true));

    // ---- running one -------------------------------------------------------------------------------
    const audio = {}, sound = reader(), levels = new Float32Array(BANDS), pace = pacer(0.5);
    let prog = null, name = '', still = 4, began = 0, runId = 0, lastT = 0, into = 1, leaving = false, skip = false;
    async function run(what, { at = null } = {}) {  // at: start at that second
        const id = ++runId;
        if (!isArt(what)) throw new Error(`${what}: command not found`);
        const [mod] = await Promise.all([import(`./art/${what}.js`), cellsProg.ready(), showProg.ready(), loadWords]);
        if (id !== runId) return;
        const next = link(COMMON + mod.glsl);
        await next.ready();
        if (id !== runId) { next.free(); return; }
        prog?.free();
        prog = next; name = what; still = at ?? mod.still ?? 4;
        began = performance.now() - (at || 0) * 1000; lastT = 0; spin = spinVel = 0; into = 0; leaving = false;
        canvas.classList.remove('is-off');
        report();
        wake();
    }
    function stop() { runId++; leaving = true; name = ''; if (reduce?.matches) canvas.classList.add('is-off'); wake(); }
    const preload = (what) => { if (isArt(what)) import(`./art/${what}.js`).catch(() => {}); };

    // ---- one frame ---------------------------------------------------------------------------------
    const quad = () => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const bind = (unit, t, loc) => { if (loc === undefined) return; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); };
    function draw(now, dt) {
        if (!prog || !cols) return;
        const quiet = !!reduce?.matches;
        if (!dragging && spinVel) { spin += spinVel * dt; spinVel *= Math.exp(-dt * 2.2); if (Math.abs(spinVel) < 0.01) spinVel = 0; }
        into = quiet ? 1 : leaving ? Math.max(0, into - dt * 5) : Math.min(1, into + dt * 0.95);
        sound.update({ audio, now: now / 1000, dt, reduce: quiet });
        sound.bands(levels);
        // the newest row goes in at the top of the sound's memory, the others move down
        history.copyWithin(0, BANDS);
        for (let i = 0; i < BANDS; i++) history[(AGO - 1) * BANDS + i] = Math.min(255, levels[i] * 255);
        // the pointer, followed softly; left alone for a while, it looks about by itself
        const idle = now - mouse.seen > 4000;
        const tx = idle ? Math.sin(now / 2300) * 0.8 : mouse.tx, ty = idle ? Math.sin(now / 3100 + 1) * 0.35 : mouse.ty;
        const k = 1 - Math.exp(-dt * 6);
        mouse.x += (tx - mouse.x) * k; mouse.y += (ty - mouse.y) * k;

        gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
        gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, T.bands);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BANDS, AGO, gl.RED, gl.UNSIGNED_BYTE, history);
        F.scene.on();
        gl.viewport(0, 0, cols * 2, rows * 3);
        gl.useProgram(prog.p);
        const u = prog.u;
        gl.uniform2f(u.u_res, cols * 2, rows * 3);
        gl.uniform2f(u.u_size, cols * cw / dpr, rows * ch / dpr);
        gl.uniform1f(u.u_time, quiet ? still : (now - began) / 1000);
        gl.uniform1f(u.u_spin, spin); gl.uniform1f(u.u_wide, (cols * cw) / (rows * ch));
        gl.uniform2f(u.u_mouse, quiet ? 0 : mouse.x, quiet ? 0 : mouse.y);
        gl.uniform1f(u.u_bass, sound.bass); gl.uniform1f(u.u_mid, sound.mid); gl.uniform1f(u.u_high, sound.high);
        gl.uniform1f(u.u_beat, quiet ? 0 : sound.beat); gl.uniform1f(u.u_live, sound.live);
        gl.uniform3fv(u.u_c1, light(sound.colour(0.08))); gl.uniform3fv(u.u_c2, light(sound.colour(0.5))); gl.uniform3fv(u.u_c3, light(sound.colour(0.92)));
        bind(4, T.words, u.u_words); bind(5, T.bands, u.u_bands);
        quad();
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.scene); gl.generateMipmap(gl.TEXTURE_2D);

        F.cells.on();
        gl.viewport(0, 0, cols, rows);
        gl.useProgram(cellsProg.p);
        bind(0, T.scene, cellsProg.u.u_scene); bind(1, T.shapes, cellsProg.u.u_shapes);
        gl.uniform2f(cellsProg.u.u_grid, cols, rows);
        gl.uniform1f(cellsProg.u.u_in, into); gl.uniform1f(cellsProg.u.u_clock, now / 1000);
        gl.uniform1i(cellsProg.u.u_n, CHARS.length);
        quad();

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(showProg.p);
        const s = showProg.u;
        bind(0, T.scene, s.u_scene); bind(1, T.cells, s.u_cells); bind(2, T.atlas, s.u_atlas);
        gl.uniform2f(s.u_cell, cw, ch); gl.uniform2i(s.u_grid, cols, rows);
        gl.uniform2f(s.u_at, Math.floor((canvas.width - cols * cw) / 2), Math.floor((canvas.height - rows * ch) / 2));
        gl.uniform3fv(s.u_paper, paper);
        gl.uniform1f(s.u_glow, into);
        quad();
    }

    function report() { opts.onStatus?.({ program: name, cols, rows }); }

    // ---- the loop: only while there's something to show, it's on screen and the tab is visible -----
    let raf = 0, onScreen = false;
    function loop(now) {
        raf = 0;
        if (!prog || !onScreen || document.hidden || canvas.hidden) return;
        const ms = lastT ? now - lastT : 16;
        // a card that can't keep up draws every other frame
        if (pace.frame(ms)) skip = pace.q < 0.99;
        if (!skip || ms > 24 || !lastT) { draw(now, Math.min(0.05, ms / 1000)); lastT = now; }
        if (leaving && into <= 0) { canvas.classList.add('is-off'); prog.free(); prog = null; leaving = false; return; }
        if (reduce?.matches && !dragging && !spinVel) return;
        raf = requestAnimationFrame(loop);
    }
    function wake() { if (!raf && prog) { lastT = 0; raf = requestAnimationFrame(loop); } }
    new ResizeObserver(resize).observe(host);
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) wake(); }).observe(host);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    reduce?.addEventListener?.('change', wake);
    canvas.addEventListener('webglcontextlost', () => { prog = null; });
    resize();

    return {
        run, stop, preload, canvas,
        get program() { return name; },
        setAudio(a) { Object.assign(audio, a); wake(); },
    };
}
