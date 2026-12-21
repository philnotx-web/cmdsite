// The cyber theme's backdrop: a record the size of a city.
//
//   import { createCyber } from './cyber.js';
//   const world = createCyber({ audio, reduceMotion });  // audio: what the terminal gets too
//   world.theme('cyber');                                 // any other theme: then it rests
//   world.scroll({ dive, rise, px });                     // where the page is scrolled to
//
// Real geometry, in plain WebGL2 (no three.js, so it's here at once). Rings of machined blocks
// stand where a record has its grooves, light runs along the streets between them, and a tone arm
// as long as a bridge reads the groove of the song that's on. Scrolling flies the camera:
//
//   the top of the page   low over the rim, looking across the city to the spindle in the middle
//   dive  0 → 1           down into the wide gap between two songs, and along it as px goes on
//   rise  0 → 1           up and out, until the whole thing turns out to be a record, with the
//                         current cover as its label
//
// The music moves it: every ring stands for a band of the spectrum and its blocks grow with it, a
// kick sends a wave of light outwards. The lights take the cover's colours.
//
// To stay light on the graphics card it draws about 40,000 triangles in ten calls, at most sixty
// times a second, at a resolution that comes down by itself when frames get slow. It stops when the
// page is hidden or the big terminal covers it. With reduced motion it stands still.

import { reader } from './term/audio.js';
import { pacer } from './term/pace.js';

const TAU = Math.PI * 2;
const LABEL = 10, FIRST = 13, RIM = 61.5;  // the record: label, first ring, edge
const TRENCH = 35, TRENCH_W = 3.6;         // the gap the camera flies through
const BANDS = 16;
const PIVOT = [57, -46], ARM = 66;         // the tone arm: where it stands, how long it is
const BG = [0.016, 0.022, 0.036];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// ---- shaders -------------------------------------------------------------------------------------

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform mat4 u_vp;
uniform vec3 u_eye, u_c1, u_c2, u_c3;
uniform vec2 u_res, u_head;
uniform float u_time, u_spin, u_beat, u_live, u_wave, u_headR, u_left, u_expo, u_near;
const vec3 BG = vec3(${BG.join(', ')});
const vec3 ICE = vec3(0.50, 0.80, 1.0);
`;

const COMMON = `
out vec4 o_col;
uniform sampler2D u_streets;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 pick(float s) { return s < 0.45 ? u_c1 : s < 0.8 ? u_c2 : u_c3; }
// the lights running along a street: a white-hot head and a long tail. s: its radius, half width, speed, seed
float comet(vec4 s, float th) {
    float n = s.y > 1.0 ? 7.0 : 1.0 + floor(s.w * 3.0);
    float k = fract((th / 6.28318 + s.w * 7.13 - u_time * s.z) * n);
    return pow(k, s.y > 1.0 ? 4.0 : 9.0) * smoothstep(1.0, s.y > 1.0 ? 0.965 : 0.992, k);
}
// how much of the far haze is in front of this
vec3 haze(vec3 col, vec3 w) {
    float d = length(u_eye - w);
    float f = 1.0 - exp(-pow(d * u_near, 1.7));
    float c = exp(-length(w.xz) * 0.05);
    vec3 fog = BG * 1.5 + mix(u_c1, ICE, 0.25) * 0.15 * c * exp(-w.y * 0.05) + ICE * 0.014;
    return mix(col, fog, f);
}
vec4 finish(vec3 col) {
    vec2 q = gl_FragCoord.xy / u_res;
    col *= u_expo * mix(1.0, 0.34, u_left * smoothstep(0.66, 0.34, q.x));   // calmer under the words
    vec2 v = q - 0.5;
    col *= 1.0 - 0.55 * dot(v, v);
    col = (1.0 - exp(-col * 1.25)) * 0.92;
    col += (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) / 200.0;           // against banding
    return vec4(col, 1.0);
}
`;

// the blocks: one box, drawn once for each of them
const BLOCK_V = `${HEAD}
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_nor;
layout(location = 2) in vec4 i_a;   // on the disc: radius, angle, foot, seed. on the arm: x, z, foot, seed
layout(location = 3) in vec4 i_b;   // width, height, length, how much it moves with the music
uniform float u_bands[${BANDS}];
uniform vec4 u_arm;                 // on the arm: pivot x, z, cos and sin of its angle; w > 2: the disc
out vec3 v_w, v_n, v_l;
flat out vec3 v_nl, v_size;
flat out float v_seed;
void main() {
    vec3 size = i_b.xyz;
    float foot = i_a.z;
    if (i_b.w > 0.0) {
        float k = clamp((i_a.x - ${FIRST}.0) / ${(RIM - FIRST).toFixed(1)}, 0.0, 0.999) * ${BANDS - 1}.0;
        int j = int(k);
        float b = mix(u_bands[${BANDS - 1} - j], u_bands[max(0, ${BANDS - 2} - j)], fract(k));
        float grow = 1.0 + b * i_b.w;
        size.y *= grow; foot *= grow;
    }
    vec3 p = a_pos * size;
    float tuck = min(0.07, 0.2 * min(size.x, size.z)) * a_pos.y;    // narrower at the top, as if milled
    p.x -= sign(a_pos.x) * tuck; p.z -= sign(a_pos.z) * tuck;
    vec2 ax, az, at;
    if (u_arm.w > 2.0) {
        float th = i_a.y + u_spin;
        ax = vec2(cos(th), sin(th)); az = vec2(-ax.y, ax.x); at = ax * i_a.x;
    } else {
        ax = u_arm.zw; az = vec2(-ax.y, ax.x); at = u_arm.xy + ax * i_a.x + az * i_a.y;
    }
    vec2 xz = at + ax * p.x + az * p.z;
    v_w = vec3(xz.x, p.y + foot, xz.y);
    v_n = vec3(ax.x * a_nor.x + az.x * a_nor.z, a_nor.y, ax.y * a_nor.x + az.y * a_nor.z);
    v_l = p; v_nl = a_nor; v_size = size; v_seed = i_a.w;
    gl_Position = u_vp * vec4(v_w, 1.0);
}`;
const BLOCK_F = `${HEAD}${COMMON}
in vec3 v_w, v_n, v_l;
flat in vec3 v_nl, v_size;
flat in float v_seed;
uniform float u_onArm, u_bass_;
void main() {
    vec3 N = normalize(v_n), E = u_eye - v_w;
    float dist = length(E), r = length(v_w.xz);
    vec3 V = E / dist;
    // where on the face, and how big the face is
    vec2 uv, half_;
    float up = step(0.5, v_nl.y);
    if (up > 0.5) { uv = v_l.xz; half_ = v_size.xz * 0.5 - 0.07; }
    else { uv = vec2(abs(v_nl.x) > 0.5 ? v_l.z : v_l.x, v_l.y - v_size.y * 0.5); half_ = vec2((abs(v_nl.x) > 0.5 ? v_size.z : v_size.x) * 0.5, v_size.y * 0.5); }
    vec2 de2 = half_ - abs(uv);
    float px = max(length(fwidth(uv)) * 0.7, 1e-4);
    float de = up > 0.5 ? min(de2.x, de2.y) : (uv.y > 0.0 ? min(de2.x, de2.y) : de2.x);
    float fine = clamp(0.055 / px, 0.0, 1.0);              // details fade before they'd flicker

    // milled metal: each block its own shade and finish, a chamfer all round, a seam inside it
    float kind = fract(v_seed * 13.0);
    float shade = mix(0.3, 1.0, hash(vec2(v_seed, 3.1)));
    vec3 base = mix(vec3(0.026, 0.034, 0.048), vec3(0.105, 0.122, 0.15), shade);
    float rough = mix(14.0, 110.0, hash(vec2(v_seed, 9.7)));
    vec3 T = up > 0.5 ? vec3(0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), N));
    vec3 X = normalize(vec3(v_w.x, 0.0, v_w.z));              // outwards from the middle
    float bev = smoothstep(0.075, 0.0, de);
    vec3 lean = up > 0.5 ? (de2.x < de2.y ? X * sign(uv.x) : cross(X, vec3(0.0, -1.0, 0.0)) * sign(uv.y)) : (de2.y < de2.x && uv.y > 0.0 ? vec3(0.0, 1.0, 0.0) : T * sign(dot(T, X) == 0.0 ? uv.x : uv.x));
    N = normalize(N + lean * bev * 0.9);
    float seam = smoothstep(px, 0.0, abs(de - 0.17) - 0.012) * step(0.45, min(v_size.x, v_size.z)) * fine;
    base *= 1.0 - 0.7 * seam;
    float led = 0.0, rib = 0.0;
    if (up > 0.5) {
        if (kind > 0.52 && de > 0.22) {                       // a heat sink
            rib = cos(uv.y * 26.0);
            N = normalize(N + cross(X, vec3(0.0, -1.0, 0.0)) * rib * 0.55 * fine);
            base *= mix(1.0, 0.35 + 0.65 * smoothstep(-0.6, 0.5, -sin(uv.y * 26.0)), fine);
        } else if (de > 0.05) {                               // a screw in each corner
            vec2 s = half_ - abs(uv) - 0.3;
            base *= 1.0 - 0.75 * smoothstep(0.055 + px, 0.055, length(s)) * fine * step(1.2, min(v_size.x, v_size.z));
        }
    } else if (u_onArm < 0.5) {
        if (kind > 0.45) {                                    // fins down the sides
            float q = uv.x * 21.0;
            float in_ = step(0.24, de);
            N = normalize(N + T * cos(q) * 0.6 * fine * in_);
            base *= mix(1.0, 0.30 + 0.7 * smoothstep(-0.7, 0.4, -sin(q)), fine * in_);
        } else if (v_size.y > 0.8) {                          // or a row of lamps under the edge
            vec2 g = vec2(uv.x / 0.17, (half_.y - uv.y - 0.36) / 0.17);
            float f = length(fract(g) - 0.5), row = step(0.0, g.y) * step(g.y, 1.0) * step(0.26, de2.x);
            float c = floor(g.x);
            float lit = step(0.45, hash(vec2(c, v_seed * 17.0))) * (0.35 + 0.65 * step(0.35, fract(u_time * (0.2 + 0.5 * hash(vec2(c, v_seed))) + hash(vec2(v_seed, c)))));
            led = row * lit * mix(0.16, smoothstep(0.30, 0.16, f), clamp(0.05 / px, 0.0, 1.0));
        }
    }
    // the light in the middle, a cold key from behind, and the room in the metal
    vec3 L = vec3(0.0, 11.0, 0.0) - v_w;
    float ld = length(L); L /= ld;
    float fall = 1.0 / (1.0 + ld * ld * 0.0014);
    vec3 H = normalize(L + V);
    vec3 mid = mix(u_c1, vec3(1.0), 0.3);
    vec3 col = base * mid * max(dot(N, L), 0.0) * fall * 3.4;
    col += mid * pow(max(dot(N, H), 0.0), rough) * fall * (0.4 + 1.1 * shade) * 0.8;
    vec3 K = normalize(vec3(-0.55, 0.55, -0.62));
    col += base * ICE * max(dot(N, K), 0.0) * 1.7;
    col += ICE * pow(max(dot(N, normalize(K + V)), 0.0), rough * 0.5) * 0.34 * shade;
    vec3 R = reflect(-V, N);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    col += ICE * (0.05 + 0.5 * fres) * exp(-abs(R.y - 0.08) * 6.0) * 0.45 * shade;
    col += base * vec3(0.11, 0.15, 0.22);

    // edges catch the light: faintly always, brightly where a kick's wave passes; a few are strips of light
    float edge = smoothstep(px * 1.6, 0.0, de - 0.014) * fine;
    float wave = exp(-pow((r - u_wave) * 0.32, 2.0)) * u_beat;
    vec3 tint = pick(fract(v_seed * 5.0));
    float strip = step(0.93, fract(v_seed * 41.0)) * up;
    col += edge * (ICE * 0.10 * shade + tint * (0.04 + 1.5 * wave)) + tint * strip * smoothstep(0.05 + px, 0.05, abs(de - 0.17)) * (0.75 + 0.6 * u_live * u_beat);
    col += led * mix(ICE, tint, 0.65) * 1.5;
    // the street below lights the wall
    if (up < 0.5 && u_onArm < 0.5) {
        float s = r + dot(normalize(v_n).xz, v_w.xz / r) * 0.55;
        vec4 st = texelFetch(u_streets, ivec2(int(s / 64.0 * 512.0), 0), 0);
        float th = atan(v_w.z, v_w.x) - u_spin, has = step(0.01, st.y), wide = step(1.0, st.y);
        vec3 c = pick(fract(st.w * 9.0));
        float go = comet(st, th) * has;
        col += c * go * exp(-v_w.y * mix(1.25, 0.55, wide)) * mix(0.8, 0.55, wide) * (0.6 + 0.4 * max(-sin(uv.x * 21.0) * step(0.45, kind), 0.0)) * (1.0 + 0.8 * u_live * u_beat);
        col += c * has * wide * exp(-v_w.y * 2.6) * 0.10;     // and always a little, along the wide gaps
    }
    // a gate over the gap: its beam a tube of light
    if (u_onArm < 0.5 && v_seed > 1.0) col = col * 0.8 + u_c2 * smoothstep(0.5, 0.0, abs(uv.y / half_.y)) * (1.0 - up) * step(v_size.y, 0.5) * (0.55 + 0.9 * u_bass_ + 0.8 * wave);
    // a lamp on the roof of the odd block
    if (up > 0.5 && fract(v_seed * 29.0) > 0.93) {
        float d = length(uv);
        col += tint * smoothstep(0.09 + px, 0.09, d) * (0.6 + 0.4 * sin(u_time * 2.0 + v_seed * 90.0)) * 1.6;
    }
    // the groove being read, lit by the pickup
    vec2 hd = v_w.xz - u_head;
    col += (u_onArm > 0.5 ? 0.25 : 1.0) * mix(u_c2, vec3(1.0), 0.3) * exp(-dot(hd, hd) * 0.02) * (0.10 + 0.25 * max(dot(N, normalize(vec3(-hd.x, 2.0, -hd.y))), 0.0)) * 1.5;
    o_col = finish(haze(col, v_w));
}`;

// the ground between them: the streets and what runs along them, the label, the edge
const FLOOR_V = `${HEAD}
layout(location = 0) in vec3 a_pos;
out vec3 v_w;
void main() { v_w = a_pos; gl_Position = u_vp * vec4(a_pos, 1.0); }`;
const FLOOR_F = `${HEAD}${COMMON}
in vec3 v_w;
uniform sampler2D u_cover;
uniform float u_hasCover;
void main() {
    float r = length(v_w.xz);
    if (r > ${RIM.toFixed(1)}) discard;
    float a = atan(v_w.z, v_w.x) - u_spin;
    vec3 V = normalize(u_eye - v_w);
    float px = fwidth(r);
    vec3 col = vec3(0.010, 0.013, 0.020);
    // a wet shine towards the middle
    vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
    vec3 L = normalize(vec3(0.0, 9.0, 0.0) - v_w);
    col += mix(u_c1, vec3(1.0), 0.2) * pow(max(dot(R, L), 0.0), 14.0) * 0.30 / (1.0 + r * 0.02);
    if (r > ${LABEL.toFixed(1)}) {
        vec4 s = texelFetch(u_streets, ivec2(int(r / 64.0 * 512.0), 0), 0);
        if (s.y > 0.0) {
            float d = abs(r - s.x), wide = step(1.0, s.y);
            float line = smoothstep(0.05 + px, 0.05, d) * clamp(0.08 / px, 0.15, 1.0);
            float glow = exp(-d * mix(7.0, 2.2, wide));
            float go = comet(s, a + d * 0.012 * wide);          // rounded at the front
            vec3 tint = pick(fract(s.w * 9.0));
            col += ICE * line * mix(0.05, 0.16, wide);
            col += tint * go * (line * 2.2 + glow * 0.75) + vec3(1.0) * pow(go, 4.0) * line * 1.6;
            // the wide gap is a board: a bundle of conductors along it, crossing over now and then, and vias
            if (wide > 0.5) {
                float seg = floor(a * 14.0 / 6.28318 * 3.0), along = fract(a * 14.0 / 6.28318 * 3.0);
                float x = (r - s.x) / s.y;
                float shift = mix(hash(vec2(seg, 2.0)), hash(vec2(seg + 1.0, 2.0)), smoothstep(0.42, 0.58, along)) * 0.16;
                float q = (abs(x) + shift) * 9.0, lane = floor(q);
                float on = step(2.2, q) * step(abs(x), 0.80) * step(0.25, hash(vec2(lane, sign(x))));
                float w = fwidth(q);
                float wire = smoothstep(0.10 + w, 0.10, abs(fract(q) - 0.5)) * on * clamp(0.5 / w, 0.0, 1.0);
                float run = pow(fract(a * (2.0 + lane) + lane * 0.37 - u_time * (0.05 + 0.03 * lane)), 24.0);
                col += ICE * wire * 0.10 + tint * wire * run * 1.3;
                vec2 v = vec2((fract(a * 90.0) - 0.5) / 90.0 * r, (fract(q) - 0.5) / 9.0 * s.y);
                float via = step(0.80, hash(vec2(floor(a * 90.0), lane + sign(x) * 9.0))) * on;
                float vd = length(v), vp_ = max(px, 0.004);
                col += ICE * via * smoothstep(0.075 + vp_, 0.075, vd) * smoothstep(0.035, 0.035 + vp_, vd) * 0.35 * clamp(0.05 / px, 0.0, 1.0);
                float kerb = smoothstep(0.035 + px, 0.035, abs(abs(x) - 0.88) * s.y) * clamp(0.08 / px, 0.0, 1.0);
                col += tint * kerb * (0.45 + 0.8 * u_beat * u_live);
            }
        }
        // the ring that's playing
        float hr = abs(r - u_headR);
        col += mix(u_c2, vec3(1.0), 0.35) * (exp(-hr * 3.0) * 0.22 + smoothstep(0.07 + px, 0.07, hr) * 0.5);
        col += mix(u_c2, vec3(1.0), 0.5) * exp(-length(v_w.xz - u_head) * 0.55) * 1.1;
        float wave = exp(-pow((r - u_wave) * 0.4, 2.0)) * u_beat;
        col += u_c1 * wave * 0.30;
    } else {
        // the label: the cover, turning with the record
        vec2 uv = vec2(cos(a), sin(a)) * r / ${(LABEL * 2).toFixed(1)} + 0.5;
        vec3 art = mix(u_c1 * 0.4, texture(u_cover, uv).rgb, u_hasCover);
        art *= art;
        col = art * 0.85 + col * 0.3;
        col *= smoothstep(${LABEL.toFixed(1)}, ${(LABEL - 0.2).toFixed(1)}, r);
        col += ICE * smoothstep(0.12 + px, 0.1, abs(r - ${(LABEL - 0.12).toFixed(2)})) * 0.4;
        col = mix(col, vec3(0.0), smoothstep(0.62, 0.55, r));
    }
    col += ICE * smoothstep(0.5, 0.0, ${RIM.toFixed(1)} - r) * 0.18;
    o_col = finish(haze(col, v_w));
}`;

// the sky: dark, a little light over the middle
const SKY_V = `${HEAD}
layout(location = 0) in vec3 a_pos;
uniform mat4 u_inv;
out vec3 v_d;
void main() {
    vec2 p = a_pos.xz;
    vec4 a = u_inv * vec4(p, 1.0, 1.0);
    v_d = a.xyz / a.w - u_eye;
    gl_Position = vec4(p, 0.9999, 1.0);
}`;
const SKY_F = `${HEAD}${COMMON}
in vec3 v_d;
void main() {
    vec3 d = normalize(v_d);
    vec3 c = normalize(vec3(0.0, 6.0, 0.0) - u_eye);
    float g = max(dot(d, c), 0.0);
    vec3 col = BG * (1.0 - 0.45 * clamp(d.y * 2.0, 0.0, 1.0));
    col += u_c1 * 0.10 * pow(g, 14.0) + ICE * 0.02 * exp(-abs(d.y) * 9.0);
    o_col = finish(col);
}`;

// glows: soft quads that add light. The beam over the spindle, the pickup's laser, dust in the air
const GLOW_V = `${HEAD}
layout(location = 0) in vec3 a_pos;
layout(location = 2) in vec4 i_a;   // where, and what kind: 0 dust, 1 a beam standing up
layout(location = 3) in vec4 i_b;   // width, height, brightness, colour
uniform vec3 u_right, u_upv;
out vec2 v_q;
flat out vec4 v_k;
void main() {
    vec2 q = a_pos.xz * 2.0;
    vec3 c = i_a.xyz, w;
    if (i_a.w > 0.5) {
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), u_eye - c));
        w = c + side * q.x * i_b.x + vec3(0.0, (q.y * 0.5 + 0.5) * i_b.y, 0.0);
    } else {
        c.y += sin(u_time * 0.2 + i_b.w * 40.0) * 1.2;
        c.xz += vec2(sin(u_time * 0.11 + i_b.w * 90.0), cos(u_time * 0.13 + i_b.w * 70.0)) * 1.5;
        w = c + (u_right * q.x + u_upv * q.y) * i_b.x;
    }
    v_q = q;
    v_k = vec4(i_a.w, i_b.z, i_b.w, length(u_eye - w));
    gl_Position = u_vp * vec4(w, 1.0);
}`;
const GLOW_F = `${HEAD}${COMMON}
in vec2 v_q;
flat in vec4 v_k;
void main() {
    vec3 tint = v_k.z < 0.0 ? mix(u_c1, vec3(1.0), 0.35) : pick(v_k.z);
    float a;
    if (v_k.x > 0.5) {
        float up = v_q.y * 0.5 + 0.5;
        float x = v_q.x * v_q.x;
        a = (exp(-x * 90.0) * 1.1 + exp(-x * 7.0) * 0.20) * pow(1.0 - up, 1.6) * smoothstep(1.0, 0.7, abs(v_q.x));
    } else a = exp(-dot(v_q, v_q) * 5.0) * exp(-v_k.w * 0.02) * smoothstep(1.0, 5.0, v_k.w);
    vec2 q = gl_FragCoord.xy / u_res;
    a *= v_k.y * u_expo * mix(1.0, 0.34, u_left * smoothstep(0.66, 0.34, q.x));
    o_col = vec4(tint * a, 0.0);
}`;

// ---- the city ------------------------------------------------------------------------------------

function random(seed) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// rings of blocks from the label out to the rim, streets between them, wide gaps between the songs
function buildCity() {
    const rnd = random(9);
    const blocks = [];
    const streets = [];
    const block = (r, th, foot, w, h, l, moves) => blocks.push(r, th, foot, rnd(), w, h, l, moves);
    const gaps = [[TRENCH, TRENCH_W], [22.5, 2], [49.5, 2.2]];
    let r = FIRST;
    while (r < RIM - 1.2) {
        const gap = gaps.find(([at, w]) => r < at + w / 2 && r > at - w / 2 - 1.1);
        if (gap) {
            streets.push([gap[0], gap[1] / 2, 0.016 + rnd() * 0.012, rnd()]);
            r = gap[0] + gap[1] / 2;
            gaps.splice(gaps.indexOf(gap), 1);
            continue;
        }
        let w = 0.8 + rnd() * 1.5;
        const next = gaps.reduce((m, [at, gw]) => (at - gw / 2 > r ? Math.min(m, at - gw / 2) : m), RIM - 0.6);
        if (r + w > next - 0.5) w = next - r;
        const at = r + w / 2;
        // the skyline: lower towards the middle, taller along the wide gaps
        const wall = Math.min(Math.abs(at - TRENCH - TRENCH_W / 2), Math.abs(at - TRENCH + TRENCH_W / 2)) < 2.4 ? 1.7 : 1;
        const tall = mix(0.5, 1.15, rnd()) * mix(0.55, 1, smooth(FIRST, 30, at)) * wall * mix(1, 0.5, smooth(54, RIM, at));
        let th = rnd() * 0.2;
        const end = th + TAU;
        while (th < end - 0.4 / at) {
            const l = Math.min((end - th) * at, 0.7 + rnd() * rnd() * 5.2);
            if (rnd() > 0.05) {
                const h = tall * (0.45 + rnd() * rnd() * 2.6);
                const mid = th + l / at / 2;
                const len = Math.max(0.2, l - 0.09);
                block(at, mid, 0, w, h, len, 1.7);
                // something on the roof: a smaller block, now and then a mast
                if (len > 1.1 && w > 0.9 && rnd() > 0.45) block(at + (rnd() - 0.5) * w * 0.3, mid + ((rnd() - 0.5) * len * 0.4) / at, h, w * (0.3 + rnd() * 0.3), 0.15 + rnd() * 0.5, len * (0.2 + rnd() * 0.35), 1.7);
                if (rnd() > 0.965) block(at, mid, h, 0.09, 1.2 + rnd() * 2, 0.09, 1.7);
            }
            th += l / at;
        }
        r += w;
        if (r < next - 0.9) {
            const g = 0.42 + rnd() * 0.4;
            streets.push([r + g / 2, g / 2, (0.006 + rnd() * 0.03) * (30 / (r + 6)), rnd()]);
            r += g;
        }
    }
    // gates over the gap the camera flies through: two posts and a beam of light (their seed is over 1)
    const N = 20, top = 5.4;
    for (let i = 0; i < N; i++) {
        const th = (i / N) * TAU;
        for (const side of [-1, 1]) blocks.push(TRENCH + side * (TRENCH_W / 2 + 0.15), th, 0, 1 + rnd(), 0.36, top + 0.5, 0.5, 0);
        blocks.push(TRENCH, th, top, 1 + rnd(), TRENCH_W + 0.2, 0.3, 0.3, 0);
    }
    return { blocks: new Float32Array(blocks), streets };
}

// the tone arm: a lattice bridge from the pivot tower to the pickup
function buildArm() {
    const rnd = random(4);
    const b = [];
    const box = (x, z, foot, w, h, l) => b.push(x, z, foot, rnd(), w, h, l, 0);
    const y = 12;
    for (const z of [-1.3, 1.3]) for (const dy of [0, 1.7]) box(ARM / 2 - 4, z, y + dy, ARM - 6, 0.34, 0.34);
    for (let x = -4; x < ARM - 8; x += 2.6) {
        box(x, 0, y, 0.22, 0.26, 2.6);
        box(x, 0, y + 1.75, 0.22, 0.26, 2.6);
        for (const z of [-1.3, 1.3]) box(x, z, y + 0.2, 0.2, 1.7, 0.2);
    }
    // cable trays, the weight at the back, the tower down into the dark
    box(ARM / 2 - 4, 0, y + 0.3, ARM - 10, 0.22, 0.7);
    box(-9, 0, y - 1.2, 6, 4, 4.6); box(-13, 0, y - 0.6, 1.6, 2.8, 3.4);
    box(0, 0, y - 1, 4.2, 3.6, 5.2); box(0, 0, y + 2.6, 2.4, 0.8, 3);
    for (let i = 0; i < 9; i++) box(0, 0, y - 5 - i * 5, 5 + (i % 2) * 1.2, 4.6, 5 + ((i + 1) % 2) * 1.2);
    // the pickup
    box(ARM - 4.5, 0, y - 0.6, 7, 1.5, 3.6); box(ARM - 2.4, 0, y - 3.4, 3.4, 2.8, 2.6); box(ARM - 1.6, 0, y - 5, 1.6, 1.6, 1.6);
    return new Float32Array(b);
}

// ---- matrices and turns (column-major, as WebGL wants them) ------------------------------------------

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function looking(eye, at, up) {  // as a quaternion
    const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
    const t = x[0] + y[1] + z[2];
    let q;
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
    else if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
    else if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
    else { const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; }
    return q;
}
function slerp(a, b, k) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = b.map((v) => -v); d = -d; }
    let u = 1 - k, v = k;
    if (d < 0.9995) { const w = Math.acos(d), s = Math.sin(w); u = Math.sin(u * w) / s; v = Math.sin(v * w) / s; }
    const q = [a[0] * u + b[0] * v, a[1] * u + b[1] * v, a[2] * u + b[2] * v, a[3] * u + b[3] * v];
    const l = Math.hypot(...q);
    return q.map((n) => n / l);
}
function axes([x, y, z, w]) {
    return [
        [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
        [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
        [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
    ];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// view-projection and its inverse, with the picture's middle moved by (ox, oy) of its half size
function camera(eye, q, fov, aspect, ox, oy, out, inv) {
    // from high above (on a phone it's higher still) the record is far away: the depth range goes along
    const n = Math.max(0.15, eye[1] * 0.02), f = Math.max(260, eye[1] + 120);
    const [x, y, z] = axes(q), t = 1 / Math.tan(fov / 2), s = t / aspect;
    const tx = -dot(x, eye), ty = -dot(y, eye), tz = -dot(z, eye);
    const A = (f + n) / (n - f), B = (2 * f * n) / (n - f);
    for (let i = 0; i < 3; i++) {
        out[i * 4] = s * x[i] - ox * z[i];
        out[i * 4 + 1] = t * y[i] - oy * z[i];
        out[i * 4 + 2] = A * z[i];
        out[i * 4 + 3] = -z[i];
    }
    out[12] = s * tx - ox * tz; out[13] = t * ty - oy * tz; out[14] = A * tz + B; out[15] = -tz;
    // the inverse is only used for the sky's directions: a point at the far end of each corner
    for (let i = 0; i < 3; i++) {
        inv[i] = (x[i] / s) * f; inv[4 + i] = (y[i] / t) * f; inv[8 + i] = 0;
        inv[12 + i] = eye[i] - z[i] * f + ((ox / s) * x[i] + (oy / t) * y[i]) * f;
    }
    inv[3] = inv[7] = inv[11] = 0; inv[15] = 1;
    return [x, y];
}

// ---- the backdrop --------------------------------------------------------------------------------------

export function createCyber({ audio, reduceMotion }) {
    const root = document.documentElement;
    const canvas = document.createElement('canvas');
    canvas.className = 'backdrop backdrop-cyber';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
    if (!gl) return { theme() {}, scroll() {} };
    document.body.prepend(canvas);

    // ---- programs. Compiled side by side where the browser can, so the page isn't held up

    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const UNIFORMS = ['u_vp', 'u_inv', 'u_eye', 'u_c1', 'u_c2', 'u_c3', 'u_res', 'u_head', 'u_time', 'u_spin', 'u_beat', 'u_live', 'u_wave', 'u_headR', 'u_left', 'u_expo', 'u_near', 'u_streets', 'u_cover', 'u_hasCover', 'u_bands', 'u_arm', 'u_onArm', 'u_bass_', 'u_right', 'u_upv'];
    function start_(vs, fs) {
        const p = gl.createProgram();
        const sh = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, src);
            gl.compileShader(s);
            gl.attachShader(p, s);
            return s;
        });
        gl.linkProgram(p);
        return { p, sh, u: {} };
    }
    function finishProgram(prog) {
        if (!gl.getProgramParameter(prog.p, gl.LINK_STATUS)) {
            console.warn('cyber backdrop:', gl.getProgramInfoLog(prog.p), ...prog.sh.map((s) => gl.getShaderInfoLog(s)));
            return false;
        }
        for (const k of UNIFORMS) prog.u[k] = gl.getUniformLocation(prog.p, k);
        return true;
    }
    const P = {
        block: start_(BLOCK_V, BLOCK_F), floor: start_(FLOOR_V, FLOOR_F),
        sky: start_(SKY_V, SKY_F), glow: start_(GLOW_V, GLOW_F),
    };
    let state = 'compiling';  // compiling | ready | failed
    const whenCompiled = new Promise((ok) => {
        const look = () => {
            if (parallel && !Object.values(P).every((x) => gl.getProgramParameter(x.p, parallel.COMPLETION_STATUS_KHR))) { setTimeout(look, 16); return; }
            state = Object.values(P).every(finishProgram) ? 'ready' : 'failed';
            ok(state === 'ready');
        };
        setTimeout(look, 0);
    });

    // ---- geometry

    const buffer = (data, usage = gl.STATIC_DRAW) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, data, usage);
        return b;
    };
    // a box standing on the ground: four sides and a top (nobody ever sees the bottom)
    const boxData = (() => {
        const v = [];
        const face = (n, c) => { for (const i of [0, 1, 2, 0, 2, 3]) v.push(...c[i], ...n); };
        face([0, 1, 0], [[-0.5, 1, 0.5], [0.5, 1, 0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5]]);
        face([1, 0, 0], [[0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, 1, -0.5], [0.5, 1, 0.5]]);
        face([-1, 0, 0], [[-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, 1, 0.5], [-0.5, 1, -0.5]]);
        face([0, 0, 1], [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0.5], [-0.5, 1, 0.5]]);
        face([0, 0, -1], [[0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, 1, -0.5], [0.5, 1, -0.5]]);
        return new Float32Array(v);
    })();
    const boxBuf = buffer(boxData);
    function vao(shape, stride, instances) {
        const a = gl.createVertexArray();
        gl.bindVertexArray(a);
        gl.bindBuffer(gl.ARRAY_BUFFER, shape);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
        if (stride) { gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12); }
        if (instances) {
            gl.bindBuffer(gl.ARRAY_BUFFER, instances);
            for (const [loc, off] of [[2, 0], [3, 16]]) {
                gl.enableVertexAttribArray(loc);
                gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off);
                gl.vertexAttribDivisor(loc, 1);
            }
        }
        gl.bindVertexArray(null);
        return a;
    }
    const city = buildCity(), arm = buildArm();
    const cityVao = vao(boxBuf, 24, buffer(city.blocks)), armVao = vao(boxBuf, 24, buffer(arm));
    const nCity = city.blocks.length / 8, nArm = arm.length / 8;
    const S = RIM + 0.5;
    const floorVao = vao(buffer(new Float32Array([-S, 0, S, S, 0, S, S, 0, -S, -S, 0, S, S, 0, -S, -S, 0, -S])), 0);
    const quadBuf = buffer(new Float32Array([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5]));
    const skyVao = vao(buffer(new Float32Array([-1, 0, -1, 3, 0, -1, -1, 0, 3])), 0);
    // the glows: the beam in the middle, the laser (moved every frame), and dust
    const N_DUST = 220;
    const glows = new Float32Array((2 + N_DUST) * 8);
    glows.set([0, 0.2, 0, 1, 2.4, 46, 0.85, -1], 0);
    {
        const rnd = random(21);
        for (let i = 0; i < N_DUST; i++) {
            const r = 14 + Math.sqrt(rnd()) * 46, th = rnd() * TAU;
            glows.set([Math.cos(th) * r, 0.8 + rnd() * rnd() * 14, Math.sin(th) * r, 0, 0.04 + rnd() * 0.07, 0, 0.9, rnd()], (2 + i) * 8);
        }
    }
    const glowBuf = buffer(glows, gl.DYNAMIC_DRAW);
    const glowVao = vao(quadBuf, 0, glowBuf);

    // which street a radius belongs to: 512 steps from the middle out
    const table = new Float32Array(512 * 4);
    for (const s of city.streets) {
        for (let i = Math.floor(((s[0] - s[1]) / 64) * 512); i <= Math.ceil(((s[0] + s[1]) / 64) * 512); i++) table.set(s, i * 4);
    }
    const texture = (unit) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
    };
    texture(0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 512, 1, 0, gl.RGBA, gl.FLOAT, table);
    const coverTex = texture(1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([10, 12, 18, 255]));
    gl.generateMipmap(gl.TEXTURE_2D);

    // the label shows the song that's on
    let coverUrl = '', hasCover = 0;
    function cover() {
        const url = audio.track?.art ? audio.track.art.replace(/\/\d+x\d+bb\.\w+$/, '/600x600bb.webp') : '';
        if (url === coverUrl) return;
        coverUrl = url;
        if (!url) { hasCover = 0; return; }
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        img.src = url;
        img.decode().then(() => {
            if (url !== coverUrl) return;
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, coverTex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            gl.generateMipmap(gl.TEXTURE_2D);
            hasCover = 1;
            wake();
        }).catch(() => {});
    }

    // ---- where the camera is

    const page = { dive: 0, rise: 0, px: 0 }, cam = { dive: 0, rise: 0, px: 0 };
    let started = false;
    function pose(aspect) {
        const tall = aspect < 0.8;
        // over the rim, looking in; the middle sits right of the words, behind the deck
        const swing = Math.sin(clock * 0.05) * 0.05;
        const d = smooth(0, 1, cam.dive), way = cam.px * 0.00062 + clock * 0.012;
        const phi = 1.42 + swing * (1 - d) + d * 0.75 + way * d;
        const R = mix(66, TRENCH, smooth(0, 0.92, cam.dive)), y = mix(15.5, 1.9, smooth(0.05, 1, cam.dive));
        const low = [Math.cos(phi) * R, y, Math.sin(phi) * R];
        const over = looking(low, [0, 3.2, 0], [0, 1, 0]);
        // in the gap: straight along it, leaning into the curve
        const ahead = phi + 0.42, along = [Math.cos(ahead) * (TRENCH - 0.2), 2.3, Math.sin(ahead) * (TRENCH - 0.2)];
        const inGap = looking([Math.cos(phi) * TRENCH, y, Math.sin(phi) * TRENCH], along, norm([-Math.cos(phi) * 0.13, 1, -Math.sin(phi) * 0.13]));
        let q = slerp(over, inGap, smooth(0.18, 0.95, cam.dive));
        let eye = low;
        const fov = mix(tall ? 0.95 : 0.72, tall ? 1.25 : 1.02, d);
        // up and out: straight above, the whole record in the picture
        const u = cam.rise;
        let f = fov;
        if (u > 0) {
            const e = smooth(0, 1, u), up = smooth(0, 0.85, u);
            f = mix(fov, 0.7, e);
            const high = (RIM * 1.1) / Math.tan(0.35) / Math.min(1, aspect);
            eye = [low[0] * (1 - e), mix(low[1], high, up * up), low[2] * (1 - e)];
            const down = looking([0, 10, 0], [0, 0, 0], [-Math.sin(phi), 0, Math.cos(phi)]);
            q = slerp(q, down, smooth(0.05, 0.8, u));
        }
        const ox = tall ? 0 : 0.36 * (1 - d), oy = mix(tall ? 0.1 : 0.16, 0, d);
        return { eye, q, fov: f, ox, oy };
    }

    // ---- a frame

    const a = reader();
    const bands = new Float32Array(BANDS);
    const vp = new Float32Array(16), inv = new Float32Array(16);
    let on = false, raf = 0, last = 0, clock = 40, spin = 0, wave = 99, beatWas = 0, headR = 54;
    let w = 0, h = 0, vw = innerWidth, vh = innerHeight;
    const pace = pacer();

    // as sharp as the screen up to a point, less when it can't keep up
    function size() {
        let s = Math.min(devicePixelRatio || 1, 1.35) * pace.q;
        s = Math.min(s, Math.sqrt((1.9e6 * pace.q) / (vw * vh)));
        const nw = Math.max(2, Math.round(vw * s)), nh = Math.max(2, Math.round(vh * s));
        if (nw !== w || nh !== h) { w = canvas.width = nw; h = canvas.height = nh; }
    }
    const lively = (c) => {  // the cover's colour, never too dull or too dark to be a light
        const m = Math.max(c[0], c[1], c[2], 1), l = Math.min(c[0], c[1], c[2]);
        const sat = (m - l) / m, k = clamp((sat - 0.12) * 2.4, 0, 1);
        const v = c.map((x) => (x / m) ** 1.5);
        return [mix(0.42, v[0], k), mix(0.78, v[1], k), mix(1, v[2], k)];  // a grey cover: ice
    };

    function draw(now, dt) {
        const still = reduceMotion.matches;
        a.update({ audio, now: now / 1000, dt, reduce: false });
        a.bands(bands, 24, 5);
        if (still) bands.fill(0.12);
        cover();
        const speed = still ? 0 : dt;
        clock += speed;
        spin -= speed * (0.012 + 0.03 * a.live);
        if (a.beat > 0.9 && beatWas < 0.6) wave = LABEL;
        beatWas = a.beat;
        wave += dt * 85;
        const k = started && !still ? 1 - Math.exp(-dt * 7) : 1;
        for (const n in cam) cam[n] += (page[n] - cam[n]) * k;
        started = true;
        const el = audio.audio, p = el && el.duration > 0 ? clamp(el.currentTime / el.duration, 0, 1) : 0;
        headR += (mix(55, 16, p) - headR) * (still ? 1 : 1 - Math.exp(-dt * 1.5));

        const aspect = w / h;
        const { eye, q, fov, ox, oy } = pose(aspect);
        const [right, up] = camera(eye, q, fov, aspect, ox, oy, vp, inv);
        // where the arm has to stand for its pickup to be over the groove
        const D = Math.hypot(...PIVOT), toMid = Math.atan2(-PIVOT[1], -PIVOT[0]);
        const yaw = toMid - Math.acos(clamp((D * D + ARM * ARM - headR * headR) / (2 * D * ARM), -1, 1));
        const head = [PIVOT[0] + Math.cos(yaw) * ARM, PIVOT[1] + Math.sin(yaw) * ARM];
        const c = [0.1, 0.5, 0.9].map((x) => lively(a.colour(x)));
        const lone = aspect < 0.8;
        const beat = still ? 0 : a.beat;
        // the haze is thinner from far above, or the record would drown in it
        const near = mix(mix(0.0135, 0.026, smooth(0.3, 1, cam.dive)), 0.0022 * Math.min(1, aspect), smooth(0.05, 0.6, cam.rise));
        const expo = lone ? mix(0.62, 0.8, cam.rise) : mix(mix(1, 0.8, smooth(0.2, 0.9, cam.dive)), 0.95, cam.rise);

        gl.viewport(0, 0, w, h);
        const use = (prog) => {
            const u = prog.u;
            gl.useProgram(prog.p);
            gl.uniformMatrix4fv(u.u_vp, false, vp);
            if (u.u_inv) gl.uniformMatrix4fv(u.u_inv, false, inv);
            gl.uniform3fv(u.u_eye, eye);
            gl.uniform3fv(u.u_c1, c[0]); gl.uniform3fv(u.u_c2, c[1]); gl.uniform3fv(u.u_c3, c[2]);
            gl.uniform2f(u.u_res, w, h);
            gl.uniform2fv(u.u_head, head);
            gl.uniform1f(u.u_time, clock); gl.uniform1f(u.u_spin, spin);
            gl.uniform1f(u.u_beat, beat); gl.uniform1f(u.u_live, a.live); gl.uniform1f(u.u_wave, wave);
            gl.uniform1f(u.u_headR, headR);
            gl.uniform1f(u.u_left, lone ? 0 : 1 - smooth(0.74, 0.96, cam.dive)); gl.uniform1f(u.u_expo, expo); gl.uniform1f(u.u_near, near);
            gl.uniform1i(u.u_streets, 0); gl.uniform1i(u.u_cover, 1); gl.uniform1f(u.u_hasCover, hasCover);
            return u;
        };
        gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        let u = use(P.block);
        gl.uniform1fv(u.u_bands, bands);
        gl.uniform4f(u.u_arm, PIVOT[0], PIVOT[1], Math.cos(yaw), Math.sin(yaw));
        gl.uniform1f(u.u_onArm, 1); gl.uniform1f(u.u_bass_, a.bass * a.live); gl.uniform1f(u.u_near, near * 0.45);  // the arm stands out of the haze
        gl.bindVertexArray(armVao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, nArm);
        gl.uniform4f(u.u_arm, 0, 0, 0, 3);
        gl.uniform1f(u.u_onArm, 0); gl.uniform1f(u.u_near, near);
        gl.bindVertexArray(cityVao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, nCity);
        gl.disable(gl.CULL_FACE);
        use(P.floor);
        gl.bindVertexArray(floorVao);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.depthFunc(gl.LEQUAL);
        use(P.sky);
        gl.bindVertexArray(skyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // light on top
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
        glows.set([head[0], 0, head[1], 1, 0.5, 7, 1.1, 0.6], 8);
        glows[5] = 46 * (1 - 0.9 * smooth(0.2, 0.7, cam.rise));
        glows[6] = 0.75 + 0.5 * a.bass;
        gl.bindBuffer(gl.ARRAY_BUFFER, glowBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, glows, 0, 16);
        u = use(P.glow);
        gl.uniform3fv(u.u_right, right); gl.uniform3fv(u.u_upv, up);
        gl.bindVertexArray(glowVao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 2 + N_DUST);
        gl.bindVertexArray(null);
    }

    function loop(now) {
        raf = 0;
        if (!on || document.hidden) return;
        raf = requestAnimationFrame(loop);
        if (root.classList.contains('is-term-hidden')) { last = now; return; }  // the big terminal is over it
        const ms = now - last;
        if (ms < 14) return;  // fast screens: every other frame is plenty
        last = now;
        if (pace.frame(ms)) size();
        draw(now, Math.min(0.05, ms / 1000));
        if (reduceMotion.matches) { cancelAnimationFrame(raf); raf = 0; }  // still: drawn again when something changes
    }
    function wake() { if (on && !raf && !document.hidden) { last = performance.now() - 16; raf = requestAnimationFrame(loop); } }
    function rest() { if (raf) cancelAnimationFrame(raf); raf = 0; }
    document.addEventListener('visibilitychange', () => (document.hidden ? rest() : wake()));
    addEventListener('resize', () => { vw = innerWidth; vh = innerHeight; if (on && state === 'ready') { size(); draw(performance.now(), 0); wake(); } });
    canvas.addEventListener('webglcontextlost', () => { rest(); on = false; state = 'failed'; root.classList.remove('fx-cyber'); });

    async function theme(name) {
        const want = name === 'cyber';
        if (want === on) return;
        on = want;
        if (!want) { rest(); root.classList.remove('fx-cyber'); return; }
        if (!(await whenCompiled) || !on) { if (state === 'failed') on = false; return; }
        size();
        draw(performance.now(), 0);
        root.classList.add('fx-cyber');
        pace.restart();
        wake();
    }
    return {
        theme,
        // (for whoever asked for less motion the city stays where it is, seen from the rim)
        scroll(to) { Object.assign(page, reduceMotion.matches ? { dive: 0, rise: 0, px: 0 } : to); },
        get stats() { return { quality: pace.q, w, h, blocks: nCity + nArm, triangles: (nCity + nArm) * 10 + 3 + (2 + N_DUST) * 2 }; },
    };
}
