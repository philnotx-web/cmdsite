// A ringed planet with two moons. The page's scroll is the flight: past its lit side, up over the
// rings, and round to where the sun comes up behind it.
export const scale = 0.8;
export const glsl = `
const float R = 1.0, IN = 1.38, OUT = 2.45;
vec3 sun;
float ringAt(float r) {                // how dense the rings are, by distance
    if (r < IN || r > OUT) return 0.0;
    float x = (r - IN) / (OUT - IN);
    float d = 0.55 + 0.45 * noise(vec2(x * 46.0, 3.0)); d *= 0.65 + 0.35 * noise(vec2(x * 160.0, 9.0));
    d *= smoothstep(0.0, 0.05, x) * smoothstep(1.0, 0.94, x);
    d *= 1.0 - 0.92 * smoothstep(0.022, 0.012, abs(x - 0.60));       // the gap
    d *= mix(0.45, 1.0, smoothstep(0.10, 0.26, x)) * mix(1.0, 0.7, smoothstep(0.62, 0.66, x));
    return d;
}
vec2 ball(vec3 o_, vec3 d, float r) { float b = dot(o_, d), c = dot(o_, o_) - r * r, h = b * b - c; if (h < 0.0) return vec2(-1.0); h = sqrt(h); return vec2(-b - h, -b + h); }
vec3 stars(vec3 d) {
    vec3 c = vec3(0.0);
    for (int i = 0; i < 2; i++) {
        float n = 58.0 + 74.0 * float(i); vec3 q = d * n, id = floor(q); float h = hash(id + float(i) * 31.0);
        if (h > 0.985) { float tw = 0.7 + 0.3 * sin(u_time * (0.6 + 2.0 * fract(h * 97.0)) + h * 400.0); c += mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.85, 0.7), fract(h * 517.0)) * smoothstep(0.42, 0.0, length(fract(q) - 0.5)) * tw * (0.35 + 0.65 * fract(h * 313.0)); }
    }
    float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.8, 0.45))) * 3.4, 2.0));
    float f = fbm(d.xy * 3.0 + d.z * 2.0);
    return c + band * f * f * (vec3(0.07, 0.06, 0.11) + 0.05 * u_c1);
}
vec3 world(vec2 p) {
    float t = u_time, s = 1.0 - exp(-u_scroll * 0.42);        // 0 at the top, towards 1
    float a = 0.55 + s * 3.1 + t * 0.010, e = 0.16 + 0.62 * sin(s * PI * 0.85) + 0.02 * sin(t * 0.13);
    float far = mix(4.3, 3.6, s);
    vec3 eye = vec3(sin(a) * cos(e), sin(e), cos(a) * cos(e)) * far;
    // the planet sits to the right of the words, and lower as you go
    float side = mix(0.72, 0.30, s) * smoothstep(0.6, 1.4, u_wide);
    vec3 rd = ray(p - vec2(side, mix(0.02, -0.25, s)), eye, vec3(0.0), 2.15);
    sun = normalize(vec3(0.72, 0.26, -0.42));
    vec3 c = stars(rd);
    vec2 h = ball(eye, rd, R);
    float seen = h.x > 0.0 ? h.x : 1e3;
    // moons
    for (int i = 0; i < 2; i++) {
        float f = float(i), an = t * (0.035 - 0.012 * f) + 2.2 + f * 2.6; vec3 m = vec3(cos(an) * (3.0 + f * 0.9), 0.22 - 0.4 * f, sin(an) * (3.0 + f * 0.9)); float r = 0.085 - 0.025 * f;
        vec2 k = ball(eye - m, rd, r);
        if (k.x > 0.0 && k.x < seen) { vec3 n = (eye + rd * k.x - m) / r; float cr = noise(n * 6.0) * 0.5 + noise(n * 14.0) * 0.35; c = vec3(0.62, 0.60, 0.62) * (0.45 + cr) * pow(sat(dot(n, sun)), 0.8) + 0.01; }
    }
    if (h.x > 0.0) {
        vec3 q = eye + rd * h.x, n = q;
        vec3 w = n; w.xy *= rot(0.12);
        // bands of cloud, torn along their edges
        float lon = atan(w.z, w.x) + t * 0.02;
        float tear = fbm(vec2(lon * 3.0, w.y * 9.0)) - 0.5, y = w.y * 5.2 + tear * 0.55;
        float bands = 0.5 + 0.5 * sin(y * 2.4 + 0.8 * sin(y * 0.9)), fine = fbm(vec2(lon * 2.0 + y * 1.5, y * 6.0));
        vec3 a1 = mix(vec3(0.16, 0.10, 0.26), vivid(u_c1, 0.8) * 0.42, 0.35), a2 = mix(vec3(0.86, 0.52, 0.38), u_c2, 0.22), a3 = vec3(0.98, 0.82, 0.68);
        vec3 k = mix(a1, a2, bands); k = mix(k, a3, sat(fine * 1.5 - 0.35) * 0.55);
        // a storm in it
        vec2 st = vec2(mod(lon - 2.1 + PI, TAU) - PI, w.y + 0.30) * vec2(1.0, 2.2); float sr = length(st);
        k = mix(k, mix(a3, a2, 0.5 + 0.5 * sin(atan(st.y, st.x) * 2.0 + sr * 38.0 - t * 0.4)), smoothstep(0.24, 0.10, sr) * 0.75);
        float l = dot(n, sun), day = smoothstep(-0.08, 0.32, l) ;
        // the rings' shadow on it
        float sh = -q.y / sun.y; if (sh > 0.0) { vec3 z = q + sun * sh; day *= 1.0 - 0.75 * ringAt(length(z.xz)); }
        c = k * (day * (0.22 + 0.72 * sat(l)));
        // light on its night side, a little, with the music
        c += k * 0.012 + (1.0 - day) * u_c2 * 0.10 * u_bass * u_live * smoothstep(0.55, 0.9, noise(vec2(lon * 9.0, w.y * 12.0)));
        float rim = pow(1.0 - sat(dot(n, -rd)), 3.2);
        c += rim * mix(vec3(0.55, 0.65, 1.0), vec3(1.0, 0.55, 0.35), smoothstep(0.35, -0.05, l)) * smoothstep(-0.30, 0.35, l) * 0.95;
    } else {
        // the air around it, seen edge-on; and the sun rising through it
        float b = dot(eye, rd), d = length(eye - rd * b) - R; vec3 n = normalize(eye - rd * b);
        c += exp(-d * 24.0) * smoothstep(-0.45, 0.45, dot(n, sun)) * mix(vec3(0.45, 0.55, 1.0), vec3(1.0, 0.6, 0.35), 0.45) * 0.6 * step(b, 0.0);
        float sd = sat(dot(rd, sun));
        c += (vec3(1.0, 0.9, 0.8) * pow(sd, 3000.0) * 3.0 + vec3(1.0, 0.7, 0.45) * (0.45 * pow(sd, 140.0) + 0.10 * pow(sd, 14.0))) * (1.0 + 0.3 * u_beat);
    }
    // the rings
    float k = -eye.y / rd.y;
    if (k > 0.0 && k < seen) {
        vec3 q = eye + rd * k; float r = length(q.xz), d = ringAt(r);
        if (d > 0.0) {
            // behind the planet they're in its shadow
            vec2 z = ball(q, sun, R); float lit = z.y > 0.0 && z.x > 0.0 ? 0.03 : 1.0;
            float thru = pow(sat(dot(rd, sun)), 6.0);
            float an = atan(q.z, q.x) - t * 0.12 / pow(r, 1.5);
            float ice = noise(vec2(an * 220.0 / r, r * 260.0));
            float wave = u_live * u_bass * 0.5 * exp(-pow((r - mix(IN, OUT, fract(t * 0.4))) * 9.0, 2.0));
            vec3 col = mix(vec3(0.95, 0.80, 0.66), mix(vec3(0.62, 0.58, 0.72), u_c3, 0.25), noise(vec2(r * 7.0, 1.0)));
            c = mix(c, col * lit * (0.42 + 0.42 * ice + 1.4 * thru + wave) * 0.85, d * 0.88);
        }
    }
    c = 1.0 - exp(-c * 1.35);
    return pow(c, vec3(0.80));
}
`;
