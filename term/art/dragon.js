// A long dragon, coiling through the clouds on its own slow wave, breathing fire.
export const still = 3.1;
export const glsl = `
float fire_;
vec3 path(float x) {                   // the body's middle at x (it swims, so this moves)
    float t = u_time * 1.15;
    float a = x * 2.1 + t;
    float amp = 0.36 * smoothstep(1.6, 0.4, x) + 0.05;
    return vec3(x, amp * sin(a) + 0.10 * sin(t * 0.5), amp * 1.1 * cos(a));
}
float thick(float x) { return 0.25 * smoothstep(-2.7, -0.2, x) * (1.0 - 0.28 * smoothstep(0.5, 1.2, x)) + 0.012; }
float jaw(vec3 h, float open_) {
    h /= 1.38;       // the head, h from the end of the neck, x forward
    vec3 q = vec3(h.x, h.y, abs(h.z));
    float d = ball(h - vec3(0.10, 0.03, 0.0), vec3(0.26, 0.17, 0.18));
    // the upper jaw, nose up at the end
    d = smin(d, cone(h * vec3(1.0, 1.25, 1.0), vec3(0.16, 0.04, 0.0), vec3(0.58, 0.05, 0.0), 0.15, 0.095), 0.07);
    d = smin(d, ball(q - vec3(0.60, 0.10, 0.055), vec3(0.065, 0.045, 0.045)), 0.04);
    d = smin(d, ball(q - vec3(0.22, 0.17, 0.095), vec3(0.12, 0.045, 0.06)), 0.04);          // brows
    // the lower one, on its hinge
    vec3 l = h - vec3(0.08, -0.05, 0.0); l.xy *= rot(-open_ * 0.62);
    d = smin(d, cone(l * vec3(1.0, 1.3, 1.0), vec3(0.0, -0.03, 0.0), vec3(0.45, -0.04, 0.0), 0.12, 0.055), 0.03);
    // teeth
    float tx = (fract(h.x * 11.0) - 0.5) / 11.0;
    if (h.x > 0.22 && h.x < 0.62) d = min(d, max(length(vec2(tx, q.z - 0.075)) - 0.024 * sat((h.y + 0.13) / 0.10), max(h.y + 0.02, -h.y - 0.13)) * 0.5);
    // horns, swept back, and a beard
    d = min(d, cone(q, vec3(0.06, 0.15, 0.10), vec3(-0.22, 0.34, 0.19), 0.045, 0.026));
    d = min(d, cone(q, vec3(-0.22, 0.34, 0.19), vec3(-0.50, 0.40, 0.17), 0.026, 0.004));
    d = min(d, cone(q, vec3(-0.06, 0.05, 0.15), vec3(-0.30, 0.10, 0.31), 0.05, 0.006));
    d = min(d, cone(q, vec3(-0.03, -0.06, 0.14), vec3(-0.24, -0.10, 0.27), 0.045, 0.006));
    return d * 1.38;
}
const float NECK = 0.62;
vec3 toHead(vec3 p) {
    vec3 c = path(NECK);
    p -= c; p.xy *= rot(0.10 * sin(u_time * 0.8) + 0.10); p.xz *= rot(0.18 * sin(u_time * 0.6) - 0.12);
    return p;
}
vec2 map(vec3 p) {
    // the nearest place on the body: from x, corrected twice
    float x = p.x;
    for (int i = 0; i < 2; i++) { vec3 a = path(x), g = (path(x + 0.02) - a) / 0.02; x += dot(p - a, g) / dot(g, g); }
    x = clamp(x, -2.9, NECK);
    vec3 c = path(x), g = normalize(path(x + 0.02) - c), o = p - c;
    vec3 up = normalize(vec3(0.0, 1.0, 0.0) - g * g.y), side = cross(g, up);
    float a = atan(dot(o, side), dot(o, up)), r = length(o), w = thick(x);
    // scales: rows set off against each other, each a little shell
    vec2 s = vec2(x * 15.0, a / TAU * 14.0); s.y += 0.5 * mod(floor(s.x), 2.0);
    vec2 f = fract(s) - 0.5;
    float scale = (0.5 - length(f * vec2(0.8, 1.0))) * 0.05 * (0.4 + w * 3.0);
    float d = r - w - scale * smoothstep(3.05, 2.0, abs(a));
    // the fin along the back
    float fin = max(abs(dot(o, side)) - 0.012, abs(dot(o, up) - w) - 0.13 * (0.45 + 0.55 * abs(fract(x * 6.0) * 2.0 - 1.0)) * smoothstep(-2.9, -1.2, x));
    fin = max(fin, abs(dot(o, g)) - 0.03);
    vec2 m = vec2(d * 0.72, 0.0);
    if (fin * 0.6 < m.x) m = vec2(fin * 0.6, 1.0);
    // two pairs of legs, trailing
    for (int i = 0; i < 2; i++) {
        float lx = i == 0 ? 0.42 : -0.95; vec3 b = path(lx), q = p - b; q.z = abs(q.z);
        float k = 0.10 * sin(u_time * 2.0 + float(i) * 2.0);
        vec3 kn = vec3(-0.20 + k, -0.26, 0.26), ft = vec3(-0.02 + k, -0.44, 0.30);
        float l = min(cone(q, vec3(0.0, -0.05, 0.12), kn, 0.10, 0.05), cone(q, kn, ft, 0.05, 0.032));
        for (int j = -1; j < 2; j++) l = min(l, cone(q, ft, ft + vec3(0.13, -0.05, 0.08 * float(j)), 0.026, 0.004));
        if (l < m.x) m = vec2(l, 0.5);
    }
    float h = jaw(toHead(p), 0.35 + 0.65 * fire_);
    if (h < m.x + 0.02) m = vec2(smin(m.x, h, 0.05), h < m.x ? 2.0 : m.y);
    return m;
}
vec3 scene(vec2 p) {
    float t = u_time, ft = mod(t, 5.2);
    fire_ = smoothstep(1.6, 1.9, ft) * (1.0 - smoothstep(3.9, 4.5, ft));
    float yaw = 0.38 * sin(t * 0.23) + u_spin + 0.15 * u_mouse.x;
    vec3 eye = vec3(sin(yaw), 0.16 + 0.10 * sin(t * 0.2), cos(yaw)) * 6.0;
    vec3 at = vec3(u_wide > 1.35 ? 0.05 : 0.55, 0.02, 0.0);
    vec3 rd = ray(p, eye + at, at, 4.6 * min(1.0, max(0.75, u_wide * 0.75))); eye += at;
    vec3 c = vec3(0.0);
    // clouds, lit from within when there's fire
    float cl = fbm(vec2(p.x * 1.1 - t * 0.10, p.y * 1.7) + fbm(p * 1.4 - t * 0.05));
    c += mix(u_c1 * 0.5, u_c2 * 0.4, sat(p.y * 0.5 + 0.5)) * smoothstep(0.52, 0.95, cl) * 0.30;
    c += vec3(1.0, 0.35, 0.08) * fire_ * 0.22 * smoothstep(0.45, 0.9, cl) * exp(-length(p - vec2(u_wide * 0.7, 0.0)) * 1.2);
    float k = 3.6; vec2 m = vec2(0.0); bool hit = false; float near = 1.0;
    for (int i = 0; i < 80; i++) {
        m = map(eye + rd * k); if (m.x < 0.004) { hit = true; break; }
        near = min(near, m.x); k += m.x * 0.9; if (k > 9.0) break;
    }
    float far = hit ? k : 9.0;
    if (hit) {
        vec3 q = eye + rd * k; vec2 e = vec2(0.006, 0.0);
        vec3 n = normalize(vec3(map(q + e.xyy).x - map(q - e.xyy).x, map(q + e.yxy).x - map(q - e.yxy).x, map(q + e.yyx).x - map(q - e.yyx).x));
        float key = sat(dot(n, normalize(vec3(-0.3, 0.85, 0.5)))), rim = pow(1.0 - sat(dot(n, -rd)), 2.5), spec = pow(sat(dot(reflect(rd, n), normalize(vec3(-0.3, 0.85, 0.5)))), 18.0);
        vec3 skin = mix(u_c1, u_c3, sat(0.5 + 0.30 * q.x + 0.25 * n.y));
        vec3 gold = vec3(1.0, 0.72, 0.28);
        if (m.y > 1.5) { skin = mix(skin, gold, 0.25); vec3 z = toHead(q) / 1.38; skin = mix(skin, vec3(1.0, 0.97, 0.88), smoothstep(-0.10, -0.22, z.x) + smoothstep(0.16, 0.22, z.y) * step(z.x, 0.1)); if (z.y < -0.01 && z.y > -0.12 && z.x > 0.24 && abs(z.z) < 0.09) skin = vec3(0.9, 0.12, 0.10); }
        if (m.y > 0.9 && m.y < 1.1) skin = u_c2;
        c = skin * (0.07 + 1.25 * key) + spec * vec3(1.0, 0.95, 0.85) * 1.6 + rim * u_c2 * 1.1;
        c *= 0.4 + 0.6 * smoothstep(0.0, 0.10, map(q + n * 0.10).x * 1.3);
        vec3 h = toHead(q);
        // its own fire lights its head and neck
        vec3 mouth = vec3(1.15, -0.05, 0.0) - h;
        c += fire_ * vec3(1.0, 0.45, 0.12) * 0.7 * sat(dot(n, normalize(mouth)) * 0.6 + 0.4) * exp(-length(mouth) * 1.5);
        // eyes
        vec3 ey = vec3(h.x, h.y, abs(h.z)) / 1.38 - vec3(0.27, 0.125, 0.125);
        c = mix(c, vec3(1.0, 0.85, 0.2) * 3.0, smoothstep(0.050, 0.030, length(ey)));
    } else c += u_c2 * 0.35 * exp(-near * 30.0);
    // the fire: a cone out of its mouth, walked through
    if (fire_ > 0.01) {
        vec3 f = vec3(0.0); float s = 0.0;
        vec3 a = toHead(eye), b = toHead(eye + rd) - a;
        for (int i = 0; i < 26; i++) {
            float kk = mix(4.6, 7.4, (float(i) + hash(p * 91.0 + float(i))) / 26.0);
            if (kk > far) break;
            vec3 h = a + b * kk - vec3(0.62, -0.02, 0.0);
            float len = 2.2 * fire_, along = h.x / len;
            if (along < 0.0 || along > 1.0) continue;
            float w = 0.05 + 0.44 * pow(along, 0.8);
            vec3 flow = vec3(h.x * 2.6 - t * 7.5, h.y * 4.0 - t * 1.2, h.z * 4.0);
            float g = fbm(flow) * 1.25 + 0.35 - length(h.yz + vec2(-0.16 * along * along, 0.0)) / w - along * 0.35;
            g = sat(g * 2.2);
            f += mix(mix(vec3(0.9, 0.10, 0.03), vec3(1.0, 0.48, 0.08), sat(g * 1.6)), vec3(1.0, 0.95, 0.75), sat(g * g * 1.3 - along * 0.9)) * g;
        }
        c += f * 0.46;
    }
    // embers
    vec2 em = p * 7.0 + vec2(-t * 2.4, -t * 0.7); vec2 ce = floor(em);
    c += vec3(1.0, 0.5, 0.15) * step(0.93, hash(ce)) * smoothstep(0.22, 0.0, length(fract(em) - 0.5 + 0.25 * sin(t * 3.0 + hash(ce + 4.0) * 20.0))) * (0.25 + fire_);
    return c;
}
`;
