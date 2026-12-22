// A chrome heart, beating (with the bass, when there's music), bound in thorns, with a crown of
// light behind it and sparks thrown off at every beat.
export const still = 2.35;
export const glsl = `
float beat_, open_;
float heartOnly(vec3 p) {
    p /= 1.0 + 0.055 * beat_;
    p.y += 0.04;
    float x = abs(p.x);
    // two lobes and a point, rounded together
    vec3 q = vec3(x, p.y, p.z);
    float lobe = ball(q - vec3(0.315, 0.25, 0.0), vec3(0.355, 0.36, 0.30));
    vec3 a = vec3(0.30, 0.20, 0.0), b = vec3(0.0, -0.74, 0.0);
    float tip = cone(q * vec3(1.0, 1.0, 1.15), a, b, 0.33, 0.004);
    float d = smin(lobe, tip, 0.09);
    // engraved: a groove along the edge of the front
    return d + 0.012 * smoothstep(0.03, 0.0, abs(abs(p.z) - 0.17)) ;
}
vec2 map(vec3 p) {
    vec2 r = vec2(heartOnly(p), 0.0);
    // the thorns: two strands twisted round it, held tight
    vec3 q = p; q.xy *= rot(0.40); q.y += 0.06;
    float a = atan(q.z, q.x), rad = 0.0;
    // how far out the heart is in that direction, roughly
    float hug = 1.0 / sqrt(pow(cos(a) / 0.62, 2.0) + pow(sin(a) / 0.31, 2.0)) + 0.02 + 0.03 * beat_;
    vec2 s = vec2(length(q.xz) - hug, q.y - 0.05 * sin(a * 2.0));
    float w = a * 7.0;
    vec2 s1 = s - 0.035 * vec2(cos(w), sin(w)), s2 = s + 0.035 * vec2(cos(w), sin(w));
    float wire = (min(length(s1), length(s2)) - 0.020) * 0.55;
    float n = 14.0, k = (fract(a / TAU * n) - 0.5) * TAU / n * hug;
    float th = floor(a / TAU * n), up = mod(th, 2.0) * 2.0 - 1.0;
    float thorn = max(length(vec2(k, s.x * 0.5)) - 0.045 * (1.0 - abs(s.y) / 0.17), -s.y * up - 0.02) * 0.45;
    float t = min(wire, thorn);
    if (t < r.x) r = vec2(t, 1.0);
    return r;
}
vec3 scene(vec2 p) {
    float t = u_time, ph = fract(t * 0.95);
    // lub-dub by itself, or the kick
    float self = exp(-pow((ph - 0.08) * 14.0, 2.0)) + 0.6 * exp(-pow((ph - 0.30) * 14.0, 2.0));
    beat_ = mix(self, 0.35 * self + 1.1 * u_beat + 0.4 * u_bass, u_live);
    float yaw = 0.55 * sin(t * 0.45) + u_spin + 0.2 * u_mouse.x;
    vec3 eye = vec3(sin(yaw), 0.10 + 0.12 * sin(t * 0.3), cos(yaw)) * 4.4;
    vec3 rd = ray(p, eye, vec3(0.0), 4.1);
    vec3 c = vec3(0.0);
    // the crown: rays behind it, longer with every beat
    float r = length(p * vec2(1.0, 0.95)), a = atan(p.y, p.x);
    float rays = pow(0.5 + 0.5 * cos(a * 24.0 + 0.0 * t), 6.0) * (0.5 + 0.5 * noise(vec2(a * 6.0, t * 0.6)));
    float reach = 0.98 + 0.25 * beat_ + 0.16 * noise(vec2(a * 9.0, t * 0.8));
    c += lights(0.5 + 0.5 * sin(a * 2.0 + t * 0.2)) * rays * smoothstep(reach, reach - 0.35, r) * smoothstep(0.66, 0.85, r) * 0.42;
    c += u_c2 * 0.10 * exp(-r * r * 1.6) * (0.7 + 0.7 * beat_);
    // a ring of light that leaves at every beat
    float w = mix(0.6, 1.9, ph), ring = abs(r - w);
    c += mix(u_c2, u_c3, ph) * exp(-ring * 26.0) * (1.0 - ph) * 0.7;
    c += speck(p + vec2(0.0, -t * 0.05), 14.0) * u_c3;

    float k = 3.2, d; vec2 m = vec2(0.0); bool hit = false; float near = 1.0;
    for (int i = 0; i < 80; i++) {
        m = map(eye + rd * k);
        if (m.x < 0.0025) { hit = true; break; }
        near = min(near, m.x);
        k += m.x * 0.85;
        if (k > 5.8) break;
    }
    if (!hit) return c + mix(u_c2, vec3(1.0), 0.3) * 0.35 * exp(-near * 30.0);
    vec3 q = eye + rd * k; vec2 e = vec2(0.004, 0.0);
    vec3 n = normalize(vec3(map(q + e.xyy).x - map(q - e.xyy).x, map(q + e.yxy).x - map(q - e.yxy).x, map(q + e.yyx).x - map(q - e.yyx).x));
    vec3 rr = reflect(rd, n);
    float fres = pow(1.0 - abs(dot(n, rd)), 3.0);
    if (m.y < 0.5) {
        rr.xz *= rot(-yaw);
        rr.y += 0.05 * sin(q.x * 6.0 + t) - 0.12;
        vec3 v = badge(normalize(rr), mix(u_c2, u_c1, sat(0.4 - q.y))) * 0.62;
        vec3 L = normalize(vec3(-0.5, 0.8, 0.75)); L.xz *= rot(-yaw);
        v += u_c2 * (0.16 + 0.85 * pow(sat(dot(n, L)), 1.5)) + pow(sat(dot(reflect(rd, n), L)), 26.0) * 2.2;
        // under the metal it's red hot when it beats
        v += u_c2 * (0.10 + beat_ * 0.45) * (1.0 - fres);
        c = v * 0.85 + fres * u_c3 * 1.5;
        // shadow under the thorns
        c *= mix(0.12, 1.0, smoothstep(0.0, 0.08, map(q + n * 0.08).x));
    } else {
        c = vec3(0.9, 0.95, 1.0) * (0.25 + 1.5 * sat(dot(n, normalize(vec3(-0.4, 0.8, 0.5))))) + room(rr) * 0.6;
    }
    return c;
}
`;
