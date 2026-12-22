// An eye, close up. The skin, the eyeball and the iris are worked out per pixel: a relief with folds,
// pores and fine lines under one lamp, a wet white with veins, and an iris of fibres that lie behind a
// clear dome with a window in it. The lashes and the brow are hairs, each one a ribbon of its own that
// grows from the edge of the lid and moves with it.

const LIDS = `
uniform float u_open; uniform vec2 u_gaze;
const float IN = -1.03, OUT = 1.;
float T(float x) { return clamp((x - (IN + OUT) * .5) / ((OUT - IN) * .5), -1., 1.); }
float axis(float x) { return -.03 + .07 * x - .055 * smoothstep(-.62, -1.03, x); }
float upWide(float x) { float t = T(x), s = t + .15 * (1. - t * t); return axis(x) + (.435 + .06 * u_gaze.y) * pow(max(0., 1. - pow(abs(s), 2.15)), .86); }
float lowWide(float x) { float t = T(x), s = t - .16 * (1. - t * t); return axis(x) - (.255 - .035 * u_gaze.y) * pow(max(0., 1. - pow(abs(s), 2.3)), .95); }
float lowNow(float x) { float t = T(x); return lowWide(x) + (1. - u_open) * .06 * (1. - t * t); }
float upNow(float x) { return mix(lowNow(x) + .006, upWide(x), u_open); }
float crease(float x) { float t = T(x); return upWide(x) * (1. - .04) + .15 - .055 * t * t + .02 * t - .035 * (1. - u_open) * (1. - t * t); }
`;

const SCENE = (COMMON) => `${COMMON}
${LIDS}
uniform vec2 u_size; uniform vec4 u_view; uniform float u_hole, u_time, u_wet, u_flash;
out vec4 o;
const vec3 LAMP = normalize(vec3(-.5, .62, .72));
float sq(float x) { return x * x; }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = rot(.6) * p * 2.07 + 17.1; a *= .5; } return v; }
float ridge(float n) { return 1. - abs(2. * n - 1.); }
float smax(float a, float b, float k) { float h = clamp(.5 + .5 * (a - b) / k, 0., 1.); return mix(b, a, h) + k * h * (1. - h); }
// the distance to the nearest of some scattered points
float cells(vec2 p) { vec2 i = floor(p), f = fract(p); float d = 9.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), r = g + vec2(hash(i + g), hash(i + g + 31.7)) - f; d = min(d, dot(r, r)); } return sqrt(d); }

// the big shapes of the skin
float big(vec2 p) {
    float u = upNow(p.x), l = lowNow(p.x), t = T(p.x), c = p.y - crease(p.x), side = smoothstep(1.03, .62, abs(p.x + .01));
    vec2 b = (p - vec2(.02, .04)) / vec2(1.02, .74);
    float ball = .60 * exp(-.72 * dot(b, b)), face = .2 + .42 * smoothstep(.42, 1.12, p.y + .1 * p.x * p.x) - .1 * smoothstep(-.35, -1.1, p.y) + .55 * smoothstep(-1., -2.1, p.x + .15 * p.y) - .22 * smoothstep(.9, 2.2, p.x);
    float z = smax(ball, face, .2);
    z += side * (.062 * smoothstep(-.02, .06, c) * exp(-max(c, 0.) * 3.) - .022 * exp(-sq((c + .006) / .028)));     // the fold over the lid
    float d = l - p.y;
    z += .03 * exp(-sq((d - .045) / .04)) * side - .011 * exp(-sq((d - .19 - .05 * t * t + .02 * t) / .03)) * side - .012 * exp(-sq((d - .33 + .13 * t) / .05)) * smoothstep(.8, -.2, t);   // the edge of the lower lid, and two folds under it
    z -= .05 * exp(-sq((p.x + 1.08) / .09) - sq((p.y + .06) / .1));                   // the inner corner
    return z;
}
// the small ones: lines that cross each other, pores, and the rays at the outer corner
float small(vec2 p) {
    // the skin of the lid is stretched when it closes
    float c = crease(p.x), u = upNow(p.x);
    if (p.y > u && p.y < c) p.y = c - (c - p.y) * (c - upWide(p.x)) / max(.02, c - u);
    vec2 w = p + .05 * vec2(noise(p * 5.), noise(p * 5. + 9.)), a = rot(.5) * w, b = rot(-.62) * w;
    float lines = .5 * pow(ridge(noise(w * vec2(7., 46.))), 3.) + .42 * pow(ridge(noise(a * vec2(12., 50.) + 7.)), 3.) + .42 * pow(ridge(noise(b * vec2(12., 50.) + 3.)), 3.);
    float under = smoothstep(.05, -.4, p.y - lowNow(p.x)) , lid = smoothstep(.0, .1, p.y - u) * smoothstep(.02, -.05, p.y - c);
    vec2 e = p - vec2(1.02, .04); float r = length(e), ang = atan(e.y, e.x), rays = pow(ridge(noise(vec2(ang * 5.5 + .5 * noise(p * 6.), r * 1.6))), 6.) * smoothstep(.02, .2, r) * smoothstep(1., .3, r) * smoothstep(1.15, .6, abs(ang));
    float pore = smoothstep(.42, .1, cells(p * 26.)) * smoothstep(.5, .9, length(p * vec2(.75, 1.15)));
    return -.0021 * lines * (.5 + .6 * under + .25 * lid) - .0075 * rays - .0042 * pore + .0036 * fbm(p * 8.) + .0011 * noise(p * 95.) + .0007 * noise(p * 190.);
}
vec3 skin(vec2 p, float px) {
    float e = .008, f = max(.0035, px * .8), z = big(p), s = small(p);
    vec3 n = normalize(vec3(-(big(p + vec2(e, 0)) - z) / e - (small(p + vec2(f, 0)) - s) / f, -(big(p + vec2(0, e)) - z) / e - (small(p + vec2(0, f)) - s) / f, 1.));
    float c = p.y - crease(p.x), up = p.y - upNow(p.x), low = lowNow(p.x) - p.y, side = smoothstep(1.03, .62, abs(p.x + .01));
    float key = max(0., dot(n, LAMP)), wrap = max(0., (dot(n, LAMP) + .45) / 1.45), fill = max(0., dot(n, normalize(vec3(.8, -.25, .5))));
    // light doesn't get into the folds
    float ao = 1. - (.30 + .24 * noise(vec2(p.x * 5., 2.))) * exp(-sq((c + .004) / (.013 + .012 * noise(vec2(p.x * 3.4, 7.)) + .012 * smoothstep(-.02, .05, c)))) * side * mix(.45, 1., u_open) - .34 * smoothstep(.2, 0., c) * smoothstep(-.09, 0., c) * side;
    ao *= 1. - .35 * exp(-sq((low - .2) / .04)) * side; ao *= .7 + .3 * smoothstep(0., .1, up + max(0., low) * 9.);
    ao *= 1. - .7 * exp(-dot((p - vec2(-1.08, -.05)) / vec2(.13, .1), (p - vec2(-1.08, -.05)) / vec2(.13, .1)));
    float blotch = fbm(p * 4. + 3.), red = .45 * exp(-low * low * 40.) * step(0., low) + .4 * exp(-up * up * 90.) * step(0., up) + .45 * smoothstep(-.6, -1.2, p.x) + .3 * (blotch - .45);
    vec3 skinny = mix(vec3(.74, .53, .45), vec3(.66, .31, .28), clamp(red, 0., 1.)); skinny *= .84 + .32 * blotch;
    skinny *= 1. - .35 * smoothstep(.70, .84, noise(p * 17. + 40.)) * smoothstep(.3, .7, noise(p * 3.));               // a few freckles
    vec3 deep = vec3(.42, .09, .08), light = mix(deep, vec3(1.0, .93, .86), smoothstep(0., .75, wrap));
    vec3 col = skinny * light * (.10 + 1.02 * mix(wrap, key, .65)) * ao + skinny * vec3(.12, .16, .28) * fill * ao;
    vec3 h = normalize(LAMP + vec3(0, 0, 1)); float shine = pow(max(0., dot(n, h)), 34.) * .24 + pow(max(0., dot(n, h)), 9.) * .07;
    col += vec3(1., .95, .9) * shine * ao * (.5 + 1.1 * noise(p * 70.));
    // the wet edges of the lids
    float rim = smoothstep(.040, .022, low + .008 * (noise(p * 12.) - .5)) * step(-.02, low) * smoothstep(-1.03, -.9, p.x) * smoothstep(1.02, .9, p.x);
    vec3 flesh = mix(vec3(.62, .30, .26), vec3(.72, .46, .40), noise(p * vec2(7., 20.))) * (.25 + .8 * wrap) * (.7 + .55 * noise(p * vec2(46., 24.)));
    flesh += vec3(1.) * .5 * smoothstep(.72, .9, noise(vec2(p.x * 34., 3.))) * exp(-sq((low - .012) / .007));
    col = mix(col, flesh, rim * .85);
    float lip = smoothstep(.028, .012, up) * step(-.02, up) * side; col = mix(col, vec3(.16, .05, .045) * (.5 + wrap), lip * .8);
    return col;
}

float rays(vec2 d, float f, float r, float s) { return noise(d * f + s + r * vec2(1.3, -.9) * (.6 + f * .02)); }
// k: the disc of the iris, r: 0 in the middle and 1 at its edge
vec4 fibres(vec2 k, float r, float hole) {
    vec2 d = k / max(r, .001);
    float w = .11 * (noise(d * 4. + r * 2.) - .5) + .03 * (noise(d * 12. + r * 5.) - .5); d = rot(w) * d;
    float ring = hole + (1. - hole) * .27 + .075 * (noise(d * 5.5 + 2.) - .5) + .035 * (noise(d * 21.) - .5);
    float s = .55 * pow(ridge(rays(d, 31., r, 5.)), 2.6) + .5 * pow(ridge(rays(d, 58., r, 9.)), 2.4) + .26 * pow(ridge(rays(d, 110., r, 1.)), 2.), thick = rays(d, 12., r, 3.);
    float hollow = .8 * smoothstep(.62, .80, noise(d * 11. + r * 6. + 30.)) * smoothstep(ring - .02, ring + .06, r) * smoothstep(.86, .66, r);
    float furrow = .5 * exp(-sq((r - .74 - .03 * noise(d * 6.)) / .012)) + .5 * exp(-sq((r - .84 - .03 * noise(d * 7. + 5.)) / .01)) + .4 * exp(-sq((r - .64 - .04 * noise(d * 5. + 8.)) / .01));
    float v = (.2 + s) * (.55 + .8 * thick) * (1. - .72 * hollow) * (1. - .4 * furrow);
    float edge = exp(-sq((r - ring) / .04)), inner = smoothstep(ring + .13, ring - .05, r);
    v += .34 * edge * (.4 + noise(d * 26.));
    vec3 outer = mix(vec3(.012, .06, .085), mix(vec3(.10, .42, .47), vec3(.62, .93, .86), smoothstep(.35, 1.1, v)), smoothstep(.04, .72, v));
    vec3 gold = mix(vec3(.10, .035, .01), mix(vec3(.62, .30, .06), vec3(1., .78, .36), smoothstep(.4, 1.1, v)), smoothstep(.05, .7, v));
    float fleck = .7 * smoothstep(.76, .9, noise(d * 9. + r * 8. + 70.)) * smoothstep(1., .6, r);
    vec3 col = mix(outer, gold, clamp(inner * .92 + fleck * .55 + .25 * smoothstep(.55, .2, r) * thick, 0., 1.));
    col *= 1. - .93 * smoothstep(.80, 1.0, r + .05 * (noise(d * 16.) - .5));
    float ruff = hole + .022 + .012 * noise(d * 24.); col *= mix(.12, 1., smoothstep(ruff - .01, ruff + .035, r)); col *= smoothstep(hole - .012, hole + .014, r + .008 * noise(d * 30.));
    return vec4(col, v);
}
// a thin line where the noise crosses its middle, equally thin everywhere
float thread(vec2 p, float w) { float n = noise(p) - .5, e = .03; vec2 g = vec2(noise(p + vec2(e, 0)) - .5 - n, noise(p + vec2(0, e)) - .5 - n) / e; return smoothstep(w, 0., abs(n) / max(length(g), .25)); }
vec3 eyeball(vec2 p, float px) {
    const float R = .97; const vec2 C = vec2(.02, .03);
    vec2 q = (p - C) / R; float d2 = min(dot(q, q), .985); vec3 n = vec3(q, sqrt(1. - d2));
    float up = upNow(p.x) - p.y, low = p.y - lowNow(p.x), key = max(0., dot(n, LAMP));
    // the lid throws a shadow, and so do the lashes
    float hair = .5 * noise(vec2(p.x * 30. + p.y * 9., 1.)) + .5 * noise(vec2(p.x * 62. - p.y * 14., 4.)), shade = smoothstep(-.015, .2, up - .05 * hair) * mix(.72, 1., smoothstep(.1, .42, up - .22 * hair)), corners = smoothstep(1.02, .55, abs(p.x));
    // which way the eye looks
    vec3 look = normalize(vec3(u_gaze * vec2(.5, .42) , 1.)), U = normalize(cross(vec3(0, 1, 0), look)), V = cross(look, U);
    vec2 k = vec2(dot(n, U), dot(n, V)) / .405; float front = dot(n, look), r = front > 0. ? length(k) : 9.;
    // the white
    vec2 vq = p + .07 * vec2(fbm(p * 5.), fbm(p * 5. + 7.)); float out_ = smoothstep(1.02, 2.1, r);
    vec2 v1 = vq + .06 * vec2(noise(vq * 13.), noise(vq * 13. + 5.)); float vein = thread(v1 * vec2(3.2, 6.4) + 1.7, .055) * .8 + thread(v1 * vec2(6.5, 12.) + 8., .075) * .7 * smoothstep(.3, .6, noise(p * 5.)) + thread(v1 * vec2(14., 24.) + 4., .11) * .5 * smoothstep(.35, .7, noise(p * 7. + 4.));
    vec3 white = mix(vec3(.80, .79, .77), vec3(.80, .60, .54), .55 * smoothstep(.55, 1., abs(p.x + .05)) + .25 * fbm(p * 6.)); white = mix(white, vec3(.70, .17, .13), clamp(vein * (.16 + .62 * out_), 0., .7));
    white *= (.24 + .92 * key) * (.42 + .58 * corners);
    white = mix(white, white * vec3(.55, .66, .74), smoothstep(1.2, 1., r));
    vec3 col = white;
    if (r < 1.09) {
        vec2 deep = k - (look.xy * .16) * (1. - min(1., r * r)); float rr = length(deep);
        vec4 f = fibres(deep, rr, u_hole);
        // the lamp shines through the dome to the other side
        float across = dot(normalize(k + .0001), -normalize(LAMP.xy)), glow = .38 + .95 * smoothstep(-.55, 1., across) * smoothstep(.15, .9, r) + .22 * (1. - r);
        vec3 iris = f.rgb * glow * (1.25 + .5 * u_flash);
        // the relief of the fibres
        vec4 f2 = fibres(deep + normalize(LAMP.xy) * .014, length(deep + normalize(LAMP.xy) * .014), u_hole);
        iris *= clamp(1. + (f.a - f2.a) * 1.5, .35, 1.9);
        col = mix(iris, white, smoothstep(.95, 1.07, r + .03 * (noise(k * 9.) - .5)));
    }
    col *= shade * mix(.5, 1., smoothstep(0., .07, low));
    // the inner corner: wet and lumpy
    float fold = -.79 - .55 * sq(p.y + .05) + .012 * noise(vec2(p.y * 16., 3.)), lump = smoothstep(fold + .015, fold - .05, p.x);
    if (lump > 0.) { float m = fbm(p * vec2(17., 13.)), m2 = fbm((p + vec2(-.012, .014)) * vec2(17., 13.)); vec3 c = mix(vec3(.52, .17, .14), vec3(.80, .42, .36), smoothstep(.3, .65, m)) * (.42 + .55 * key) * clamp(1. + (m2 - m) * -5., .4, 1.8); c += .38 * smoothstep(.62, .9, noise(p * 34.)) * smoothstep(-1.03, -.9, p.x); col = mix(col, c * (.45 + .55 * shade), lump * .92); }
    col *= 1. - .3 * exp(-sq((p.x - fold - .02) / .016));
    // the dome: a window, its bars, a lamp far away, and the sky with the lashes in front of it
    if (r < 1.12) {
        float dome = smoothstep(1.1, .9, r); vec2 m = k * (1. + .22 * dot(k, k)) + look.xy * .5;
        vec2 wn = (m - vec2(-.36, .36)) / vec2(.175, .225); wn.x += .16 * wn.y + .10 * wn.y * wn.y; wn.y += .14 * wn.x * wn.x; vec2 a = abs(wn); float s = px * 10. + .05;
        float pane = smoothstep(1., 1. - s, max(a.x, a.y)) * smoothstep(.05, .05 + s, a.x) * smoothstep(.045, .045 + s, abs(wn.y - .12));
        float lashes = .55 + .45 * smoothstep(.35, .6, noise(vec2(m.x * 26. + m.y * 6., 2.)) + .55 * smoothstep(.9, .2, wn.y));
        col = mix(col, vec3(.80, .92, 1.) * (.86 + .3 * wn.y + .12 * noise(m * 9.)), pane * lashes * (.78 + .16 * wn.y) * smoothstep(-.02, .05, up)); col += vec3(.35, .5, .7) * .12 * exp(-dot(wn, wn) * .4) * dome;
        vec2 b = (m - vec2(.44, -.42)) / vec2(.17, .1); col += vec3(.5, .62, .8) * .28 * exp(-dot(b, b) * 1.6) * dome;
        col += vec3(.45, .6, .85) * .10 * smoothstep(-.1, 1., m.y) * dome * (.5 + .5 * noise(vec2(m.x * 18., m.y * 3.)));
        float rim = exp(-sq((r - 1.03) / .02)) * smoothstep(.2, .9, dot(normalize(k), normalize(LAMP.xy))); col += .16 * rim;
    }
    // tears: a bright line on the lower lid, and glints on the white
    float line = exp(-sq((low - .014 - .006 * noise(vec2(p.x * 14., 1.))) / .0075)) * smoothstep(-.96, -.7, p.x) * smoothstep(.97, .75, p.x);
    col += vec3(.95, .97, 1.) * line * (.22 + 1.1 * smoothstep(.5, .85, noise(vec2(p.x * 17. + u_wet, 5.))));
    vec2 g = p - vec2(-.62, .1); col += .5 * exp(-dot(g * vec2(9., 22.), g * vec2(9., 22.))) * smoothstep(.45, .7, noise(p * 44.)) * shade;
    return col;
}
void main() {
    vec2 uv = gl_FragCoord.xy / u_size - .5; float px = u_view.z / u_size.y;
    vec2 p = u_view.xy + rot(u_view.w) * (uv * vec2(u_size.x / u_size.y, 1.)) * u_view.z;
    float d = p.x > IN && p.x < OUT ? min(upNow(p.x) - p.y, p.y - lowNow(p.x)) : -1., k = smoothstep(-px, px, d);
    vec3 col = vec3(0);
    if (k < 1.) col += (1. - k) * skin(p, px);
    if (k > 0.) col += k * eyeball(p, px);
    // it's night around the lamp
    float far = length((p - vec2(-.16, .06)) * vec2(.66, .86)); col *= mix(1., .035, smoothstep(.42, 1.32, far));
    col = col * (1. + col * .16) / (1. + col * .42) * 1.24;
    o = vec4(pow(max(col, 0.), vec3(.80)), 1);
}`;

// kind 0: lashes above, 1: below, 2: the brow, 3: the shadow of the lashes above, 4: down on the skin
const HAIR = `#version 300 es
precision highp float;
${LIDS}
uniform vec2 u_size; uniform vec4 u_view; uniform highp int u_kind; uniform float u_count, u_time;
out vec3 v; out float v_wide, v_lit;
float h1(float n) { return fract(sin(n * 91.345 + 4.7) * 47453.545); }
void main() {
    float i = float(gl_InstanceID), s = float(gl_VertexID / 2) / 11., e = float(gl_VertexID & 1) * 2. - 1., a = h1(i), b = h1(i + 7.3), c = h1(i + 13.9), f = (i + .5) / u_count;
    vec2 root, p0, p1; float len, wide; int kind = u_kind == 3 ? 0 : u_kind;
    vec2 at[2];
    for (int j = 0; j < 2; j++) {
        float q = clamp(s + float(j) * .04 - .02, 0., 1.); vec2 p;
        if (kind == 0) {
            // three rows. The tips of neighbours stick together
            float x = mix(-.86, .985, f) + .012 * (a - .5), group = floor(f * 38.) + .5, gx = mix(-.86, .985, group / 38.), t = T(x);
            len = (.17 + .20 * smoothstep(-1., .55, t) + .03 * b) * (.72 + .4 * c) * (1. - .25 * smoothstep(.8, 1., t)); wide = .0092 * (.7 + .6 * b);
            root = vec2(x, upNow(x) + .004 + .012 * c);
            float lean = .95 * (t + .1) + .26 * (a - .5) + .13 * sin(i * .7), lift = mix(-.72, .98, u_open), dip = mix(-.4, -.10, u_open);
            p = root + len * vec2(lean * (.55 * q + .6 * q * q) + (gx - x) * .8 * q * q / len, dip * q + (lift - dip) * pow(q, 1.55) * (.84 + .3 * b));
        } else if (kind == 1) {
            float x = mix(-.62, .95, f) + .02 * (a - .5), t = T(x), group = floor(f * 22.) + .5, gx = mix(-.62, .95, group / 22.);
            len = (.10 + .10 * smoothstep(-.6, .8, t)) * (.45 + .85 * c); wide = .0048 * (.6 + .7 * b);
            root = vec2(x, lowNow(x) - .036 - .016 * b);
            float lean = .95 * t + .8 * (a - .5);
            p = root + len * vec2(lean * (.4 * q + .7 * q * q) + (gx - x) * q * q / len * .55, -1.1 * q + (.35 + .3 * a) * q * q);
        } else if (kind == 2) {
            // the brow: at its inner end the hairs stand up, then they lie down
            float x = mix(-1.12, 1.5, pow(f, .92)), k = (x + 1.12) / 2.62, high = .13 * smoothstep(-.05, .2, k) * smoothstep(1.05, .35, k) + .02, row = a * 2. - 1.;
            float mid = .93 + .19 * sin(k * 2.6) - .13 * k * k + .035 * (1. - u_open) * -1.;
            root = vec2(x + .04 * (b - .5), mid + row * high); len = (.17 + .1 * c) * (1. - .45 * k); wide = .0075 * (.6 + .6 * b);
            float dir = mix(1.25, .12, smoothstep(0., .34, k)) - row * .42 * smoothstep(.1, .4, k) - .35 * k + .3 * (c - .5);
            p = root + len * vec2(cos(dir) * q + .12 * q * q, sin(dir) * q - .22 * q * q);
        } else {
            float x = mix(-1.9, 2., a), y = mix(-1.1, 1.05, b); root = vec2(x, y); len = .035 + .05 * c; wide = .0022;
            float dir = -.5 + .9 * sin(x * 1.3 + y) + .5 * (h1(i + 3.) - .5); p = root + len * vec2(cos(dir) * q, sin(dir) * q - .3 * q * q);
            if (y < upNow(x) + .06 && y > lowNow(x) - .06 && abs(x) < 1.05) p = vec2(9.);
        }
        if (u_kind == 3) p += vec2(.05, -.05) * (.35 + q) * u_open + vec2(.03, .0) * q;
        at[j] = p;
    }
    vec2 mid = (at[0] + at[1]) * .5, dir = normalize(at[1] - at[0] + vec2(1e-5, 0)), n = vec2(-dir.y, dir.x);
    float px = u_view.z / u_size.y, w = wide * pow(1. - s * .97, .55) * (u_kind == 3 ? 3.2 : 1.), half_ = max(w * .5, px * .5) + px * .75;
    v = vec3(s, e * half_ / px, a); { vec2 z = (mid - vec2(-.16, .06)) * vec2(.66, .86); float k = clamp((length(z) - .42) / .9, 0., 1.); v_lit = 1. - .96 * k * k * (3. - 2. * k); } v_wide = w * .5 / px;
    vec2 p = mid + n * e * half_, z = p - u_view.xy; float co = cos(-u_view.w), si = sin(-u_view.w); z = mat2(co, si, -si, co) * z / u_view.z;
    gl_Position = vec4(z.x * u_size.y / u_size.x * 2., z.y * 2., 0, 1);
}`;
const STRAND = `#version 300 es
precision highp float;
uniform highp int u_kind; uniform float u_dim;
in vec3 v; in float v_wide, v_lit; out vec4 o;
void main() {
    float cover = clamp(v_wide + .5 - abs(v.y), 0., 1.) * min(1., v_wide * 2.2 + .12), round_ = v.y / max(v_wide, .5);
    vec3 col = vec3(.018, .010, .012) + vec3(.42, .31, .26) * exp(-pow((v.x - .42) / .2, 2.)) * exp(-pow((round_ + .35) / .4, 2.)) * (.35 + .6 * v.z);
    float a = cover;
    if (u_kind == 1) a *= .85;
    if (u_kind == 2) { col = vec3(.05, .025, .02) + vec3(.40, .27, .20) * exp(-pow((round_ + .3) / .5, 2.)) * (.25 + .75 * v.z) * exp(-pow((v.x - .4) / .35, 2.)); a *= .9 * smoothstep(1., .75, v.x) * smoothstep(0., .1, v.x); col *= u_dim; }
    if (u_kind == 3) { col = vec3(.05, .012, .012); a = .30 * smoothstep(1.4, 0., abs(v.y) / max(v_wide, .5)) * smoothstep(1., .4, v.x); }
    if (u_kind == 4) { col = vec3(1., .82, .66); a *= .16 * u_dim * v_lit * v_lit; }
    o = vec4(col * v_lit, a);
}`;

const near = (v, to, rate, dt) => v + (to - v) * Math.min(1, dt * rate), ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (t * (t * 6 - 15) + 10); };
export function makeEyeLook({ gl, program, fill, COMMON }) {
    const scene = program(null, SCENE(COMMON)), hair = program(HAIR, STRAND);
    const s = { t: 0, gaze: [0, 0], aim: [0, 0], stay: 1.2, blink: 9, next: 2.2, twice: false, open: 1, hole: 0.4, wide: 0, flash: 0, close: 0, view: [0, 0.06, 2.3, 0], still: 0 };
    return {
        poke() { s.blink = 0; s.twice = true; s.flash = 1; s.wide = 1; },
        draw({ w, h, aspect, at, dt, mouse, near: here, beat, level, still }) {
            if (still) { Object.assign(s, { gaze: [0.05, 0.02], open: 1, hole: 0.36, t: 3, flash: 0 }); at = 0; } else {
                s.t += dt;
                // blinks: down in a tenth of a second, up a little slower, sometimes two in a row
                s.blink += dt; s.next -= dt;
                if (s.next < 0) { s.blink = 0; s.twice = Math.random() < 0.22; s.next = 2.6 + Math.random() * 4.2; }
                if (s.twice && s.blink > 0.42) { s.blink = 0; s.twice = false; }
                const b = s.blink, shut = b < 0.1 ? ease(b / 0.1) : b < 0.14 ? 1 : 1 - ease((b - 0.14) / 0.3);
                s.open = (0.97 + 0.03 * Math.sin(s.t * 0.6) + 0.05 * s.wide) * (1 - shut);
                // the look jumps and then rests, with a tremble
                s.stay -= dt;
                if (here > 0.4) { s.aim = [Math.max(-0.9, Math.min(0.9, (mouse[0] - 0.5) * 2.1)), Math.max(-0.7, Math.min(0.7, (mouse[1] - 0.5) * 1.6))]; s.stay = 0.6; } else if (s.stay < 0) { s.aim = Math.random() < 0.4 ? [0, 0] : [(Math.random() * 2 - 1) * 0.75, (Math.random() * 2 - 1) * 0.35]; s.stay = 0.6 + Math.random() * 2.2; if (Math.hypot(s.aim[0] - s.gaze[0], s.aim[1] - s.gaze[1]) > 0.7 && Math.random() < 0.5) { s.blink = 0; s.twice = false; } }
                for (const i of [0, 1]) s.gaze[i] = near(s.gaze[i], s.aim[i] + 0.006 * Math.sin(s.t * (9 + i * 4)) + 0.02 * Math.sin(s.t * (0.7 + i * 0.4) + i), 22, dt);
                // the pupil is never quite calm
                s.wide = near(s.wide, 0, 1.6, dt); s.flash = near(s.flash, 0, 2.4, dt);
                s.hole = near(s.hole, 0.36 + 0.035 * Math.sin(s.t * 1.3) + 0.022 * Math.sin(s.t * 3.1 + 1) + 0.12 * level + 0.1 * beat + 0.14 * s.wide, 5, dt);
            }
            // the camera: all of the eye, then closer and closer, and back
            const far = Math.max(2.12, 2.42 / aspect), close = Math.max(0.98, 1.0 / aspect), z = still ? 0 : ease((at - 4) / 9) * (1 - ease((at - 18) / 6)), high = Math.exp(Math.log(far) + (Math.log(close) - Math.log(far)) * z * 0.94);
            const v = s.view = [0.02 * Math.sin(s.t * 0.31) + z * s.gaze[0] * 0.3 + (1 - z) * 0.05, 0.05 + 0.012 * Math.sin(s.t * 0.43) + z * (s.gaze[1] * 0.2 - 0.02) + (far > 2.6 ? 0.1 * (1 - z) : 0), high, -0.05 + 0.015 * Math.sin(s.t * 0.23)];
            const same = { u_size: [w, h], u_view: v, u_open: s.open, u_gaze: s.gaze, u_time: s.t };
            scene.set({ ...same, u_hole: s.hole, u_wet: s.t * 0.06, u_flash: s.flash });
            fill();
            gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
            for (const [kind, count, dim] of [[4, 2600, 1], [2, 900, 0.6], [3, 170, 1], [1, 120, 1], [0, 190, 1]]) { hair.set({ ...same, u_kind: kind, u_count: count, u_dim: dim }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 24, count); }
        },
    };
}
