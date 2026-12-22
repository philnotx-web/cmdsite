// Six short films, played as characters in the colours of their page. Each has a window of its own;
// only the one on the page you're looking at runs. The film is only what it's made from: the light is
// weighed anew, the edges fall into the dark, bright things leave a trail, and now and then the tape
// slips.

import { COMMON, makePrinter } from './print.js';

// ratio: width to height. zoom: how close. at: the part that stays in view when the window has another shape. light: how
// much red, green and blue count (red things can be made to glow that way). from, to: what's black and
// what's as bright as it gets. bend: above 1 darkens the middle. crisp: how much local contrast.
// even: how much a dark or a bright shot is evened out. lamps: what's white anyway counts on top. trail: how long light stays. dust: how much floats around, and which way
const TAPES = {
    fire: { ratio: 432 / 304, at: [0.44, 0.5], zoom: 1.2, light: [0.3, 0.5, 0.2], from: 0.12, to: 1.02, bend: 1.25, crisp: 1.1, even: 0, trail: 0.66, dust: [0.5, 0.9, 3.4] },
    riders: { ratio: 16 / 9, at: [0.5, 0.5], light: [0.2, 0.35, 0.45], from: 0.13, to: 0.86, bend: 1, crisp: 1, even: 0.6, trail: 0.3, dust: [0.35, 3.6, 0.5] },
    horses: { ratio: 16 / 9, at: [0.47, 0.47], zoom: 1.18, light: [-0.3, -0.45, -0.25], from: -0.52, to: 0.03, bend: 2.05, crisp: 0.9, even: 0.4, trail: 0.4, dust: [0.3, 5, 0.3] },
    city: { ratio: 4 / 3, at: [0.5, 0.45], light: [0.3, 0.4, 0.3], from: 0.05, to: 1.3, bend: 0.8, crisp: 1.5, even: 0.3, trail: 0.3, dust: [0.12, 0.4, -0.8] },
    pass: { ratio: 5 / 4, at: [0.5, 0.45], light: [0.45, 0.4, 0.15], from: 0.1, to: 0.85, bend: 0.95, crisp: 0.9, even: 0.5, trail: 0.6, dust: [0.2, -2, 0.4] },
    tunnel: { ratio: 1, at: [0.56, 0.56], zoom: 1.25, light: [1.4, -1.15, 0.1], from: 0.27, to: 0.92, bend: 0.8, crisp: 0.35, even: 0, lamps: 1.1, trail: 0.4, dust: [0.15, -3, 0] },
};

// one pixel is one character again
const FILTER = `${COMMON}
uniform sampler2D u_film, u_last;
uniform vec4 u_crop, u_tone;         // where in the film, and: black, white, bend, crispness
uniform vec3 u_light, u_dust, u_lamp;
uniform vec2 u_grid, u_was;
uniform float u_time, u_tear, u_trail, u_beat, u_aspect, u_got, u_edge, u_even, u_lamps;
out vec4 o;
float lum(vec2 uv) { return dot(textureLod(u_film, uv, 0.).rgb, u_light); }
void main() {
    vec2 cell = floor(gl_FragCoord.xy), g = cell;
    float beat = floor(u_time * 14.), rnd = hash(cell + 3.1);
    // when the tape slips, blocks of lines go sideways, and the picture rolls
    float block = floor(g.y / 4.), slip = step(1. - .5 * u_tear, hash(vec2(block, beat))) * (hash(vec2(beat, block + 7.)) - .5);
    g.x += floor(slip * .3 * u_grid.x * u_tear + (hash(vec2(g.y, beat * .5)) - .5) * 3. * u_tear);
    vec2 uv = (g + .5) / u_grid;
    // the pointer is a lens and a lamp
    vec2 to = (uv - u_lamp.xy) * vec2(u_aspect, 1.);
    float lamp = u_lamp.z * exp(-dot(to, to) * 9.);
    uv += (u_lamp.xy - uv) * lamp * .3;
    vec2 v = uv - .5;
    v *= 1. + .16 * dot(v, v) - .05 * u_beat;      // the glass is a little round, and the music pushes it
    uv = v + .5;
    if (u_tear > .55) uv.y = fract(uv.y + .37 * u_tear);
    vec2 f = u_crop.xy + vec2(uv.x, 1. - uv.y) * u_crop.zw, px = u_crop.zw / u_grid;
    // the character, and what's around it: near by and in all of the picture
    float l = (lum(f + px * vec2(-.25, -.25)) + lum(f + px * vec2(.25, -.25)) + lum(f + px * vec2(-.25, .25)) + lum(f + px * vec2(.25, .25))) * .25;
    float m = dot(textureLod(u_film, f, 4.6).rgb, u_light), near = dot(textureLod(u_film, f, 2.6).rgb, u_light), whole = dot(textureLod(u_film, vec2(.5), 9.).rgb, u_light);
    float e = l + (l - m) * u_tone.w + (l - near) * u_tone.w * .8, mid = mix(u_tone.x, u_tone.y, .36), x = max(0., (e + (mid - whole) * u_even - u_tone.x) / (u_tone.y - u_tone.x));
    if (u_lamps > 0.) x += u_lamps * smoothstep(.62, .98, dot(textureLod(u_film, f, .8).rgb, vec3(.3, .4, .3)));
    x = pow(x, u_tone.z) * (1. + .5 * lamp + .22 * u_beat);
    x = x < .6 ? x : .6 + .5 * (1. - exp(-(x - .6) * 2.));      // bright things don't burn out
    // the edges fall into the dark, frayed
    vec2 c = (cell + .5) / u_grid - .5; float away = length(c * vec2(1.72, 1.86)) + .16 * (noise(cell * .11 + vec2(0, u_time * .2)) - .5) + .1 * (rnd - .5);
    x *= mix(1., smoothstep(1., .4, away - .25 * lamp), u_edge);
    x += (hash(cell + beat * .37) - .5) * .09 * smoothstep(.05, .3, x);
    float ink = x * u_got, tone = .12 + .74 * x + .22 * smoothstep(.72, 1., x), other = 0.;
    // what was bright a moment ago is still a little there
    vec4 was = texture(u_last, (cell + .5) / u_was); float glow = (was.g - .02) * u_trail * (1. - was.b);
    if (glow > ink) { tone = max(.16, was.r - .035); ink = glow; }
    // dust in the light, or sparks over the fire
    vec2 at = cell - u_dust.yz * u_time * 9., hut = floor(at / vec2(11., 7.)), spot = floor(vec2(hash(hut), hash(hut + 5.)) * vec2(11., 7.));
    if (ink < .3 && all(equal(floor(mod(at, vec2(11., 7.))), spot)) && hash(hut + 9.) < u_dust.x * smoothstep(1.2, .3, away) && hash(hut + floor(u_time * 5.)) > .3) { ink = .3 + .5 * hash(hut + 2.); tone = .5 + .3 * hash(hut + 4.); }
    // nothing on the tape yet, or it slips: snow
    float snow = hash(cell + beat * 1.7), much = max(1. - u_got, .0);
    if (snow > 1. - .3 * much) { ink = .25 + .6 * rnd; tone = .4; other = .5; }
    float bar = fract(u_time * .23 + floor(u_time * .9) * .37) * u_grid.y;
    if (u_tear > .25 && abs(cell.y - bar) < 2.6 && hash(cell + beat) > .3) { ink = .3 + .5 * rnd; tone = .7; other = .85; }
    float least = .13 + .1 * (rnd - .5);
    ink = ink < least ? 0. : clamp(.1 + (ink - .13) * 1.25, .08, 1.);
    o = vec4(clamp(tone, 0., 1.), ink, other, rnd);
}`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const heats = new Map();
// from the page's paper, ink and third colour to the six colours of the picture
function heatOf(inks, dim = 1) {
    const key = inks.join() + dim;
    let h = heats.get(key);
    if (!h) {
        const [a, b, pop] = inks.map(rgb), dark = lum(a) < lum(b) ? a : b, main = mix(dark, dark === a ? b : a, dim), top = lum(pop) > lum(main) ? pop : mix(main, [1, 1, 1], 0.7);
        h = { back: dark, heat: [mix(dark, main, 0.16), mix(dark, main, 0.46), main, mix(main, top, 0.4), mix(main, top, 0.75), mix(top, [1, 1, 1], 0.35)].flat(), snow: mix(top, dark, 0.15) };
        if (heats.size > 60) heats.clear();
        heats.set(key, h);
    }
    return h;
}

// at: where a file is
export function makeTapes(at) {
    const press = makePrinter();
    if (!press) return null;
    const { gl } = press;
    let filter;
    try { filter = press.build(FILTER); } catch (e) { console.warn('No tapes:', e.message); return null; }
    const q = filter.at, all = {};
    let waiting = false, shown = '', due = 0, owed = 0;
    // a phone that saves power doesn't start films by itself, but it does after a touch
    const nudge = () => { for (const t of Object.values(all)) if (t.on) start(t); };
    function start(t) { const p = t.video.play(); if (p) p.then(() => { t.runs = true; }, () => { if (waiting) return; waiting = true; for (const e of ['pointerup', 'keydown']) addEventListener(e, () => { waiting = false; nudge(); }, { once: true }); }); }
    function tape(id) {
        let t = all[id];
        if (t) return t;
        const img = new Image();
        t = all[id] = { id, on: false, seen: 0, runs: false, clock: -1, got: 0, tear: 0, next: 5, last: null, was: [1, 1], video: null, film: press.texture(gl.LINEAR), still: false, plates: [press.plate(), press.plate()] };
        gl.bindTexture(gl.TEXTURE_2D, t.film); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        img.onload = () => { if (t.runs && t.got) return; gl.bindTexture(gl.TEXTURE_2D, t.film); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); t.still = true; };
        img.src = at(`${id}.jpg`);
        return t;
    }
    function load(t) {
        if (t.video) return;
        const v = t.video = document.createElement('video');
        v.muted = v.loop = v.playsInline = true; v.preload = 'auto'; v.disableRemotePlayback = true;
        v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
        v.src = at(`${t.id}.mp4`);
    }
    return {
        room: press.room, onto: press.onto, lost: press.lost, all,
        // on: what's to be seen now. soon: what comes next, so it's there by then. still: no films, only pictures
        run(on, soon, still) {
            for (const id of soon) { const t = tape(id); if (!still) load(t); }
            for (const id in TAPES) { const t = all[id], now = on.includes(id); if (!t && !now) continue; const x = t || tape(id); if (now && !still) load(x); if (now === x.on) continue; x.on = now; if (now) { x.tear = still ? 0 : 1; x.next = 4 + Math.random() * 4; if (!still) start(x); } else x.video?.pause(); }
        },
        poke(id) { const t = all[id]; if (!t) return; t.tear = 1.3; if (t.video?.duration) t.video.currentTime = (t.video.currentTime + t.video.duration * (0.25 + Math.random() * 0.5)) % t.video.duration; },
        // heat: other colours than the page's. lamp: where the pointer is in the window (0 to 1), and how much of it. edge: how dark the edges get
        draw(id, { w, h, dpr, char, time, dt, inks, dim = 1, heat = null, lamp = [0.5, 0.5, 0], beat = 0, edge = 1, still = false, each = 1 }) {
            if (press.lost()) return;
            // films have about 25 pictures a second, so what's there is good for two frames of the page (each: or more)
            const now = [id, w, h, dpr, char].join();
            owed += dt;
            if (now === shown && time < due && !still) return;
            shown = now; due = time + each / 34; dt = Math.min(0.1, owed); owed = 0;
            const t = tape(id), c = TAPES[id], v = t.video, { cols, rows, aspect } = press.size(w, h, char, dpr);
            gl.activeTexture(gl.TEXTURE0);
            if (v && v.readyState >= 2 && !still) {
                if (v.currentTime !== t.clock) { gl.bindTexture(gl.TEXTURE_2D, t.film); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); gl.generateMipmap(gl.TEXTURE_2D); if (v.currentTime < t.clock - 0.5) t.tear = Math.max(t.tear, 0.9); t.clock = v.currentTime; }
                t.got = 1;
            } else if (t.still) t.got = Math.max(t.got, still ? 1 : 0.999);
            // it slips when a page opens, when the film starts over, and now and then by itself
            if (still) t.tear = 0; else { t.tear = Math.max(0, t.tear - dt * (t.tear > 0.5 ? 2.2 : 1.4)); if ((t.next -= dt) < 0) { t.next = 5 + Math.random() * 7; t.tear = 0.45 + Math.random() * 0.3; } }
            const [from, to] = t.plates;
            press.onPlate(to, cols, rows);
            gl.useProgram(filter.p);
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, from.tex); gl.uniform1i(q.u_last, 1);
            gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.film); gl.uniform1i(q.u_film, 0);
            // the film fills the window, and the part that matters stays in it
            const z = c.zoom || 1, kw = Math.min(1, aspect / c.ratio) / z, kh = Math.min(1, c.ratio / aspect) / z;
            gl.uniform4f(q.u_crop, Math.max(0, Math.min(1 - kw, c.at[0] - kw / 2)), Math.max(0, Math.min(1 - kh, c.at[1] - kh / 2)), kw, kh);
            gl.uniform4f(q.u_tone, c.from, c.to, c.bend, c.crisp); gl.uniform3fv(q.u_light, c.light); gl.uniform3fv(q.u_dust, still ? [0, 0, 0] : c.dust); gl.uniform3fv(q.u_lamp, lamp);
            gl.uniform2f(q.u_grid, cols, rows); gl.uniform2f(q.u_was, Math.max(1, from.w), Math.max(1, from.h));
            // a trail per second, however many pictures there are in one
            const trail = still || t.size !== `${cols}x${rows}` ? 0 : c.trail ** (dt * 30);
            t.size = `${cols}x${rows}`;
            for (const [k, x] of [['u_time', still ? 1 : time], ['u_tear', t.tear], ['u_trail', trail], ['u_beat', beat], ['u_aspect', aspect], ['u_got', t.got ? 1 : 0], ['u_edge', edge], ['u_even', c.even], ['u_lamps', c.lamps || 0]]) gl.uniform1f(q[k], x);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            const p = heatOf(inks, dim);
            press.print(to, cols, rows, heat || p.heat, p.back, p.snow);
            t.plates.reverse();
        },
    };
}
export { TAPES };
