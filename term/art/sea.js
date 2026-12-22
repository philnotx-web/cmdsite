// The sea at night. The moon lies on the water, the swell follows the bass, and every so often a
// whale comes up.
export const still = 9.6;
export const glsl = `
float wave(vec2 p, int n) {
    float s = 0.0, a = 0.34, f = 0.75, t = u_time * 0.8; vec2 q = p;
    for (int i = 0; i < 6; i++) {
        if (i >= n) break;
        float w = 1.0 - abs(sin(dot(q, vec2(0.8, 0.6)) * f + t * (1.0 + 0.23 * float(i)) + 1.6 * noise(q * f * 0.55 + t * 0.25)));
        s += a * w * w; a *= 0.46; f *= 1.95; q *= rot(1.15);
    }
    return s * (0.62 + 0.55 * u_bass * u_live);
}
float whale(vec3 p, float a) {         // on its way out of the water and back; a: how far, 0..1
    vec3 q = p - vec3(-0.80 + a * 1.6, -1.25 + 2.75 * sin(PI * a), 0.0);
    q.xy *= rot(1.25 - 2.3 * a);
    float d = ball(q - vec3(0.12, 0.0, 0.0), vec3(1.02, 0.36, 0.38));
    d = smin(d, cone(q, vec3(-0.5, 0.0, 0.0), vec3(-1.45, 0.10, 0.0), 0.26, 0.055), 0.2);
    vec3 s = vec3(q.xy, abs(q.z));
    float fl = ball(s - vec3(-1.62, 0.12, 0.26), vec3(0.17, 0.035, 0.32));          // the fluke
    vec3 f = s - vec3(0.42, -0.14, 0.32); f.yz *= rot(-0.7);
    d = smin(d, min(fl, ball(f - vec3(-0.10, 0.0, 0.30), vec3(0.13, 0.03, 0.42))), 0.07);
    return smin(d, ball(q - vec3(-0.45, 0.33, 0.0), vec3(0.12, 0.08, 0.03)), 0.05);
}
vec3 sky(vec3 d, vec3 md) {
    vec3 c = mix(mix(u_c2, u_c1, 0.5) * 0.13, u_c1 * 0.012, sat(d.y * 2.6));
    float m = distance(d, md);
    float disc = smoothstep(0.158, 0.152, m); vec2 f = (d.xy - md.xy) * 9.0;
    c += disc * mix(vec3(1.0, 0.97, 0.9), u_c3, 0.15) * (0.75 + 0.75 * fbm(f * 1.3 + 3.0));
    c += mix(u_c3, vec3(1.0), 0.4) * (0.34 * exp(-m * 7.0) + 0.035 * exp(-m * 1.8)) * (1.0 - disc);
    float cl = fbm(vec2(d.x * 3.0 + u_time * 0.02, d.y * 12.0));
    c = mix(c, c * 0.35 + u_c1 * 0.05, smoothstep(0.5, 0.75, cl) * 0.8 * smoothstep(0.0, 0.10, d.y));
    c += speck(d.xy * 1.7, 20.0) * (1.0 - disc) * smoothstep(0.08, 0.3, d.y);
    return c;
}
vec3 scene(vec2 p) {
    float t = u_time;
    float yaw = 0.10 * sin(t * 0.11) + 0.35 * u_spin + 0.06 * u_mouse.x;
    vec3 eye = vec3(0.0, 1.55 + 0.12 * sin(t * 0.5), 0.0);
    vec3 rd = normalize(vec3(p.x, p.y - 0.16, -1.9)); rd.xy *= rot(0.02 * sin(t * 0.4)); rd.xz *= rot(yaw);
    vec3 md = normalize(vec3(0.0, 0.235, -1.0)); eye.z = -t * 0.35;
    // the whale, every 16 s
    float wt = mod(t, 16.0), a = sat((wt - 8.2) / 3.4); bool up = a > 0.0 && a < 1.0;
    vec3 wo = vec3(-0.10, 0.0, eye.z - 4.7);
    float land = wt - 11.2;
    vec3 c; float k = 0.0; int what = 0;
    if (rd.y < 0.12 || up) {
        k = up ? 2.6 : rd.y < 0.0 ? max(0.0, (0.75 - eye.y) / rd.y) : 4.5;
        if (rd.y < 0.0) k = min(k, max(0.0, (0.75 - eye.y) / rd.y));
        for (int i = 0; i < 80; i++) {
            vec3 q = eye + rd * k; float d = (q.y - wave(q.xz, 3)) * 0.62; int w = 1;
            if (up) { float wd = whale(q - wo, a) * 0.9; if (wd < d) { d = wd; w = 2; } }
            if (d < 0.0025 * k) { what = w; break; }
            k += d; if (k > 34.0) break;
        }
    }
    if (what == 0) c = sky(rd, md);
    else {
        vec3 q = eye + rd * k; vec3 n;
        if (what == 1) {
            float e = 0.012 + 0.004 * k, h = wave(q.xz, 6);
            n = normalize(vec3(h - wave(q.xz + vec2(e, 0.0), 6), e, h - wave(q.xz + vec2(0.0, e), 6)));
            float fr = 0.04 + 0.96 * pow(1.0 - sat(dot(n, -rd)), 5.0);
            vec3 r = reflect(rd, n); r.y = abs(r.y);
            float gl = pow(sat(dot(normalize(r), md)), 90.0);
            c = mix(u_c1 * 0.05, u_c3 * 0.28, pow(sat(h * 1.35), 2.0)) + sky(r, md) * fr * 0.8;
            c += mix(vec3(1.0, 0.96, 0.88), u_c3, 0.2) * gl * 2.6;
            c += vec3(0.7, 0.85, 1.0) * 0.28 * smoothstep(0.50, 0.75, h) * noise(q.xz * 9.0);
            // rings and foam where the whale is
            float wd = length(q.xz - wo.xz - vec2(0.3, 0.0)), foam = (up ? 1.0 : 0.0) + (land > 0.0 ? exp(-land * 0.8) : 0.0);
            c += vec3(0.8, 0.92, 1.0) * foam * (exp(-pow((wd - 0.7 - max(0.0, land) * 0.9) * 2.0, 2.0)) * (0.35 + 0.9 * noise(q.xz * 7.0 + t)));
        } else {
            vec2 e = vec2(0.012, 0.0); vec3 z = q - wo;
            n = normalize(vec3(whale(z + e.xyy, a) - whale(z - e.xyy, a), whale(z + e.yxy, a) - whale(z - e.yxy, a), whale(z + e.yyx, a) - whale(z - e.yyx, a)));
            float rim = pow(1.0 - sat(dot(n, -rd)), 1.8), wet = pow(sat(dot(reflect(rd, n), normalize(vec3(-0.3, 0.8, 0.2)))), 10.0);
            c = u_c1 * 0.10 + u_c3 * 0.35 * sat(dot(n, normalize(vec3(-0.5, 0.7, 0.5)))) + mix(u_c3, vec3(1.0), 0.5) * rim * 1.1 + wet * 0.9;
            c += vec3(0.6, 0.7, 0.85) * 0.25 * sat(-n.y) * (0.4 + 0.6 * step(0.4, fract(z.z * 14.0)));
        }
        c = mix(c, sky(normalize(vec3(rd.x, 0.02, rd.z)), md) * 0.8, 1.0 - exp(-k * k * 0.0022));
    }
    // spray
    float burst = up ? smoothstep(0.0, 0.10, a) * (1.0 - smoothstep(0.22, 0.6, a)) : land > 0.0 && land < 2.2 ? smoothstep(0.0, 0.2, land + 0.3) * exp(-land * 1.6) * 1.5 : 0.0;
    if (burst > 0.01) {
        vec2 s = p - vec2(up && a < 0.6 ? -0.28 : 0.10, -0.36); float an = atan(s.x, max(0.001, s.y + 0.1)), r = length(s);
        float jets = noise(vec2(an * 9.0, r * 5.0 - t * 5.0)) * smoothstep(0.85, 0.1, r) * smoothstep(1.35, 0.3, abs(an)) * step(-0.05, s.y);
        c += vec3(0.85, 0.94, 1.0) * burst * smoothstep(0.35, 0.8, jets) * 1.3;
    }
    return c;
}
`;
