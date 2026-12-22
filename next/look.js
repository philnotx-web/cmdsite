// Four pictures of my own, worked out live on the graphics card and printed in characters so small
// that they can't be told apart: an eye, birds, the sea and a jellyfish. Each picture is a module that draws
// itself in colour at about one pixel per css pixel; this one takes turns with them, prints them, and
// holds a magnifying glass over the characters while somebody presses on the picture.

import { COMMON } from './print.js';
import { makeEyeLook } from './look-eye.js';
import { makeBirds } from './look-birds.js';
import { makeSea } from './look-sea.js';
import { makeMedusa } from './look-medusa.js';

export const LOOKS = ['EYE', 'BIRDS', 'SEA', 'MEDUSA'];
const STAY = [26, 26, 24, 26], TURN = 1.5;   // how long each stays, and how long the change takes, in seconds

const FLAT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`;

const RAMP = " .'`,:;-~=+i!<rcvzxsaoneyuJTLIC2375S#%&8@BMW";

// every pixel of the screen looks up which character it belongs to, how much ink that one has got, and
// what the picture is like right there. Where the picture changes inside a character the character does
// too, so edges are as sharp as the screen allows
const PRINT = `${COMMON}
uniform sampler2D u_now, u_old, u_small, u_large;
uniform vec2 u_size, u_cell, u_big;
uniform vec3 u_lens, u_pop;
uniform float u_glyphs, u_turn, u_lod, u_lodBig, u_time, u_calm;
uniform float u_got[2];
out vec4 o;
float lum(vec3 c) { return dot(c, vec3(.3, .54, .16)); }
vec3 seen(vec2 at, float lod, float k) { return mix(textureLod(u_old, at, lod).rgb * u_got[1], textureLod(u_now, at, lod).rgb * u_got[0], k); }
void main() {
    vec2 at = gl_FragCoord.xy; float far = distance(at, u_lens.xy); bool in_ = far < u_lens.z;
    vec2 cell = in_ ? u_big : u_cell, id = floor(at / cell), mid = (id + .5) * cell / u_size;
    // the next picture comes through character by character
    float when = .72 * noise(floor(at / u_cell) * .035 + 9.) + .28 * hash(id + 1.7), k = clamp((u_turn * 1.24 - .12 - when) / .1, 0., 1.);
    vec3 here = seen(at / u_size, 0., k), all = seen(mid, in_ ? u_lodBig : u_lod, k);
    float a = lum(all), b = lum(here), l = in_ ? mix(a, b, .25) : mix(a, b, smoothstep(.015, .07, abs(a - b)));
    float rnd = hash(id + 3.1), n = clamp(floor(pow(l, .8) * u_glyphs + (rnd - .5) * (in_ ? .8 : 1.6)), 0., u_glyphs - 1.);
    ivec2 g = ivec2(floor(mod(at, cell))); g.y = int(cell.y) - 1 - g.y; g.x += int(n * cell.x);
    vec2 ink = in_ ? texelFetch(u_large, g, 0).rg : texelFetch(u_small, g, 0).rg;       // how much here, and how much in all of the character
    // the characters carry the light, but not all of it
    float base = in_ ? .16 : .5, light = base + (1. - base) * min(ink.r / max(ink.g, .05), 3.4);
    vec3 c = (in_ ? all : here) * light;
    c = mix(c, c / max(1., max(c.r, max(c.g, c.b))), .8);
    // light spills over
    vec2 uv = at / u_size;
    c += .1 * seen(uv, 4., k) * seen(uv, 4., k) + .1 * seen(uv, 6., k) * seen(uv, 6., k);
    c += u_pop * .5 * step(.02, k) * step(k, .98) * step(.7, hash(id + floor(u_time * 20.)));
    if (u_lens.z > 2.) c = mix(c, u_pop, smoothstep(2.6, 1.2, abs(far - u_lens.z)));
    o = vec4(c, 1);
}`;

export function makeLook(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    const floats = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    // programs are translated in the background where the browser can do that, so nothing stutters:
    // nobody asks how it went before they're needed
    const later = gl.getExtension('KHR_parallel_shader_compile');
    let made = [];
    const program = (vert, frag) => {
        const p = gl.createProgram(), shaders = [[gl.VERTEX_SHADER, vert || FLAT], [gl.FRAGMENT_SHADER, frag]].map(([type, src]) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; });
        gl.linkProgram(p); made.push(p);
        const at = {}, kind = {};
        let known = false;
        const learn = () => {
            known = true;
            if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(shaders.map((s) => gl.getShaderInfoLog(s)).join('') || gl.getProgramInfoLog(p));
            for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const u = gl.getActiveUniform(p, i), name = u.name.replace('[0]', ''); at[name] = gl.getUniformLocation(p, u.name); kind[name] = u.type; }
        };
        // set(name: number, list or texture, …)
        const set = (values) => {
            let unit = 0;
            if (!known) learn();
            gl.useProgram(p);
            for (const [name, v] of Object.entries(values)) {
                const l = at[name], t = kind[name];
                if (!l) continue;
                if (t === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.tex || v); gl.uniform1i(l, unit++); } else if (t === gl.FLOAT) { if (Array.isArray(v)) gl.uniform1fv(l, v); else gl.uniform1f(l, v); } else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, v); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, v); else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, v); else gl.uniform1i(l, v);
            }
        };
        return { p, set };
    };
    // something to draw into. kind: 'plain' (8 bits) or 'fine' (16 bit floats)
    const target = (kind = 'plain', mips = false) => {
        const t = { tex: gl.createTexture(), fb: gl.createFramebuffer(), w: 0, h: 0 };
        t.size = (w, h) => {
            if (t.w === w && t.h === h) return false;
            t.w = w; t.h = h;
            gl.bindTexture(gl.TEXTURE_2D, t.tex);
            if (kind === 'fine') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
            gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
            gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
            return true;
        };
        t.on = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, t.w, t.h); };
        return t;
    };
    const fill = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
    const kit = { gl, program, target, fill, floats, COMMON };
    gl.bindVertexArray(gl.createVertexArray());

    // the characters in one size: red is the character, green how much ink it has got in all
    const sets = new Map();
    function letters(w, h) {
        const key = `${w}x${h}`;
        if (sets.has(key)) return sets.get(key);
        const c = document.createElement('canvas'), n = RAMP.length, x = c.getContext('2d', { willReadFrequently: true });
        c.width = w * n; c.height = h;
        const draw = (chars) => { x.fillStyle = '#000'; x.fillRect(0, 0, c.width, h); x.fillStyle = '#fff'; x.font = `700 ${h * 1.04}px ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; const scale = Math.min(1.4, (w / x.measureText('0').width) * 1.08); [...chars].forEach((g, i) => { x.save(); x.beginPath(); x.rect(i * w, 0, w, h); x.clip(); x.translate((i + 0.5) * w, h * 0.53); x.scale(scale, 1); x.fillText(g, 0, 0); x.restore(); }); return x.getImageData(0, 0, c.width, h); };
        const ink = (d) => [...RAMP].map((g, i) => { let s = 0; for (let yy = 0; yy < h; yy++) for (let xx = i * w; xx < (i + 1) * w; xx++) s += d[(yy * c.width + xx) * 4]; return s / (w * h * 255); });
        const order = ink(draw(RAMP).data).map((s, i) => [RAMP[i], s]).sort((a, b) => a[1] - b[1]), img = draw(order.map((s) => s[0]).join(''));
        for (let i = 0; i < img.data.length; i += 4) img.data[i + 1] = order[Math.floor((i / 4 % c.width) / w)][1] * 255;
        x.putImageData(img, 0, 0);
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
        sets.set(key, t);
        return t;
    }

    const print = program(null, PRINT), MAKE = [makeEyeLook, makeBirds, makeSea, makeMedusa], pictures = [], parts = [], first = made;
    const blank = { draw() { gl.clearColor(0.03, 0.03, 0.04, 1); gl.clear(gl.COLOR_BUFFER_BIT); } }, failed = (i, e) => { console.warn(`No ${LOOKS[i]}:`, e.message); pictures[i] = blank; };
    // a picture is only built when it's needed
    function picture(i) {
        if (!pictures[i]) { made = []; try { pictures[i] = MAKE[i](kit); } catch (e) { failed(i, e); } parts[i] = [...made, ...first]; }
        return pictures[i];
    }
    const ready = (i) => { picture(i); return !later || parts[i].every((p) => gl.getProgramParameter(p, later.COMPLETION_STATUS_KHR)); };
    const plates = [target('plain', true), target('plain', true)];
    const me = {
        now: 0, at: 0, turn: 1, pinned: false, quality: 1, lens: 0, wanted: -1, drawn: false,
        lost: () => gl.isContextLost(),
        // how far the one that's on is through its time
        get along() { return me.pinned ? 1 : Math.min(1, me.at / STAY[me.now]); },
        show(i, pin = false) { me.pinned = pin; me.wanted = i; picture(i); },
        ready: () => ready(me.now),
        poke(x, y) { picture(me.now).poke?.(x, y); },
        // w, h: the window in css pixels. mouse: where the pointer is in it (0 to 1, y up), near: whether it is. press: held down
        draw({ w, h, dpr, dt, mouse, near, press, beat, level, still }) {
            if (gl.isContextLost() || !ready(me.now)) return;
            if (me.wanted >= 0 && ready(me.wanted)) { if (me.wanted !== me.now) { me.now = me.wanted; me.turn = 0; plates.reverse(); } me.at = 0; me.wanted = -1; }
            me.drawn = true;
            const W = Math.round(w * dpr), H = Math.round(h * dpr);
            if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
            me.at += dt; me.turn = still ? 1 : Math.min(1, me.turn + dt / TURN); dt = Math.min(dt, 0.1);
            const next = (me.now + 1) % LOOKS.length;
            if (!still && !me.pinned && me.wanted < 0) { if (me.at > STAY[me.now]) me.show(next); else if (me.at > STAY[me.now] - 8) picture(next); }
            const q = Math.min(1.1, dpr * 0.8) * me.quality, sw = Math.max(8, Math.round(w * q)), sh = Math.max(8, Math.round(h * q)), pic = picture(me.now), i = me.now;
            plates[0].size(sw, sh);
            plates[0].on();
            gl.disable(gl.BLEND);
            try { pic.draw({ to: plates[0], w: sw, h: sh, aspect: w / h, unit: q, at: me.at, dt, mouse, near, beat, level, still }); } catch (e) { failed(i, e); }
            gl.disable(gl.BLEND);
            for (const [i, t] of plates.entries()) { if (i && me.turn >= 1) continue; if (!t.w) t.size(8, 8); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D); }
            // about two by three css pixels per character. More pixels on the screen make them finer, not bigger
            const cw = Math.max(3, Math.round(1.9 * dpr)), ch = Math.max(5, Math.round(3.1 * dpr)), bw = Math.round(8 * dpr), bh = Math.round(13 * dpr);
            me.lens += ((press ? 1 : 0) - me.lens) * Math.min(1, dt * (press ? 9 : 13));
            const r = me.lens < 0.01 ? 0 : me.lens * Math.min(210, Math.min(w, h) * 0.3) * dpr;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
            const got = plates.map((t) => (t.w > 8 ? 1 : 0));
            print.set({ u_now: plates[0], u_old: plates[1], u_small: letters(cw, ch), u_large: letters(bw, bh), u_size: [W, H], u_cell: [cw, ch], u_big: [bw, bh], u_lens: [mouse[0] * W, mouse[1] * H, r], u_pop: [1, 1, 1], u_glyphs: RAMP.length, u_turn: me.turn, u_lod: Math.log2((ch * sh) / H), u_lodBig: Math.log2((bh * sh) / H), u_time: me.at, u_got: got });
            fill();
        },
    };
    return me;
}
