// The sea at night, and a lighthouse. The waves are a relief that each pixel looks for along its line of
// sight; every wave pushes the smaller ones ahead of it, which makes the crests sharp and the troughs
// round. The moon comes through the clouds, the lamp turns, foam runs down the backs of the waves.

const SEA = (COMMON) => `${COMMON}
uniform vec2 u_size; uniform float u_time, u_flash, u_side, u_high, u_swell, u_far;
uniform vec2 u_bolt;
out vec4 o;
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 6; i++) { v += a * noise(p); p = rot(.5) * p * 2.05 + 11.3; a *= .5; } return v; }
const vec3 MOON = normalize(vec3(.34, .235, 1.)), TOWER = vec3(-13.5, 0., 34.);
const float TALL = 5.4;
// how high the water is, from 0 to 1. n: how many waves
float water(vec2 p, int n) {
    float a = 0., w = 1., all = 0., f = .62, v = 1.15, way = .35;
    for (int i = 0; i < n; i++) {
        vec2 d = vec2(sin(way), cos(way)); float x = dot(d, p) * f - u_time * v, e = exp(sin(x) - 1.);
        p += d * e * cos(x) * w * .34 / f * .55; a += e * w; all += w;
        w *= .805; f *= 1.215; v *= 1.085; way += 2.31 + .17 * float(i);
        if (i > 5) way = mix(way, way + 3.7, .5);
    }
    return a / all;
}
float HIGH = 1.55;
vec3 clouds(vec3 rd) {
    float up = max(rd.y, .0); vec2 q = rd.xz / (up + .13) * .42 + vec2(u_time * .022, u_time * .008);
    float w = fbm(q * .9 + 3.), d = fbm(q * 1.2 + w * 1.6), e = fbm((q + MOON.xz * vec2(.10, .06)) * 1.2 + w * 1.6);
    float m = max(0., dot(rd, MOON)), halo = pow(m, 26.), near = pow(m, 220.);
    vec3 c = mix(vec3(.030, .055, .075), vec3(.012, .020, .036), smoothstep(0., .6, up));
    float body = smoothstep(.30, .66, d), thin = smoothstep(.62, .30, d);
    vec3 lit = mix(vec3(.022, .034, .048), vec3(.36, .47, .52), clamp((d - e) * 2.6 + .24, 0., 1.)) * (.34 + 1.25 * halo + .9 * near);
    c = mix(c + vec3(.50, .66, .72) * (halo * .34 + near * .5), lit, body * .93);
    float disc = smoothstep(.99945, .9996, m); c = mix(c, vec3(1., .98, .92) * (.86 + .3 * noise(rd.xy * 260.)), disc * (.25 + .75 * thin));
    c += vec3(.75, .85, 1.) * u_flash * (.10 + .9 * body * smoothstep(.75, 0., length(rd.xy / rd.z - u_bolt)));
    // the lamp shines on the clouds a little, and the horizon is hazy
    return mix(c, vec3(.07, .105, .125) + vec3(.35, .42, .45) * halo * .5, exp(-up * 15.) * .8);
}
// the two beams: how near does the line of sight get to them
float beam(vec3 ro, vec3 rd, float till, vec3 at, float a) {
    float all = 0.;
    for (int i = 0; i < 2; i++) {
        vec3 b = normalize(vec3(cos(a + float(i) * 3.14159), -.012, sin(a + float(i) * 3.14159))), w = ro - at; float x = dot(rd, b), d = dot(rd, w), e = dot(b, w), k = max(1. - x * x, .0004), s = clamp((x * e - d) / k, 0., till), u = max(0., e + s * x);
        float far = length(ro + rd * s - at - b * u), wide = .10 + u * .042; all += exp(-far * far / (wide * wide)) / (1. + u * .055) * smoothstep(0., .6, u) * (.45 + .55 / sqrt(k));
    }
    return min(all, 3.);
}
void main() {
    vec2 uv = (gl_FragCoord.xy - .5 * u_size) / u_size.y; float aspect = u_size.x / u_size.y;
    // a boat's view: it rolls
    float roll = .028 * sin(u_time * .53) + .012 * sin(u_time * .91), pitch = -.055 + .022 * sin(u_time * .47 + 1.); uv = rot(roll) * uv;
    vec3 ro = vec3(0., u_high + .28 * sin(u_time * .61), 0.), rd = normalize(vec3(uv.x + u_side, uv.y + pitch, u_far));
    float spin = u_time * .72; vec3 lamp = TOWER + vec3(0, TALL + .35, 0), c;
    float toward = 0.;
    vec3 back = clouds(rd); float reach = 400.;
    if (rd.y < -.0097) {
        // down to where the highest crest could be, then along the line until the water is above it
        float t = (HIGH - ro.y) / min(rd.y, -.0004), end = min((-.1 - ro.y) / min(rd.y, -.0004), 120.); t = clamp(t, .0, 120.); float was = t, h = 0.; bool hit = false;
        for (int i = 0; i < 30; i++) { vec3 p = ro + rd * t; h = water(p.xz, 9) * HIGH; if (p.y < h) { hit = true; break; } was = t; t += max(.03, (p.y - h) * (.55 + t * .035)); if (t > end) { t = end; hit = true; break; } }
        for (int i = 0; i < 5; i++) { float m = (was + t) * .5; vec3 p = ro + rd * m; if (p.y < water(p.xz, 14) * HIGH) t = m; else was = m; }
        vec3 p = ro + rd * t; float e = max(.006, t * .0022); int n = t < 14. ? 30 : t < 40. ? 22 : 14;
        float h0 = water(p.xz, n), hx = water(p.xz + vec2(e, 0), n), hz = water(p.xz + vec2(0, e), n); vec3 N = normalize(vec3((h0 - hx) * HIGH, e, (h0 - hz) * HIGH)); N = normalize(mix(N, vec3(0, 1, 0), .82 * min(1., sqrt(t * .009))));
        vec3 R = reflect(rd, N); R.y = abs(R.y); float fres = .025 + .975 * pow(1. - max(0., dot(-rd, N)), 5.);
        // light that comes through the crests
        float crest = smoothstep(.34, .78, h0), through = pow(max(0., dot(rd, normalize(MOON + vec3(0, .1, 0)))), 3.) * crest * crest;
        vec3 deep = vec3(.004, .022, .030) + vec3(.02, .13, .13) * crest * .45 + vec3(.05, .34, .30) * through * .9;
        vec3 sky_ = clouds(R); c = deep + sky_ * fres * 1.25;
        float g = max(0., dot(R, MOON)); c += vec3(.95, .97, .90) * (pow(g, 420.) * 2.6 + pow(g, 60.) * .16) * smoothstep(-.02, .25, MOON.y);
        // foam: on the crests, and torn to a net down their backs
        vec2 f = p.xz * 1.6 + vec2(h0 * 1.3, -u_time * .35); float net = pow(1. - abs(2. * fbm(f * 1.4 + fbm(f * 2.3) * .8) - 1.), 3.), fizz = fbm(f * 7.);
        float white = smoothstep(.56, .80, h0 + .22 * (fizz - .5)) * (.45 + .75 * fizz) + .75 * net * smoothstep(.36, .66, h0) * smoothstep(.35, .62, fbm(p.xz * .32 + u_time * .05)); white *= smoothstep(90., 20., t);
        vec3 fl = normalize(lamp - p); float a = atan(-fl.z, -fl.x), lit = 0.; for (int i = 0; i < 2; i++) { float da = abs(mod(a - spin - float(i) * 3.14159 + 3.14159, 6.28318) - 3.14159); lit += exp(-da * da * 160.); } lit *= 30. / (12. + length(lamp - p));
        c = mix(c, vec3(.50, .60, .62) * (.16 + .62 * max(0., dot(N, MOON)) + .5 * u_flash) + vec3(1., .85, .6) * lit * .5, clamp(white, 0., 1.) * .85);
        c += vec3(1., .80, .50) * lit * (.05 + .5 * fres + .25 * pow(max(0., dot(R, fl)), 30.));
        c += vec3(1., .80, .50) * .5 * pow(max(0., dot(R, normalize(lamp - p))), 260.);
        float mist = 1. - exp(-pow(t * .021, 1.7)); c = mix(c, back, mist); reach = t;
    } else c = back;
    // the rock and the tower
    vec3 at = ro + rd * ((TOWER.z - ro.z) / rd.z);
    if (reach > TOWER.z - 4. || at.y > .55) {
        vec2 q = at.xy - vec2(TOWER.x, 0.); float e = .035, rock = 1.05 * exp(-q.x * q.x * .11) + .55 * (noise(vec2(q.x * 1.6, 2.)) - .5) + .24 * (noise(vec2(q.x * 5., 5.)) - .5) - .12 * abs(q.x);
        float on = smoothstep(e, -e, q.y - rock) * smoothstep(-.2, .1, rock); c = mix(c, vec3(.012, .017, .022) + vec3(.05, .07, .08) * smoothstep(-.25, 0., q.y - rock) * noise(q * 9.), on);
        float half_ = mix(.36, .24, clamp((q.y - .8) / (TALL - .8), 0., 1.)), tower = smoothstep(e, -e, abs(q.x) - half_) * step(.5, q.y) * step(q.y, TALL); float band_ = step(.5, fract((q.y - .8) * .54));
        c = mix(c, mix(vec3(.30, .33, .34), vec3(.20, .035, .03), band_) * (.14 + .75 * smoothstep(-.1, .32, q.x)), tower);
        float room = smoothstep(e, -e, max(abs(q.x) - .20, abs(q.y - TALL - .35) - .30)), rail = smoothstep(e, -e, max(abs(q.x) - .40, abs(q.y - TALL) - .05)), cap = smoothstep(e, -e, max(abs(q.x) - .30 + (q.y - TALL - .62) * .75, abs(q.y - TALL - .82) - .20));
        c = mix(c, vec3(1., .86, .55), room); c = mix(c, vec3(.02), max(rail, cap));
    }
    float air = .55 + .6 * fbm(uv * 5. + vec2(-u_time * .12, u_time * .03)); c += vec3(1., .84, .58) * beam(ro, rd, min(reach, 90.), lamp, spin) * .30 * air;
    vec3 l = normalize(lamp - ro); float blaze = pow(max(0., dot(rd, l)), 5000.) + .16 * pow(max(0., dot(rd, l)), 500.); toward = pow(abs(cos(spin - atan(-l.z, -l.x))), 60.); c += vec3(1., .88, .62) * blaze * (.6 + 2.6 * toward) * step(TOWER.z - 4., reach + 1e3 * step(.55, at.y));
    // rain, blown across
    vec2 r = rot(-.20) * uv;
    for (int i = 0; i < 3; i++) { float z = 90. + 75. * float(i), col = floor(r.x * z); vec2 g = vec2(r.x * z, r.y * (3.4 + float(i)) + u_time * (5.2 + 1.6 * float(i)) + hash(vec2(col * .37, 3.)) * 9.); float on = step(.80, hash(vec2(col * .713, floor(g.y) * .37 + float(i)))) * smoothstep(.5, .1, abs(fract(g.x) - .5)) * smoothstep(.35, .62, fract(g.y)) * smoothstep(1., .9, fract(g.y)); c += vec3(.35, .45, .5) * on * (.075 - .015 * float(i) + .3 * u_flash); }
    c += vec3(.5, .6, .7) * u_flash * .05;
    c *= 1. - .5 * smoothstep(.5, 1.15, length(uv * vec2(.85, 1.1)));
    c = c * (1. + c * .1) / (1. + c * .30) * 1.12;
    o = vec4(pow(max(c, 0.), vec3(.68)) * 1.04, 1);
}`;

export function makeSea({ program, fill, COMMON }) {
    const sea = program(null, SEA(COMMON).replace('float HIGH = 1.55;', 'const float HIGH = 1.55;'));
    let time = 40, flash = 0, next = 9, side = 0, again = 0, bolt = [0, 0.3];
    return {
        poke(x, y) { flash = 1; again = 0.16; bolt = [x * 0.6, Math.max(0.12, y * 0.45)]; },
        draw({ w, h, aspect, dt, mouse, near, beat, still }) {
            if (!still) time += dt;
            // lightning comes in twos
            next -= dt; if (next < 0 && !still) { next = 8 + Math.random() * 9; flash = 0.8; again = 0.14; bolt = [(Math.random() - 0.4) * 0.9, 0.18 + Math.random() * 0.2]; }
            flash *= Math.exp(-dt * 6.5); if (again > 0 && (again -= dt) <= 0) flash = 0.9;
            side += (((mouse[0] - 0.5) * 0.3 * near) - side) * Math.min(1, dt * 1.6);
            sea.set({ u_size: [w, h], u_time: time, u_flash: flash + beat * 0.12, u_bolt: bolt, u_side: side + (aspect < 1 ? -0.12 : 0), u_high: 2.7, u_swell: 1, u_far: aspect < 1 ? 1.15 : 1.05 });
            fill();
        },
    };
}
