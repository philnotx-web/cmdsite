// An eye made of characters. Behind them is a real scene in 3D: an eyeball with a cornea in front of a
// hollow iris, two lids that slide over it, a fold of skin, one lamp and a window that mirrors in it.
// It's worked out once per character on the graphics card; a second pass prints the characters.

import { COMMON, makePrinter } from './print.js';

// one pixel is one character: r = how hot (dark red to bone), g = how dense, b = noise that isn't red
const SCENE = `${COMMON}
uniform vec2 u_grid, u_gaze, u_turn, u_mark;
uniform vec3 u_view;              // the middle of the picture and how high it is, in eyeballs
uniform float u_time, u_open, u_pupil, u_glow, u_wild, u_aspect;
out vec4 o;

const float R = 1.42, CORNEA = .9, REACH = .64, RIM = 1.262, IRIS = .605;
const float HALF = 1.37;           // half of how wide the eye is open from corner to corner
const vec3 C = vec3(0, 0, -.42);
const vec3 LAMP = normalize(vec3(-.42, .8, .85));

float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return v; }

// the edges of the lids over x, wide open and as they are now
float across(float x) { return clamp((x - .01) / HALF, -1., 1.); }
float line(float x) { return .1 * across(x); }
float upMax(float x) { float t = across(x); return line(x) + .545 * pow(max(0., 1. - pow(abs(t + .1 * (1. - t * t)), 1.8)), 1.) + .07 * u_gaze.y; }
float lowNow(float x) { float t = across(x); return line(x) - .37 * pow(max(0., 1. - pow(abs(t + .16 * (1. - t * t)), 1.75)), 1.05) + .05 * u_gaze.y; }
float upNow(float x) { return mix(lowNow(x) + .012, upMax(x), u_open); }
// above 0: skin. Below: you look at the eyeball
float slit(vec2 p) { return max(max(p.y - upNow(p.x), lowNow(p.x) - p.y), abs(p.x - .01) - HALF); }

float smax(float a, float b, float k) { float h = clamp(.5 + .5 * (a - b) / k, 0., 1.); return mix(b, a, h) + k * h * (1. - h); }
float crease(float x) { return upMax(x) + .165 + .02 * sin(x * 2.1); }
float skin(vec2 p) {
    float ball = R + .085, d = ball * ball - p.x * p.x * .93 - p.y * p.y;
    float z = C.z + sqrt(max(d, .0001));
    float face = .3 - .1 * p.x * p.x - .12 * p.y + .3 * exp(-pow((p.y - 1.05) / .34, 2.));
    z = smax(z, face, .3);
    float c = p.y - crease(p.x), w = u_open * smoothstep(1.5, .95, abs(p.x));
    z += w * (.15 * smoothstep(-.02, .07, c) * exp(-max(c, 0.) * 2.6) - .13 * exp(-pow((c + .05) / .06, 2.)));
    z -= .035 * exp(-pow((p.y - lowNow(p.x) + .27 + .05 * cos(p.x * 2.)) / .05, 2.));   // the fold under the eye
    return z;
}
bool inSkin(vec3 p) { return p.z < skin(p.xy) && p.z > C.z - .3 && slit(p.xy) > 0.; }
float lampAt(vec3 p) {
    float l = 1.;
    for (int i = 1; i < 8; i++) { vec3 q = p + LAMP * (float(i) * .075); l = min(l, .5 + 5. * (slit(q.xy) > 0. ? q.z - skin(q.xy) : 1.)); }
    return clamp(l, 0., 1.);
}

void main() {
    vec2 cell = floor(gl_FragCoord.xy), g = cell;
    float beat = floor(u_time * 14.);
    // torn: whole blocks of lines slip sideways
    float block = floor(g.y / 3.), tear = step(1. - .16 * u_wild, hash(vec2(block, beat))) * (hash(vec2(beat, block + 7.)) - .5);
    g.x += floor(tear * 22. * u_wild + (hash(vec2(g.y, beat * .5)) - .5) * 2.4 * u_wild);
    vec2 uv = (g + .5) / u_grid - .5;
    vec2 s = u_view.xy + vec2(uv.x * u_aspect, uv.y) * u_view.z;

    // the camera swings a little around the eye
    float cy = cos(u_turn.x), sy = sin(u_turn.x), cp = cos(u_turn.y), sp = sin(u_turn.y);
    mat3 turn = mat3(cy, 0, -sy, 0, 1, 0, sy, 0, cy) * mat3(1, 0, 0, 0, cp, sp, 0, -sp, cp);
    vec3 pivot = vec3(0, 0, .45), ro = pivot + turn * vec3(0, 0, 5.6), rd = normalize(turn * vec3(s, -5.05));

    float tone = 0., ink = 0., rnd = hash(cell + 3.1), other = 0.;
    vec3 look = normalize(vec3(u_gaze, 2.1)), U = normalize(cross(vec3(0, 1, 0), look)), V = cross(look, U);

    // through the air until there's skin. Around the eye there isn't anything to look for
    float t0 = (1.35 - ro.z) / rd.z, t1 = (-.35 - ro.z) / rd.z, dt = (t1 - t0) / 30., t = t0;
    bool lid = false, near = abs(s.x) < 1.95 && s.y > -1.35 && s.y < 1.3;
    for (int i = 0; near && i < 30; i++) { t += dt; if (inSkin(ro + rd * t)) { lid = true; break; } }
    vec3 oc = ro - C;
    float b = dot(oc, rd), disc = b * b - dot(oc, oc) + R * R, tb = near && disc > 0. ? -b - sqrt(disc) : 1e9;
    if (lid) { float a = t - dt, z = t; for (int i = 0; i < 6; i++) { float m = (a + z) * .5; if (inSkin(ro + rd * m)) z = m; else a = m; } t = z; if (tb < t) lid = false; }

    if (lid) {
        vec3 p = ro + rd * t;
        vec2 e = vec2(.012, 0);
        float rough = fbm(p.xy * vec2(9., 14.)) + .6 * fbm(vec2(p.x * 34. + p.y * 9., p.y * 7.));
        vec3 n = normalize(vec3(skin(p.xy - e) - skin(p.xy + e), skin(p.xy - e.yx) - skin(p.xy + e.yx), 2. * e.x));
        float light = max(0., dot(n, LAMP)) * lampAt(p + n * .02);
        float up = p.y - upNow(p.x), c = p.y - crease(p.x), low = lowNow(p.x) - p.y, shut = 1. - u_open;
        bool above = p.y > (upNow(p.x) + lowNow(p.x)) * .5;
        float side = smoothstep(1.6, 1.28, abs(p.x - .02) + .25 * (noise(p.xy * vec2(5., 16.)) - .4));
        float v;
        if (above) {
            // the fold over the lid, bright at its edge, frayed at the top like short hair
            float hair = noise(vec2(p.x * 62. - c * 26., c * 7.)), top = (.24 - .1 * u_wild) * (1. - .3 * abs(across(p.x))) + .09 * noise(vec2(p.x * 5., 3.)) + .13 * (hair - .5) + .11 * (rnd - .5) * smoothstep(.1, .24, c);
            float ends = smoothstep(1.36, .98, abs(p.x + .05) + .34 * (rnd - .5) + .2 * (noise(p.xy * vec2(4., 13.)) - .5)), fold = smoothstep(-.02, .012, c) * smoothstep(top, top * .72, c) * mix(ends, 1., .6 * u_glow);
            float dome = smoothstep(.0, .05, up) * smoothstep(top, top * .75, c) * shut;
            v = fold * (.5 + .4 * light) * mix(1., .1 + 1.35 * hair, smoothstep(.01, .15, c) * (.8 + .2 * u_wild - .5 * u_glow));
            v = max(v * (1. - .8 * shut), dome * (.3 + .55 * light + .2 * exp(-dot(p.xy - vec2(-.2, .22), p.xy - vec2(-.2, .22)) * 2.2)));
            v *= smoothstep(.0, mix(.02, .035, u_open), up);       // the lashes: a black edge
        } else {
            float reach = (.27 + .16 * noise(vec2(p.x * 5., 8.)) + .3 * u_glow) * (1. - .45 * across(p.x) * across(p.x)) + .06 * (rnd - .5);
            v = (.46 + .42 * light) * smoothstep(reach, reach * .5, low) + .2 * smoothstep(.05, .0, low);
            v += .75 * smoothstep(.6, .34, low) * smoothstep(.44, .66, fbm(p.xy * vec2(3., 7.) + 4.)) * smoothstep(.9, .5, abs(p.x + .15)) * (.4 + .9 * noise(p.xy * vec2(30., 60.)));   // a few marks further down
            v *= smoothstep(.0, .012, low);
        }
        v *= side * (.72 + .36 * rough);
        // a glowing iris throws its light on the skin around it
        float far = length((p.xy - look.xy * R) * vec2(.8, 1.));
        v += u_glow * (.7 * exp(-far * far * 1.5) * (.55 + .5 * rough) * smoothstep(.0, .03, above ? c + .14 : low)) * side;
        ink = v * 1.15; tone = .3 + v * .3 + .13 * smoothstep(.62, 1., light) * (above ? 1. : .4) + .1 * shut * light * (above ? 1. : 0.);
        tone = min(tone, .6 + .14 * shut);
    } else if (tb < 1e8) {
        vec3 p = ro + rd * tb, n = normalize(p - C);
        // the cornea stands out in front of the ball
        vec3 cc = C + look * REACH, oo = ro - cc;
        float cb = dot(oo, rd), cd = cb * cb - dot(oo, oo) + CORNEA * CORNEA;
        bool lens = false;
        if (cd > 0.) { vec3 q = ro + rd * (-cb - sqrt(cd)); if (dot(q - C, look) > RIM) { lens = true; p = q; n = normalize(q - cc); } }
        float under = upNow(p.x) - p.y, over = p.y - lowNow(p.x);
        float light = .62 + .42 * max(0., dot(n, LAMP)) * lampAt(p + n * .03), shade = smoothstep(.0, .2, under) * .55 + .45;
        float flesh = smoothstep(-.88, -1.1, p.x + .06 * sin(p.y * 14.)) + .85 * smoothstep(.92, 1.2, p.x + .08 * sin(p.y * 11.));
        // the white: bone, with veins that come from the corners
        vec2 w = p.xy * vec2(1.5, 2.6) + 1.2 * vec2(fbm(p.xy * 2.6 + 3.), fbm(p.xy * 2.6 + 9.));
        float vein = pow(1. - abs(2. * fbm(w * 1.25 + 1.7) - 1.), 7.) + .7 * pow(1. - abs(2. * fbm(w * 2.6 + 8.) - 1.), 11.);
        float away = smoothstep(.45, 1.15, length(p.xy - look.xy * R)), white = light * shade * (1.08 - .16 * away * away) - .16 * smoothstep(.45, .75, fbm(p.xy * vec2(1.8, 4.) + 21.)) * away;
        white -= vein * (.26 + .42 * away) + flesh * .5 + .16 * smoothstep(.16, .0, over);
        tone = mix(.3 + .68 * white, .47 + .1 * white, flesh); ink = max(.6, white + .2);
        float bad = smoothstep(.5, .53, fbm(p.xy * vec2(2.3, 2.9) + vec2(2.6 + look.x * 3., 1.2)));   // torn: blood in it
        tone = mix(tone, .34, bad * u_wild); ink = mix(ink, .62, bad * u_wild);
        tone += .1 * u_wild * (1. - bad);
        if (lens) {
            vec3 into = refract(rd, n, .75), q = p + into * ((RIM - .03 - dot(p - C, look)) / dot(into, look)) - C;
            vec2 k = vec2(dot(q, U), dot(q, V)) / IRIS;
            float r = length(k), a = atan(k.y, k.x), hole = u_pupil;
            float bend = a + .05 * sin(r * 9. + a * 6.), fine = noise(vec2(cos(bend), sin(bend)) * 11. + r * 1.5), wide = noise(vec2(cos(bend), sin(bend)) * 5.2 + 9. + r * .9), edge = 1. - .07 * pow(noise(vec2(cos(a), sin(a)) * 7. + 3.), 1.4) * (1. - max(u_wild, u_glow * .8));
            // the fibres: solid around the pupil, torn open further out
            float f = smoothstep(hole + .03, hole + .22, r), gap = 0.;
            for (int j = 0; j < 2; j++) {
                float count = 47. - 18. * float(j), at = (a / 6.2832 + .5) * count + .5 * sin(r * 6. + float(j) * 2.) + float(j) * .37, id = mod(floor(at), count);
                float from = hole + .08 + (1. - hole) * .5 * hash(vec2(id, 3. + float(j))), till = from + .35 + .9 * hash(vec2(id, 5. + float(j)));
                float thick = (.22 + .46 * hash(vec2(id, 7. + float(j)))) * smoothstep(from, from + .2, r) * smoothstep(till + .1, till, r) * step(.2 + .3 * float(j), hash(vec2(id, 1.7 + float(j))));
                gap = max(gap, step(abs(fract(at) - .5 + .3 * (fine - .5)), thick * .62));
            }
            gap *= f;
            gap *= (1. - u_wild) * (1. - step(r, .62 + .3 * wide) * step(.3, u_glow));
            float ring = smoothstep(edge, edge - .03, r * mix(1., .9, u_wild));
            float inside = r < 1. ? 1. : 0.;
            float lum = (.86 + .1 * light + .1 * fine) * ring * (1. - gap);
            float pit = mix(smoothstep(hole + .012, hole, r), 0., u_wild);
            // torn: a slit, cut into pieces that don't line up
            float piece = floor(g.y / 4.), slip = (hash(vec2(piece, floor(u_time * 5.))) - .5) * .36 * step(.78, hash(vec2(floor(u_time * 5.), piece)));
            vec2 z = k - vec2(slip * .8, 0); float tall = .5;
            float cat = step(abs(z.x), .095 * sqrt(max(0., 1. - pow(z.y / tall, 2.)))) * step(abs(z.y), tall);
            pit = max(pit, cat * u_wild);
            lum *= 1. - pit;
            float ember = u_glow * smoothstep(hole * .52, hole * .3, r + .05 * (fine - .5)) * (1. - u_wild);
            float hot = .505 + .035 * u_glow + .03 * u_wild;
            float dark = (1. - lum) * inside;
            tone = mix(tone, hot, inside); ink = mix(ink, lum * (.85 + .15 * shade), inside);
            if (r > edge && r < 1. && u_wild < .5) ink = min(ink, .1);
            if (ember > .1) { ink = max(ink, ember * (.42 + .3 * noise(cell * .9 + beat))); tone = .42; }
            // a small cross where it's looking
            vec2 m = abs(cell - u_mark); if (pit > .5 && ((m.x < 1.5 && m.y < .5) || (m.y < 1.5 && m.x < .5))) { ink = .75; tone = .5; }
            // the window behind you: two by two panes in the mirror of the cornea
            vec2 wn = (n.xy - vec2(-.25, .25) - look.xy * .12) / vec2(.125, .098); wn.x -= wn.y * .06;
            vec2 pane = abs(wn);
            if (max(pane.x, pane.y) < 1. && pane.x > .07 && pane.y > .09) { ink = 1.; tone = mix(.93, 1., step(wn.y, 0.)) - .1 * u_wild; }
        }
        // where the lids touch the ball it's wet and dark
        ink *= smoothstep(.0, .03, under) * smoothstep(-.004, .004 + .03 * noise(vec2(p.x * 9., 2.)), over);
    }

    // torn: sparks around it, a few lines of snow, short scratches
    vec2 cellAt = cell + vec2(u_time * 1.7, -u_time * 2.6), hut = floor(cellAt / vec2(9., 5.)), spot = floor(vec2(hash(hut), hash(hut + 5.)) * vec2(9., 5.));
    float ring = length(s * vec2(.62, 1.));
    if (ink < .2 && all(equal(floor(mod(cellAt, vec2(9., 5.))), spot)) && hash(hut + 9.) < u_wild * .55 * smoothstep(1.35, .7, ring) + .02 * smoothstep(1.2, .8, ring) && hash(hut + floor(u_time * 6.)) > .25) { ink = .3 + .5 * hash(hut + 2.); tone = .62; other = .35; }
    float snow = floor(fract(u_time * .23 + floor(u_time * .7) * .37) * u_grid.y);
    if (u_wild > .3 && hash(vec2(floor(u_time * 1.4), 4.)) > .5 && abs(cell.y - snow) < 1.6 && hash(cell + beat) > .28) { ink = .3 + .5 * rnd; tone = .7; other = .9; }
    float scratch = hash(vec2(cell.y, beat + 40.));
    if (u_wild > .3 && scratch > .985) { float from = hash(vec2(beat, cell.y)) * u_grid.x; if (cell.x > from && cell.x < from + 26.) { ink = .55; tone = .5; } }

    // too dark means nothing at all, with a frayed edge: that's what makes it look cut out
    float least = .2 + .11 * (rnd - .5);
    ink = ink < least ? 0. : clamp(.12 + (ink - .2) * 1.7, .1, 1.);
    o = vec4(clamp(tone, 0., 1.), ink, other, rnd);
}`;

// from the darkest to the brightest: red, and the same in blue
export const HEAT = [0.13, 0.008, 0.004, 0.47, 0.03, 0.012, 1, 0.125, 0.03, 1, 0.4, 0.13, 1, 0.73, 0.42, 1, 0.93, 0.72];
const COLD = [0.008, 0.03, 0.17, 0.016, 0.13, 0.58, 0.05, 0.4, 1, 0.2, 0.62, 1, 0.54, 0.83, 1, 0.86, 0.97, 1];

export function makeEye() {
    const press = makePrinter();
    if (!press) return null;
    const { gl, canvas, room, lost, onto } = press;
    let scene;
    try { scene = press.build(SCENE); } catch (e) { console.warn('The eye stays shut:', e.message); return null; }
    const plate = press.plate(), s = scene.at;
    return {
        canvas, room, lost, onto,
        // cold: from red (0) to blue (1)
        draw({ w, h, dpr, char, time, gaze, open, pupil, glow, wild, turn, view, cold = 0 }) {
            if (lost()) return;
            const { cols, rows, aspect } = press.size(w, h, char, dpr);
            press.onPlate(plate, cols, rows);
            gl.useProgram(scene.p);
            gl.uniform2f(s.u_grid, cols, rows); gl.uniform2f(s.u_gaze, gaze[0], gaze[1]); gl.uniform2f(s.u_turn, turn[0], turn[1]);
            gl.uniform3f(s.u_view, view[0], view[1], view[2]);
            gl.uniform2f(s.u_mark, Math.floor(cols * (0.5 + (gaze[0] * 0.78 - view[0]) / (view[2] * aspect))) + 2, Math.floor(rows * (0.5 + (gaze[1] * 0.78 - view[1]) / view[2])));
            for (const [k, v] of [['u_time', time], ['u_open', open], ['u_pupil', pupil], ['u_glow', glow], ['u_wild', wild], ['u_aspect', aspect]]) gl.uniform1f(s[k], v);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            press.print(plate, cols, rows, HEAT.map((v, i) => v + (COLD[i] - v) * cold), [0, 0, 0], [0.82 - 0.14 * cold, 0.74 + 0.04 * cold, 0.72 + 0.14 * cold]);
        },
    };
}

// What the eye does by itself: it looks around, blinks, starts to glow, comes apart, and calms down
// again. The pointer catches its attention; the mood is the status on Discord.
const ROUND = [['look', 6], ['glow', 3.8], ['wild', 3.6], ['look', 3.4]], LENGTH = ROUND.reduce((a, r) => a + r[1], 0);
export function makeMind() {
    const s = { gaze: [0, 0], open: 0, pupil: 0.44, glow: 0, wild: 0, turn: [0, 0], time: 0 };
    let at = 0, was = 'look', since = 0, blink = 1, next = 2.6, aim = [0, 0], stay = 0.7, lids = 0, poked = 0;
    const near = (v, to, rate, dt) => v + (to - v) * Math.min(1, dt * rate);
    return {
        state: s,
        poke() { blink = 0; poked = 2.4; },
        step(dt, { look = null, mood = 'online', beat = 0, still = false }) {
            const asleep = mood === 'offline', tired = mood === 'idle';
            if (still) { Object.assign(s, { gaze: [0.05, 0.02], open: asleep ? 0.7 : 1, pupil: 0.44, glow: 0, wild: 0, turn: [0.08, 0.02], time: 1 }); return s; }
            s.time += dt; at = (at + dt) % LENGTH; since += dt; poked = Math.max(0, poked - dt);
            let left = at, now = 'look';
            for (const [name, long] of ROUND) { if (left < long) { now = name; break; } left -= long; }
            if (mood === 'dnd' && now === 'glow') now = 'wild';
            if (poked > 0) now = 'wild';
            if (now !== was) { was = now; since = 0; blink = 0; }
            // blinking: down fast, up slower
            blink += dt; next -= dt;
            if (next < 0) { blink = 0; next = (tired || asleep ? 1.6 : 2.4) + Math.random() * 3.2; }
            const shut = blink < 0.09 ? blink / 0.09 : blink < 0.15 ? 1 : Math.max(0, 1 - (blink - 0.15) / 0.24), awake = asleep ? (look ? 1 : 0.7 + 0.06 * Math.sin(s.time * 0.9)) : tired ? 0.86 + 0.05 * Math.sin(s.time * 0.7) : 1;
            lids = near(lids, awake, asleep ? 4 : 7, dt);
            s.open = lids * (1 - shut * shut * (3 - 2 * shut));
            // the look jumps, like a real one
            stay -= dt;
            if (look) { aim = [Math.max(-0.82, Math.min(0.82, look[0])), Math.max(-0.42, Math.min(0.42, look[1]))]; stay = 0.5; } else if (stay < 0) { aim = Math.random() < 0.3 ? [0, 0] : [(Math.random() * 2 - 1) * 0.76, (Math.random() * 2 - 1) * 0.26]; stay = 0.7 + Math.random() * 1.9; }
            for (const i of [0, 1]) { s.gaze[i] = near(s.gaze[i], aim[i] + 0.012 * Math.sin(s.time * (7 + i * 4)), 13, dt); s.turn[i] = near(s.turn[i], (i ? 0.16 : -0.3) * aim[i] + 0.05 * Math.sin(s.time * 0.6 + i), 2.4, dt); }
            // dark opens the pupil, the glow closes it first and then lets it grow
            const wide = now === 'glow' ? (since < 1.1 ? 0.22 : 0.52) : 0.43 + 0.035 * Math.sin(s.time * 1.1);
            s.pupil = near(s.pupil, wide + beat * 0.12, now === 'glow' ? 4 : 5, dt);
            s.glow = near(s.glow, now === 'glow' ? 1 : 0, 3.2, dt);
            s.wild = near(s.wild, now === 'wild' ? 1 : 0, 11, dt);
            return s;
        },
    };
}
