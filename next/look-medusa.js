// A jellyfish far below the surface. It's a thin skin that only shows where you look along it, so the
// light adds up: the bell with its canals, four arms like torn lace, and the threads at its edge. Each
// part of a thread is where the body was a moment ago, which is why they swing after it. Small ones swim
// further away, and dust sinks through the light.

const BODY = `
uniform vec2 u_size; uniform float u_time, u_seed, u_scale, u_aspect; uniform vec3 u_at, u_shy;
// it pulls itself together fast and opens slowly
float pulse(float t) { float f = fract(t * .36 + u_seed); return smoothstep(0., .26, f) * (1. - smoothstep(.20, .95, f)); }
float push(float t) { float x = t * .36 + u_seed, f = fract(x); return smoothstep(.05, .75, f) - f; }
vec3 bell(float u, float a, float t) {
    float p = pulse(t - u * .22), th = u * 1.98, edge = smoothstep(.70, 1., u);
    float r = sin(th) * (1. + .12 * u) * (1. - .36 * p * smoothstep(.05, .95, u)) + .13 * (1. - p) * edge, y = cos(th) * .74 * (1. + .26 * p) - .02;
    float lobe = cos(a * 16.); r *= 1. + .045 * edge * lobe; y -= .055 * edge * (.5 + .5 * lobe) + .03 * edge * sin(a * 5. + t * 1.7);
    r *= 1. + .022 * sin(a * 3. + t * .9) * u + .014 * sin(a * 7. - t * 1.3 + u * 6.) * u;
    return vec3(r * cos(a), y, r * sin(a));
}
mat3 lean(float t) {
    float a = -.34 + .30 * sin(t * .19 + u_seed * 9.) + .10 * sin(t * .47), b = -.42 + .16 * sin(t * .23 + 1. + u_seed * 5.), s = sin(a), c = cos(a), q = sin(b), k = cos(b);
    return mat3(c, s, 0, -s, c, 0, 0, 0, 1) * mat3(1, 0, 0, 0, k, q, 0, -q, k);
}
vec3 way(float t) { return vec3(.24 * sin(t * .17 + u_seed * 7.), .12 * sin(t * .23 + u_seed * 3.) + .16 * push(t), .3 * sin(t * .13)); }
// from the body, as it was at a time t, into the picture
vec3 place(vec3 p, float t) { vec3 q = lean(t) * p * u_scale + way(t) * u_scale * 1.2 + u_at; vec2 d = q.xy - u_shy.xy; q.xy += normalize(d + 1e-4) * u_shy.z * .16 * exp(-dot(d, d) * 6.); return q; }
float deep(vec3 q) { return 3.4 / (3.4 + q.z); }
vec4 put(vec3 q) { vec2 v = q.xy * deep(q); return vec4(v.x / u_aspect, v.y, 0, 1); }
`;
const SHEER = (COMMON) => `${COMMON}
${BODY}
uniform float u_rows, u_cols; out vec3 v_n, v_e; out vec4 v_at;
void main() {
    float i = float(gl_InstanceID + (gl_VertexID & 1)), j = float(gl_VertexID >> 1), u = i / u_rows, a = j / u_cols * 6.28318;
    vec3 p = bell(max(u, .001), a, u_time), pu = bell(max(u, .001) + .01, a, u_time), pa = bell(max(u, .001), a + .01, u_time), n = lean(u_time) * normalize(cross(pu - p, pa - p) + 1e-6);
    vec3 q = place(p, u_time); v_n = n; v_e = normalize(vec3(q.xy, q.z - -3.4) ); v_at = vec4(u, a, p.y, pulse(u_time - u * .22));
    gl_Position = put(q);
}`;
const SKIN = (COMMON) => `${COMMON}
in vec3 v_n, v_e; in vec4 v_at; uniform float u_dim, u_flash, u_glow, u_seed; out vec4 o;
float sq(float x) { return x * x; }
float line(float x, float w) { return exp(-sq(x / w)); }
void main() {
    float u = v_at.x, a = v_at.y, face = abs(dot(normalize(v_n), normalize(v_e))), rim = pow(1. - face, 2.6);
    vec2 d = vec2(cos(a), sin(a)) * u;
    // canals: sixteen from the middle, that split up near the edge
    float s = fract(a / 6.28318 * 16.) - .5, half_ = abs(abs(s) - .25), k = smoothstep(.35, .5, u), veins = line(s, .035 / max(u, .2)) * smoothstep(.12, .3, u) + line(mix(.25, half_, k) , .03) * k * .8 + line(abs(half_ - .12), .018) * smoothstep(.62, .8, u) * .7;
    float cloth = .55 + .45 * noise(d * 9. + u_seed * 20.) + .30 * (noise(d * 34.) - .5) + .22 * (noise(d * 90.) - .5), dots = smoothstep(.80, .92, noise(d * 46. + 9.)) * smoothstep(.2, .5, u);
    // four horseshoes under the bell
    float r = u * 1.98, b = abs(mod(a + .2, 1.5708) - .7854), shoe = line(length(vec2((r - .52) * 1.0, b * .52)) - .19, .055) * smoothstep(-.02, .10, r - .36 + b * .1), fill = line(length(vec2((r - .52), b * .52)), .16) * .35;
    vec3 blue = vec3(.36, .46, .95), rose = vec3(1., .46, .62), pale = vec3(.88, .86, 1.);
    vec3 c = mix(blue, pale, rim * .8) * (.05 + .30 * pow(1. - face, 1.4) + .34 * rim) * cloth;
    c += mix(rose, pale, .35) * veins * (.17 + .22 * rim) * cloth + pale * dots * .16;
    c += (rose * vec3(1., .72, .80) * shoe * .55 + vec3(.9, .3, .5) * fill * .5) * (.6 + .6 * noise(d * 40.));
    c += pale * line(u - .985, .014) * .17 * (.5 + noise(d * 60.)) + rose * line(u - .93, .035) * .15;
    c *= 1. + .5 * v_at.w + u_glow * .7; c += vec3(.35, .9, 1.) * u_flash * exp(-sq((u - (1. - u_flash) * 1.7) / .22)) * (.3 + veins + rim);
    o = vec4(c * u_dim, 1);
}`;
// the arms: ruffled ribbons
const LACE = (COMMON) => `${COMMON}
${BODY}
uniform float u_rows, u_arm, u_long; out vec3 v; out float v_face;
vec3 arm(float s, float w, float t) {
    float a = u_arm * 1.5708 + .6, back = t - s * 1.9;
    vec3 p = vec3(cos(a), 0, sin(a)) * (.13 + .10 * sin(s * 3.)) + vec3(0, .30 - .22 * pulse(back) * s - u_long * s, 0);
    float g = s * u_long; p.x += (.10 * sin(g * 2.6 - t * 1.05 + a * 2.) + .05 * sin(g * 5.3 - t * 1.6 + a)) * smoothstep(0., .5, s) * (.6 + g * .5); p.z += .13 * cos(g * 2.2 - t * .9 + a * 3.) * smoothstep(0., .5, s) * (.6 + g * .4);
    float wide = (.055 + .15 * smoothstep(0., .12, s) * pow(1. - s, .7)) * (.75 + .5 * noise(vec2(s * 9. + u_arm * 7., 1.))), turn = a + 2.2 * s + .8 * sin(g * 1.7 - t * .5 + a);
    vec3 side = vec3(cos(turn), .12 * sin(turn * 2.), sin(turn)), out_ = vec3(-sin(turn), 0, cos(turn));
    float e = abs(w); p += side * w * wide * (1. + .25 * sin(s * 90. + w * 2.)); p += out_ * e * e * wide * (.62 * sin(s * 62. - t * 2.2 + w * 2.6 + u_arm * 4.) + .40 * sin(s * 131. - t * 3. + w * 5.)); p.y += e * wide * .35 * sin(s * 96. + w * 4. + u_arm);
    return p;
}
void main() {
    float s = float(gl_InstanceID + (gl_VertexID & 1)) / u_rows, w = float(gl_VertexID >> 1) / 12. * 2. - 1.;
    vec3 p = arm(s, w, u_time), ps = arm(s + .004, w, u_time), pw = arm(s, w + .05, u_time), n = normalize(cross(ps - p, pw - p) + 1e-6);
    vec3 q = place(p, u_time - s * 1.5); v = vec3(s, w, u_arm); v_face = abs(n.z); gl_Position = put(q);
}`;
const THREAD = (COMMON) => `${COMMON}
in vec3 v; in float v_face; uniform float u_dim, u_flash, u_glow; out vec4 o;
void main() {
    float e = abs(v.y), rim = pow(1. - v_face, 2.), n = noise(vec2(v.x * 70., v.y * 5. + v.z * 9.)), fine = noise(vec2(v.x * 260., v.y * 14.));
    vec3 rose = vec3(1., .42, .50), pale = vec3(1., .86, .84);
    vec3 c = mix(rose, pale, .3 + .6 * rim) * (.05 + .17 * rim + .30 * pow(e, 7.) + .10 * exp(-e * e * 40.)) * (.45 + .8 * n) * (.7 + .6 * fine);
    c *= smoothstep(1., .35, v.x) * 1.15 * (.45 + .55 * smoothstep(0., .15, v.x)) * (1. + .6 * u_glow); c += vec3(.4, .8, 1.) * u_flash * exp(-pow((v.x - (1. - u_flash) * 1.4) / .12, 2.)) * .35;
    o = vec4(c * u_dim, 1);
}`;
const STRING = (COMMON) => `${COMMON}
${BODY}
uniform float u_count, u_long; out vec4 v;
vec3 at(float s, float i, float a, vec2 h) {
    float t = u_time, g = s * u_long * (.55 + .75 * h.x), k = smoothstep(0., .4, s);
    vec3 p = bell(1., a, t - s * .3), out_ = vec3(cos(a), 0, sin(a));
    p += out_ * (.10 * sin(s * 4. - pulse(t - s * 1.2) * 1.5) * k - .10 * g * .5) + vec3(0, -g, 0);
    p.x += (.09 * sin(g * 3.1 - t * 1.25 + h.y * 6.3) + .035 * sin(g * 8. - t * 2.3 + h.x * 9.)) * k * (.5 + .7 * g); p.z += .09 * cos(g * 2.7 - t * 1.1 + h.x * 6.3) * k * (.5 + .7 * g);
    p.y += .05 * sin(g * 11. - t * 1.9 + h.y * 9.) * k;
    return place(p, t - s * 2.3);
}
void main() {
    float i = float(gl_InstanceID), s = float(gl_VertexID / 2) / 63., e = float(gl_VertexID & 1) * 2. - 1.; vec2 h = vec2(hash(vec2(i, 2.3)), hash(vec2(i, 8.1))); float a = (i + .5 + .5 * (h.y - .5)) / u_count * 6.28318;
    vec3 p = at(s, i, a, h), q = at(s + .008, i, a, h); vec4 c = put(p), d = put(q);
    vec2 dir = normalize((d.xy - c.xy) * vec2(u_aspect, 1.) + 1e-6), n = vec2(-dir.y, dir.x); float px = 2. / u_size.y, w = u_scale * deep(p) * .0066 * (.6 + .8 * h.x) * pow(1. - s * .9, .8), half_ = max(w, px * .5) + px;
    v = vec4(s, e * half_ / px, w / px, h.y); c.xy += n * e * half_ / vec2(u_aspect, 1.); gl_Position = c;
}`;
const GLOW = (COMMON) => `${COMMON}
in vec4 v; uniform float u_dim, u_flash, u_glow; out vec4 o;
void main() {
    float cover = clamp(v.z + .6 - abs(v.y), 0., 1.) * min(1., v.z * 1.6 + .15), beads = .55 + .75 * smoothstep(.4, .9, noise(vec2(v.x * 110. + v.w * 50., v.w * 9.)));
    vec3 c = mix(vec3(.85, .62, .95), vec3(.36, .50, 1.), smoothstep(0., .7, v.x)) * (.30 + .16 * v.w) * beads * smoothstep(1., .5, v.x) * (1. + .6 * u_glow);
    c += vec3(.35, .95, 1.) * u_flash * exp(-pow((v.x - (1. - u_flash) * 1.5) / .10, 2.)) * 1.1;
    o = vec4(c * cover * u_dim, 1);
}`;
const WATER = (COMMON) => `${COMMON}
uniform vec2 u_size, u_lamp; uniform float u_time, u_glow; out vec4 o;
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 7.7; a *= .5; } return v; }
void main() {
    vec2 uv = gl_FragCoord.xy / u_size; float aspect = u_size.x / u_size.y; vec2 p = (uv - .5) * vec2(aspect, 1.) * 2.;
    vec3 c = mix(vec3(.004, .007, .028), vec3(.010, .055, .125), smoothstep(-.6, 1.3, p.y + .2 * p.x));
    // the light from above falls in shafts
    vec2 from = p - vec2(.75, 2.1); float a = atan(from.x, -from.y), shaft = .55 * noise(vec2(a * 9. + u_time * .05, u_time * .10)) + .45 * noise(vec2(a * 23. - u_time * .07, u_time * .16 + 4.)); shaft = smoothstep(.36, .85, shaft);
    c += vec3(.05, .20, .30) * shaft * smoothstep(-.9, 1.1, p.y) * (.6 + .7 * fbm(p * 1.6 + vec2(0, -u_time * .05)));
    c += vec3(.02, .055, .10) * fbm(p * 1.1 + vec2(u_time * .02, 3.)) * smoothstep(-1.2, .8, p.y);
    vec2 l = p - u_lamp; c += vec3(.11, .06, .20) * exp(-dot(l, l) * 1.5) * (.8 + .7 * u_glow);
    c *= 1. - .55 * smoothstep(.6, 1.5, length(p * vec2(.62, .8)));
    o = vec4(pow(c, vec3(.92)), 1);
}`;
const DUST = (COMMON) => `${COMMON}
uniform vec2 u_size, u_lamp; uniform float u_time, u_aspect, u_unit; out float v_a;
void main() {
    float i = float(gl_VertexID); vec4 h = vec4(hash(vec2(i, 1.1)), hash(vec2(i, 4.7)), hash(vec2(i, 9.3)), hash(vec2(i, 13.9))); float z = .4 + 1.6 * h.z;
    vec2 p = vec2(h.x + .012 * sin(u_time * .3 + h.w * 9.) + u_time * .0035 * z, h.y - u_time * .0075 * z); p = fract(p) * 2.2 - 1.1; p += .02 * vec2(sin(u_time * .5 + i), cos(u_time * .4 + i * 2.));
    vec2 l = (p * vec2(u_aspect, 1.) - u_lamp); float near = exp(-dot(l, l) * 1.4), big = step(.965, h.w);
    gl_Position = vec4(p, 0, 1); float s = u_unit * mix(1. + 1.3 * h.z, 5. + 9. * h.x, big); gl_PointSize = s; v_a = mix(.20 + .55 * h.w * h.z, .06, big) * (.40 + 1.6 * near) * (.6 + .4 * sin(u_time * (.5 + h.x) + i));
}`;
const MOTE = `#version 300 es
precision highp float; in float v_a; out vec4 o;
void main() { float r = length(gl_PointCoord - .5) * 2.; o = vec4(vec3(.66, .80, 1.) * v_a * smoothstep(1., .3, r), 1); }`;

export function makeMedusa({ gl, program, fill, COMMON }) {
    const frag = (f) => f(COMMON), water = program(null, WATER(COMMON)), skin = program(SHEER(COMMON), frag(SKIN)), lace = program(LACE(COMMON), frag(THREAD)), string = program(STRING(COMMON), frag(GLOW)), dust = program(DUST(COMMON), MOTE);
    let time = 30, flash = 0, glow = 0, shy = [0, 0, 0];
    return {
        poke() { flash = 1; },
        draw({ w, h, aspect, unit, dt, mouse, near, beat, still }) {
            if (!still) time += dt;
            flash = Math.max(0, flash - dt * 0.55); glow += (beat - glow) * Math.min(1, dt * 12);
            const x = (mouse[0] * 2 - 1) * aspect, y = mouse[1] * 2 - 1, k = Math.min(1, dt * 2.5);
            shy[0] += (x - shy[0]) * k; shy[1] += (y - shy[1]) * k; shy[2] += (near - shy[2]) * k;
            const tall = aspect < 1, big = tall ? 0.42 : 0.56, at = tall ? [0.02, 0.38, 0] : [-0.04, 0.34, 0], lamp = [at[0], at[1] - 0.1], size = { u_size: [w, h], u_time: time, u_aspect: aspect };
            water.set({ ...size, u_lamp: lamp, u_glow: glow + flash }); fill();
            gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
            dust.set({ ...size, u_lamp: lamp, u_unit: unit }); gl.drawArrays(gl.POINTS, 0, 1100);
            // the ones far away first
            const all = [[big, at, 0.13, 1, 1], [0.105, [-0.74 * aspect, 0.34, 0.9], 0.61, 0.24, 0], [0.075, [0.66 * aspect, 0.58, 1.2], 0.27, 0.17, 0], [0.13, [0.70 * aspect, -0.36, 0.5], 0.83, 0.30, 0], [0.05, [-0.46 * aspect, -0.52, 1.5], 0.42, 0.12, 0]];
            for (const [scale, at_, seed, dim, first] of all.reverse()) {
                const same = { ...size, u_seed: seed, u_scale: scale, u_at: at_, u_shy: first ? shy : [0, 0, 0], u_dim: dim, u_flash: first ? flash : 0, u_glow: glow, u_time: time * (first ? 1 : 0.8) + seed * 40 }, fine = first ? 1 : 0.4;
                const n = Math.round(72 * fine); string.set({ ...same, u_count: n, u_long: 3.1 }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 128, n);
                const rows = Math.round(230 * fine); for (let i = 0; i < 4; i++) { lace.set({ ...same, u_arm: i, u_rows: rows, u_long: 3.1 }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 26, rows); }
                const r = Math.round(60 * fine), c = Math.round(192 * (first ? 1 : 0.5)); skin.set({ ...same, u_rows: r, u_cols: c }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (c + 1) * 2, r);
            }
        },
    };
}
