// A flock of birds over a lake after sunset. Each bird is one point. They all follow the same path, but
// the news of a turn takes a while to get from one end of the flock to the other, so it bends, folds and
// tears like a cloth in the wind; the closer they are together, the darker the cloth. The lake mirrors
// all of it, and reeds stand in front. The pointer is a hawk.

const SKY = (COMMON) => `${COMMON}
uniform vec2 u_size; uniform float u_time, u_look, u_flash; uniform sampler2D u_flock;
out vec4 o;
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 6; i++) { v += a * noise(p); p = rot(.5) * p * 2.05 + 11.3; a *= .5; } return v; }
const float SHORE = -.52;
// p: x to the right, y up, the horizon at SHORE
vec3 sky(vec2 p) {
    float h = p.y - SHORE; vec2 sun = vec2(.52 - u_look, SHORE - .03);
    float glow = exp(-length((p - sun) * vec2(.55, 1.5)) * 1.7), core = exp(-length((p - sun) * vec2(1., 2.3)) * 5.5);
    vec3 c = mix(vec3(.98, .42, .16), vec3(.62, .17, .24), smoothstep(.02, .34, h)); c = mix(c, vec3(.25, .15, .40), smoothstep(.2, .8, h)); c = mix(c, vec3(.05, .07, .22), smoothstep(.7, 1.6, h));
    c = c * (.55 + .75 * glow) + vec3(1., .62, .25) * .65 * core;
    // clouds lie flat: far away they're thin lines. They're lit from below, from behind the hills
    float far = 1. / (h * 1.15 + .16); vec2 q = vec2((p.x + u_look) * far * .8, far * 2.1) + vec2(u_time * .010, 0);
    float d = fbm(q * vec2(1., 1.5) + .7 * fbm(q * 1.3 + 4.)), e = fbm((q + vec2(-.05, .16)) * vec2(1., 1.5) + .7 * fbm(q * 1.3 + 4.));
    float body = smoothstep(.47, .72, d) * smoothstep(.0, .12, h), lit = clamp((d - e) * 5. + .35, 0., 1.);
    vec3 cloud = mix(vec3(.13, .07, .17), mix(vec3(1., .40, .22), vec3(1., .72, .42), core * 2.), lit * (.32 + .85 * glow)); cloud = mix(cloud, vec3(.06, .055, .15), smoothstep(.45, 1.3, h) * .75);
    c = mix(c, cloud, body * .88);
    // high up, thin streaks
    float streak = smoothstep(.5, .85, fbm(vec2((p.x + u_look) * 1.4 + p.y * 1.2, p.y * 9.) + 40.)) * smoothstep(.35, .8, h); c += vec3(.30, .11, .16) * streak * .5 * (.4 + glow);
    vec2 st = floor(p * u_size.y * .45) * .7317 + .31; c += vec3(.7, .75, 1.) * step(.9982, hash(st)) * smoothstep(.75, 1.3, h) * (1. - body) * (.5 + .5 * sin(u_time * 2. + hash(st + 3.) * 40.));
    return c + vec3(.8, .85, 1.) * u_flash * body * .8;
}
// three rows of hills with mist between them, the first one with trees
vec3 land(vec2 p, vec3 c) {
    float x = p.x + u_look * .4, h = p.y - SHORE;
    float a = .115 + .11 * (noise(vec2(x * 1.5 + 3., 1.)) - .3) + .03 * noise(vec2(x * 6., 2.)), b = .066 + .07 * (noise(vec2(x * 2.3 + 9., 4.)) - .3) + .014 * noise(vec2(x * 13., 5.));
    float t = .018 + .022 * noise(vec2(x * 4., 8.)) + .024 * pow(noise(vec2(x * 60., 9.)), 1.5) * (.4 + noise(vec2(x * 7., 3.))) + .010 * noise(vec2(x * 190., 2.)), e = 1.5 / u_size.y;
    c = mix(c, mix(vec3(.24, .10, .20), vec3(.55, .22, .20), smoothstep(.12, .0, h)), smoothstep(e, -e, h - a) * .86);
    c = mix(c, mix(vec3(.11, .05, .12), vec3(.36, .14, .17), smoothstep(.07, .0, h)), smoothstep(e, -e, h - b) * .93);
    return mix(c, vec3(.022, .014, .03), smoothstep(e, -e, h - t));
}
float flock(vec2 uv) { return texture(u_flock, uv).r; }
void main() {
    vec2 uv = gl_FragCoord.xy / u_size, p = (uv - .5) * vec2(u_size.x / u_size.y, 1.) * 2.;
    vec3 c;
    if (p.y > SHORE) { c = sky(p); c *= 1. - .93 * min(1., flock(uv)); c = land(p, c); } else {
        // the lake: the world upside down, shaken by small waves that get bigger towards you
        float deep = (SHORE - p.y) / (1. + SHORE), z = 1. / (deep + .045); vec2 w = vec2((p.x + u_look) * z * 1.6, z * 5.);
        float a = noise(w * vec2(1., 1.6) + vec2(u_time * .32, u_time * .9)) - .5, b = noise(w * vec2(2.6, 4.2) + vec2(-u_time * .4, u_time * 1.4)) - .5, s = noise(w * vec2(6., 11.) + vec2(u_time * .5, -u_time * 2.)) - .5;
        float calm = smoothstep(.25, .6, noise(vec2(p.x * 1.3 + u_time * .02, z * .7))), shake = (a * .55 + b * .32 + s * .16) * mix(.35, 1., calm);
        vec2 m = vec2(p.x + shake * .035 * (.4 + deep), 2. * SHORE - p.y + shake * .17 * (.25 + deep));
        vec3 r = sky(m); vec2 mu = vec2(m.x / (u_size.x / u_size.y), m.y) * .5 + .5; r *= 1. - .85 * min(1., flock(mu)); r = land(m, r);
        float steep = .5 + .5 * smoothstep(1.1, 0., deep);
        c = r * vec3(.74, .72, .84) * steep + vec3(.01, .012, .03);
        c += vec3(1., .55, .25) * .55 * smoothstep(.16, .42, s + a * .5) * exp(-abs(p.x - .52 + u_look + shake * .3) * 2.6) * (.35 + deep);
    }
    // the far shore is in the mist
    c += vec3(.55, .25, .18) * .30 * exp(-pow((p.y - SHORE) / .035, 2.)) * (.6 + .5 * noise(vec2(p.x * 2.4 + u_time * .05, 3.)));
    float v = length(p * vec2(.42, .55)); c *= 1. - .55 * smoothstep(.55, 1.2, v);
    c = c * (1. + c * .15) / (1. + c * .32) * 1.16;
    o = vec4(pow(max(c, 0.), vec3(.88)), 1);
}`;

const BIRD = (COMMON) => `${COMMON}
uniform vec2 u_size; uniform float u_time, u_count, u_unit, u_fright, u_beat, u_wide; uniform vec3 u_hawk;
out float v_dark;
// chance out of whole numbers: with this many birds a sine runs out of digits, and thousands land on one spot
vec3 h3(uint n) { uvec3 v = uvec3(n, n * 7919u + 17u, n ^ 0x9E3779B9u) * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3(v >> 8u) / 16777216.; }
float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); vec2 a = i.xy + i.z * vec2(37., 17.), b = a + vec2(37., 17.); vec2 u = f.xy; float x = mix(mix(hash(a), hash(a + vec2(1, 0)), u.x), mix(hash(a + vec2(0, 1)), hash(a + 1.), u.x), u.y), y = mix(mix(hash(b), hash(b + vec2(1, 0)), u.x), mix(hash(b + vec2(0, 1)), hash(b + 1.), u.x), u.y); return mix(x, y, f.z) - .5; }
vec3 flow(vec3 p) { return vec3(n3(p), n3(p + 31.4), n3(p + 67.9)); }
vec3 path(float t) { return vec3(.52 * u_wide * sin(t * .23) + .26 * u_wide * sin(t * .51 + 1.), .20 + .14 * sin(t * .37 + .6) + .07 * sin(t * .83), .45 * cos(t * .29)); }
void main() {
    uint id = uint(gl_VertexID); vec3 r = h3(id), q = h3(id + 600011u);
    // the flock is a cloth: long, and twisted along its length. Where it stands on edge, all of them are
    // behind each other and it's black; where it lies flat, the sky shines through
    float a = r.x * 6.2832, d = sqrt(r.y), thick = r.z + q.z - 1.; vec2 at = vec2(cos(a), sin(a)) * d;
    // the turn travels through it
    float t = u_time - at.x * .75 - q.x * .05;
    vec3 c = path(t), ahead = path(t + .25) - c; float turn = atan(ahead.y, abs(ahead.x) + .10) * .45 + .22 * sin(t * .31);
    float u = at.x, reach = .80 + .16 * sin(t * .31), wide = .40 + .14 * sin(u * 2.6 + t * .43) + .08 * sin(t * .29 + 2.), twist = 1.35 * sin(u * 1.9 - t * .52) + .75 * sin(t * .27 + 1.) + .45 * sin(u * 3.9 + t * .37), v = at.y + .05 * sin(at.y * 7. + u * 5. - t * .8);
    vec3 s = vec3(u * reach + .16 * v * sin(t * .4 + u * 2.), .17 * sin(u * 2.5 - t * .68) * (.35 + abs(u)) + v * wide * cos(twist), v * wide * 1.3 * sin(twist) + .25 * sin(u * 2. + t * .3));
    s += .20 * flow(vec3(at * 1.2, t * .23)) + .055 * flow(vec3(at * 2.7 + 5., t * .37)) + .014 * flow(vec3(at * 6. + 9., t * .5));
    s += (q + fract(q * 7.13) + fract(q * 17.7) - 1.5) * (.024 + .06 * d * d * d) + vec3(0, .02, .05) * thick + .005 * sin(q * 60. + u_time * (3. + q * 4.));
    s.xy = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * s.xy; s *= mix(.72, 1., smoothstep(.5, 1.2, u_wide));
    // a few can't keep up
    if (q.y > .985) s += (q.zxy - .5) * vec3(1.1, .55, .4) * (.5 + .5 * sin(u_time * .3 + q.z * 9.));
    vec3 p = c + s * (1. + .10 * u_beat);
    // from the hawk they all want to get away, the nearest ones first
    vec2 to = p.xy - u_hawk.xy; float far = length(to), fear = u_hawk.z * exp(-far * far * 7.) + u_fright * exp(-far * far * 1.8);
    p.xy += to / max(far, .03) * fear * .34; p.z += fear * .2 * (q.x - .5);
    p.y = max(p.y, -.40 + .04 * q.z);
    float deep = clamp(2.6 / (2.6 + p.z), .72, 1.45);
    vec2 on = p.xy * deep;
    gl_Position = vec4(on.x * u_size.y / u_size.x, on.y, 0, 1);
    // seen from the side a bird is a line, from above it's a pair of wings
    float flap = .5 + .5 * sin(u_time * (13. + 5. * q.x) + q.y * 40.), bank = .5 + .5 * sin(t * 1.2 + at.x * 4. + at.y * 2.5), size = u_unit * deep * (.85 + .40 * bank + .30 * flap);
    gl_PointSize = max(1., size); v_dark = min(1., size) * (.31 + .36 * bank);
}`;
const DOT = `#version 300 es
precision highp float; in float v_dark; out vec4 o;
void main() { o = vec4(v_dark, 0, 0, v_dark); }`;

// the reeds in front: each blade a ribbon that the wind bends
const REED = (COMMON) => `${COMMON}
uniform vec2 u_size; uniform float u_time, u_count, u_side;
out vec2 v;
void main() {
    float i = float(gl_InstanceID), s = float(gl_VertexID / 2) / 11., e = float(gl_VertexID & 1) * 2. - 1.; vec2 a = vec2(hash(vec2(i, 1.7)), hash(vec2(i, 5.1))), b = vec2(hash(vec2(i, 9.4)), hash(vec2(i, 12.9)));
    float wide = u_size.x / u_size.y, k = pow(a.x, 1.7), x = (a.y < .56 ? -1. : 1.) * (wide * 1.04 - k * (wide * .62)), high = (.62 - .42 * k) * (.35 + .8 * b.x);
    bool head = b.y > .86; if (head) high *= 1.12;
    float wind = .5 + .5 * noise(vec2(x * 1.1 - u_time * .55, 2.)), lean = (a.y - .5) * .9 + (wind - .45) * .55 + .03 * sin(u_time * 2.1 + i);
    vec2 at[2];
    for (int j = 0; j < 2; j++) { float q = clamp(s + float(j) * .04 - .02, 0., 1.); at[j] = vec2(x + high * lean * (.25 * q + .75 * q * q), -1.04 + high * (q - .22 * abs(lean) * q * q)); }
    vec2 dir = normalize(at[1] - at[0]), n = vec2(-dir.y, dir.x); float px = 2. / u_size.y, w = head ? .0022 + .0085 * smoothstep(.80, .83, s) * smoothstep(.985, .95, s) : .0062 * (.5 + .7 * b.x) * pow(1. - s * .97, .7), half_ = max(w, px * .5) + px * .5;
    vec2 p = (at[0] + at[1]) * .5 + n * e * half_; v = vec2(e * half_ / px, w / px);
    gl_Position = vec4(p.x / wide, p.y, 0, 1);
}`;
const BLADE = `#version 300 es
precision highp float; in vec2 v; out vec4 o;
void main() { o = vec4(.010, .007, .016, clamp(v.y + .5 - abs(v.x), 0., 1.)); }`;

export function makeBirds({ gl, program, target, fill, COMMON }) {
    const sky = program(null, SKY(COMMON)), bird = program(BIRD(COMMON), DOT), reed = program(REED(COMMON), BLADE), flock = target();
    let time = 20, hawk = [0, 0, 0], fright = 0, flash = 0, look = 0, first = true;
    return {
        poke(x, y) { fright = 1; hawk[0] = x; hawk[1] = y; first = true; },
        draw({ to, w, h, aspect, unit, dt, mouse, near, beat, still }) {
            time += still ? 0 : dt; fright *= Math.exp(-dt * 1.1); flash *= Math.exp(-dt * 5);
            const x = (mouse[0] * 2 - 1) * aspect, y = mouse[1] * 2 - 1, k = Math.min(1, dt * 5);
            if (first) { hawk = [x, y, hawk[2]]; first = false; }
            hawk[0] += (x - hawk[0]) * k; hawk[1] += (y - hawk[1]) * k; hawk[2] += (near - hawk[2]) * Math.min(1, dt * 3);
            look += (((mouse[0] - 0.5) * 0.12 * near + 0.05 * Math.sin(time * 0.07)) - look) * Math.min(1, dt * 1.5);
            const count = Math.round(Math.min(140000, 66000 * Math.sqrt((w * h) / 4e5)));
            flock.size(w, h); flock.on(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
            gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            bird.set({ u_size: [w, h], u_time: time, u_count: count, u_unit: Math.max(0.75, unit), u_fright: fright, u_beat: beat, u_hawk: hawk, u_wide: Math.min(1.25, aspect * 0.75) });
            gl.drawArrays(gl.POINTS, 0, count);
            gl.disable(gl.BLEND); to.on();
            sky.set({ u_size: [w, h], u_time: time, u_look: look, u_flash: flash, u_flock: flock }); fill();
            gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            const n = Math.round(150 * Math.max(0.6, aspect)); reed.set({ u_size: [w, h], u_time: time, u_count: n }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 24, n);
        },
    };
}
