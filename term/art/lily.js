// A red spider lily: it opens, burns away from its tips, and grows again from the ember.
export const still = 5;
export const glsl = `
float open_, burn_;
vec3 fold(vec3 p, float n, float off, out float id) {   // one of n petals round the stem: x out, y up, z across
    float a = atan(p.z, p.x) + off, s = TAU / n; id = floor(a / s + 0.5); a -= id * s;
    float r = length(p.xz); return vec3(r * cos(a), p.y, r * sin(a));
}
// a strip along an arc that starts upwards and curls outwards and back
vec3 strip(vec3 q, float curl, float len, out float s) {
    float R = len / curl;
    vec2 c = vec2(R, 0.0), d = q.xy - c;
    float a = atan(d.y, -d.x); if (a < -1.2) a += TAU;      // 0 at the root
    s = clamp(a * R / len, 0.0, 1.0);
    float aa = s * curl; vec2 at = c + R * vec2(-cos(aa), sin(aa)), nn = vec2(-cos(aa), sin(aa));
    vec2 o = q.xy - at;
    return vec3(dot(o, nn), dot(o, vec2(sin(aa), cos(aa))), q.z);
}
vec2 map(vec3 p) {
    vec2 m = vec2(1e3, 0.0); float id, s;
    p.y += 0.12;
    for (int l = 0; l < 2; l++) {
        float f = float(l);
        vec3 q = fold(p, 6.0, f * TAU / 12.0 + 0.1, id);
        q.x -= 0.05; q.y += 0.04;
        float cu = mix(0.35, 4.1 - f * 0.55, open_) + 0.10 * sin(u_time * 0.9 + id * 1.7 + f);
        vec3 k = strip(q, cu, 1.55 - f * 0.12, s);
        float w = (0.115 * sin(PI * pow(s, 0.75)) + 0.012) * (1.0 + 0.16 * sin(s * 26.0 + id));
        float d = length(max(abs(k) - vec3(0.004 + 0.02 * (1.0 - s), 0.02, w), 0.0)) - 0.012;
        k.x -= 1.5 * k.z * k.z;
        if (d * 0.6 < m.x) m = vec2(d * 0.6, 1.0 + s * 0.98);
    }
    // the stamens, long and thin, curving up again, with a grain at each end
    vec3 q = fold(p, 9.0, 0.3, id); q.x -= 0.03;
    vec3 k = strip(q, mix(0.15, 1.75, open_) + 0.08 * sin(u_time * 1.1 + id * 2.3), 1.95, s);
    float d = length(max(abs(k) - vec3(0.0, 0.01, 0.0), 0.0)) - 0.011 - 0.03 * smoothstep(0.985, 1.0, s);
    if (d * 0.7 < m.x) m = vec2(d * 0.7, 3.0 + s * 0.98);
    d = cone(p + vec3(0.05 * sin(p.y * 1.5 + 0.6) - 0.028, 0.0, 0.0), vec3(0.0, 0.0, 0.0), vec3(0.0, -2.2, 0.0), 0.05, 0.034);
    if (d < m.x) m = vec2(d, 5.0);
    return m;
}
// what's burnt: from the tips inwards
float burnt(float s, vec3 q) { return burn_ * 1.5 - (1.0 - s) - 0.35 * noise(q * 7.0) + 0.02; }
vec3 scene(vec2 p) {
    float t = u_time, T = mod(t, 16.0);
    open_ = smoothstep(0.0, 3.4, T) * (0.94 + 0.05 * u_bass);
    burn_ = smoothstep(8.6, 14.6, T);
    float yaw = t * 0.16 + u_spin;
    float tilt = 0.40 + 0.10 * sin(t * 0.23) + 0.1 * u_mouse.y;
    vec3 at = vec3(0.0, 0.22, 0.0), eye = at + vec3(sin(yaw) * cos(tilt), sin(tilt), cos(yaw) * cos(tilt)) * 5.2;
    vec3 rd = ray(p, eye, at, 4.1);
    vec3 c = vec3(0.0);
    c += vec3(0.8, 0.05, 0.10) * 0.16 * exp(-dot(p, p) * 1.1);
    c += lights(0.5) * 0.0;
    vec3 red = mix(vec3(1.0, 0.06, 0.10), u_c2, 0.30);
    float k = 3.0; vec2 m; bool hit = false; vec3 ember = vec3(0.0);
    for (int i = 0; i < 90; i++) {
        vec3 q = eye + rd * k; m = map(q);
        if (m.x < 0.0035) {
            float s = m.y < 5.0 ? fract(m.y) / 0.98 : 0.0, b = m.y < 5.0 ? burnt(s, q) : -1.0;
            if (b < 0.0) { hit = true; break; }
            // gone: the ray goes on through, past the glowing edge
            ember += vec3(1.0, 0.35, 0.06) * 0.55 * exp(-b * 16.0); k += 0.05; continue;
        }
        k += m.x; if (k > 7.6) break;
    }
    if (hit) {
        vec3 q = eye + rd * k; vec2 e = vec2(0.005, 0.0);
        vec3 n = normalize(vec3(map(q + e.xyy).x - map(q - e.xyy).x, map(q + e.yxy).x - map(q - e.yxy).x, map(q + e.yyx).x - map(q - e.yyx).x));
        if (dot(n, rd) > 0.0) n = -n;
        vec3 L = normalize(vec3(-0.4, 0.9, 0.35)); L.xz *= rot(-yaw);
        float dif = sat(dot(n, L) * 0.6 + 0.4), thru = pow(sat(dot(rd, L) * 0.5 + 0.5), 2.0), rim = pow(1.0 - sat(dot(n, -rd)), 2.0);
        float s = fract(m.y) / 0.98;
        if (m.y < 3.0) c = red * (0.10 + 0.95 * dif * dif + 0.4 * thru) * mix(0.55, 1.15, s) + rim * mix(red, vec3(1.0, 0.75, 0.7), 0.6) * 0.9;
        else if (m.y < 5.0) c = mix(red * 0.9, vec3(1.0, 0.85, 0.35) * 1.8, smoothstep(0.97, 1.0, s)) * (0.5 + 0.8 * dif);
        else c = vec3(0.12, 0.42, 0.20) * (0.15 + 0.8 * dif) + rim * u_c3 * 0.35;
        if (m.y < 5.0) { float b = burnt(s, q); c = mix(c, vec3(0.03, 0.02, 0.02), smoothstep(-0.22, -0.07, b)); c += vec3(1.0, 0.42, 0.08) * 2.8 * smoothstep(-0.085, -0.01, b); }
        c *= mix(1.15, 0.5, smoothstep(4.4, 6.4, k));
    }
    c += ember;
    // flames off the burning edge, and sparks rising
    float fl = burn_ * (1.0 - smoothstep(0.88, 1.0, burn_));
    if (fl > 0.0) {
        vec2 f = p * vec2(1.0, 0.8); float g = fbm(vec3(f.x * 3.0, f.y * 2.0 - t * 2.4, t * 0.5));
        float zone = smoothstep(1.35, 0.35, length(p - vec2(0.0, 0.25))) ;
        g = sat((g - 0.52 + 0.10 * zone) * 4.0) * zone * min(1.0, fl * 4.0);
        c += mix(vec3(0.9, 0.12, 0.03), vec3(1.0, 0.75, 0.3), g) * g * 0.8;
    }
    for (int i = 0; i < 2; i++) {
        vec2 em = p * (5.0 + 3.0 * float(i)); em.y -= t * (1.2 + float(i) * 0.5); vec2 ce = floor(em);
        c += vec3(1.0, 0.48, 0.12) * step(0.90, hash(ce + 7.0 * float(i))) * smoothstep(0.20, 0.0, length(fract(em) - 0.5 + 0.28 * sin(t * 2.0 + hash(ce) * 20.0))) * (0.15 + 1.3 * min(1.0, fl * 3.0));
    }
    return c;
}
`;
