// The worlds behind the page, one per theme (cyber has its own, in cyber.js):
//
//   orbit    a ringed planet; scrolling carries you over the rings to its night side
//   abyss    the deep sea: light from above, jellyfish; it gets darker the further down the page
//   rain     a window at night, drops running down it, the city's lights behind
//   dunes    a desert in the low sun, sand blowing off the crests
//   clouds   above the clouds on a clear morning, with balloons
//   mercury  a sea of liquid metal in a white studio
//   paper    layers of cut paper with soft shadows
//
//   import { createBackdrop } from './bg.js';
//   const bg = createBackdrop({ audio, reduceMotion });   // audio: what the terminal gets too
//   bg.theme('orbit');                                    // or any other theme: then it rests
//
// Each is a fragment shader (worlds/<name>.js) on one canvas fixed behind the page: `vec3 world(vec2 p)`,
// p from -1 to 1 up the screen's height, y up; everything in COMMON is there for it. It says at which
// part of the screen's resolution it's drawn (soft ones low), and that goes down further on a machine
// that can't keep up (term/pace.js). They move with the page and with the music, and take some of
// their colours from the cover. With reduced motion they stand still.

import { reader } from './term/audio.js';
import { pacer } from './term/pace.js';

const COMMON = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_time, u_bass, u_mid, u_high, u_beat, u_live, u_scroll, u_wide;
uniform vec3 u_c1, u_c2, u_c3;   // the cover's colours
out vec4 o;
#define PI 3.14159265
#define TAU 6.2831853
float sat(float x) { return clamp(x, 0.0, 1.0); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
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
float fbm(vec2 p) { float s = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 4; i++) { s += a * noise(p); p = m * p; a *= 0.5; } return s; }
float smin(float a, float b, float k) { float h = sat(0.5 + 0.5 * (b - a) / k); return mix(b, a, h) - k * h * (1.0 - h); }
vec3 vivid(vec3 c, float s) { return clamp(mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, s), 0.0, 1.0); }
vec3 ray(vec2 p, vec3 eye, vec3 at, float zoom) {
    vec3 f = normalize(at - eye), r = normalize(cross(f, vec3(0, 1, 0)));
    return normalize(p.x * r + p.y * cross(r, f) + zoom * f);
}
vec3 world(vec2 p);
void main() {
    vec2 p = (gl_FragCoord.xy / u_res - 0.5) * 2.0; p.x *= u_wide;
    o = vec4(clamp(world(p), 0.0, 1.0) + (hash(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
}
`;

export const WORLDS = ['orbit', 'abyss', 'rain', 'dunes', 'clouds', 'mercury', 'paper'];

export function createBackdrop({ audio, reduceMotion }) {
    const root = document.documentElement;
    const canvas = document.createElement('canvas');
    canvas.className = 'backdrop';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    if (!gl) return null;
    document.body.prepend(canvas);
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const programs = new Map();
    const program = (name) => {
        if (!programs.has(name)) programs.set(name, make(name).catch((e) => { console.warn('backdrop', name, e.message); return null; }));
        return programs.get(name);
    };
    async function make(name) {
        const mod = await import(`./worlds/${name}.js`);
        const p = gl.createProgram();
        const add = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; };
        add(gl.VERTEX_SHADER, '#version 300 es\nin vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }');
        const f = add(gl.FRAGMENT_SHADER, COMMON + mod.glsl);
        gl.bindAttribLocation(p, 0, 'a');
        gl.linkProgram(p);
        // waited for without holding up the page, where the browser can tell
        if (parallel) while (!gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) await new Promise((ok) => setTimeout(ok, 16));
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p));
        const u = {};
        for (const k of ['u_res', 'u_wide', 'u_time', 'u_bass', 'u_mid', 'u_high', 'u_beat', 'u_live', 'u_scroll', 'u_c1', 'u_c2', 'u_c3']) u[k] = gl.getUniformLocation(p, k);
        return { p, u, scale: mod.scale || 0.6 };
    }

    const sound = reader(), pace = pacer(0.45);
    let wanted = null, current = null, raf = 0, last = 0, clock = 40, depth = 0, depthTo = 0;

    function draw(now, dt) {
        sound.update({ audio, now: now / 1000, dt, reduce: false });
        const still = reduceMotion.matches;
        if (!still) clock += dt;
        const s = Math.min(1.5, devicePixelRatio || 1) * current.scale * pace.q;
        const w = Math.max(2, Math.round(innerWidth * s)), h = Math.max(2, Math.round(innerHeight * s));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        gl.viewport(0, 0, w, h);
        gl.useProgram(current.p);
        const u = current.u, c = (k) => sound.colour(k).map((x) => x / 255);
        depth += (depthTo - depth) * (1 - Math.exp(-dt / 0.09));
        gl.uniform2f(u.u_res, w, h); gl.uniform1f(u.u_wide, innerWidth / innerHeight);
        gl.uniform1f(u.u_time, clock); gl.uniform1f(u.u_scroll, still ? 0 : depth);
        gl.uniform1f(u.u_bass, sound.bass); gl.uniform1f(u.u_mid, sound.mid); gl.uniform1f(u.u_high, sound.high);
        gl.uniform1f(u.u_beat, still ? 0 : sound.beat); gl.uniform1f(u.u_live, sound.live);
        gl.uniform3fv(u.u_c1, c(0.1)); gl.uniform3fv(u.u_c2, c(0.5)); gl.uniform3fv(u.u_c3, c(0.9));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function loop(now) {
        raf = 0;
        if (!current || document.hidden) return;
        const ms = last ? now - last : 16;
        pace.frame(ms);
        last = now;
        draw(now, Math.min(0.05, ms / 1000));
        // still: a frame now and then is enough (the colours follow the cover)
        if (reduceMotion.matches) { setTimeout(() => { if (!raf) raf = requestAnimationFrame(loop); }, 500); return; }
        raf = requestAnimationFrame(loop);
    }
    function start() { if (!raf && current) { last = 0; pace.restart(); raf = requestAnimationFrame(loop); } }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    addEventListener('resize', () => { if (current) draw(performance.now(), 0); });

    return {
        // how far down the page is, in screens
        scroll({ px }) { depthTo = px / Math.max(1, innerHeight); },
        // has a world ready, so showing it takes no time
        async prepare(name) { if (WORLDS.includes(name)) await program(name); },
        async theme(name) {
            const next = WORLDS.includes(name) ? name : null;
            if (next === wanted) return;
            wanted = next;
            if (!next) { current = null; stop(); root.classList.remove('fx-on'); return; }
            const p = await program(next);
            if (wanted !== next) return;
            current = p;
            if (!p) { stop(); root.classList.remove('fx-on'); return; }
            depth = depthTo;
            draw(performance.now(), 0);
            root.classList.add('fx-on');
            start();
        },
    };
}
