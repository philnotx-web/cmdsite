// A sea of liquid metal in a white studio. Drops rise out of it, hang, and fall back; a kick sends
// a ring over it.
export const scale = 0.8;
export const glsl = `
vec3 drop_[6]; float size_[6];
float map(vec3 p) {
    float h = 0.10 * sin(p.x * 1.1 + u_time * 0.42 + 1.4 * sin(p.z * 0.45)) + 0.08 * sin(p.z * 1.35 - u_time * 0.36 + 1.1 * sin(p.x * 0.7)) + 0.05 * noise(vec2(p.x, p.z) * 1.3 + u_time * 0.12);
    float r = length(p.xz - vec2(0.6, -2.2)), at = (1.0 - u_beat) * 5.0;
    h += 0.10 * u_live * u_beat * sin((r - at) * 7.0) * exp(-pow((r - at) * 1.4, 2.0));
    float d = (p.y - h * (1.0 + 0.8 * u_bass * u_live)) * 0.80;
    for (int i = 0; i < 6; i++) d = smin(d, length(p - drop_[i]) - size_[i], 0.42);
    return d;
}
vec3 studio(vec3 d) {                  // big soft lamps in a pale room, a dark floor line to give it edge
    float y = d.y;
    vec3 c = mix(vec3(0.70, 0.72, 0.755), vec3(0.955, 0.960, 0.970), smoothstep(-0.10, 0.65, y));
    c = mix(c, vec3(0.33, 0.35, 0.40), smoothstep(0.15, 0.03, abs(y - 0.07)) * 0.62);
    c = mix(c, vec3(0.45, 0.47, 0.52), smoothstep(0.10, 0.02, abs(y - 0.50 - 0.25 * d.x)) * 0.35);
    c += vec3(0.35) * smoothstep(0.18, 0.05, length(vec2(d.x + 0.35, y - 0.72))) ;
    // a sheen of the cover's colours
    float a = atan(d.x, -d.z);
    c = mix(c, mix(vivid(u_c1, 1.1), vivid(u_c3, 1.1), 0.5 + 0.5 * sin(a * 2.0 + y * 3.0)) * 0.55 + 0.45, 0.16 * smoothstep(0.0, 0.5, y) * (1.0 + 0.6 * u_mid * u_live));
    return c;
}
vec3 metal(vec3 eye, vec3 rd, float k, vec3 back) {
    vec3 q = eye + rd * k; vec2 e = vec2(0.004 + 0.002 * k, 0.0);
    vec3 n = normalize(vec3(map(q + e.xyy) - map(q - e.xyy), map(q + e.yxy) - map(q - e.yxy), map(q + e.yyx) - map(q - e.yyx)));
    vec3 r = reflect(rd, n); float fr = pow(1.0 - sat(dot(n, -rd)), 4.0);
    // once more off the metal, where the reflection meets it again
    vec3 c = studio(normalize(vec3(r.x, abs(r.y) * 0.96 + 0.02, r.z)));
    if (r.y < 0.05) c *= 0.88;
    float near = map(q + r * 0.35) / 0.35; c *= 0.62 + 0.38 * sat(near * 1.4);
    c = mix(c, vec3(0.97), fr * 0.35);
    return mix(c, back, 1.0 - exp(-k * k * 0.0060));
}
vec3 world(vec2 p) {
    float t = u_time;
    for (int i = 0; i < 6; i++) {
        float f = float(i), ph = fract(t * (0.030 + 0.007 * f) + hash(f + 1.0)), up = sin(ph * PI);
        // at the top of the page they keep to the right, away from the words
        float h = hash(f + 3.0 + floor(t * (0.030 + 0.007 * f) + hash(f + 1.0)) * 5.0), x = mix(0.75 + 2.5 * h, (h - 0.42) * 5.2, smoothstep(0.4, 1.3, u_scroll)) * clamp(u_wide / 1.4, 0.45, 1.0);
        drop_[i] = vec3(x, -0.55 + (1.5 + 0.9 * hash(f + 4.0)) * pow(up, 0.7) + 0.05 * sin(t * 1.3 + f), -1.2 - 2.4 * hash(f + 6.0)); size_[i] = 0.20 + 0.26 * hash(f + 9.0);
    }
    float s = 1.0 - exp(-u_scroll * 0.35);
    vec3 eye = vec3(0.5 * sin(t * 0.05) + 0.4 * s, mix(1.25, 2.35, s), 2.4), rd = ray(p, eye, vec3(0.0, mix(0.72, -0.15, s), -2.6), 1.9);
    // px: a pixel at distance 1. A ray that only just misses something takes a share of it: soft edges
    float k = 0.6, px = 2.0 / (1.9 * u_res.y), was = 9.0, miss = 9.0, at = 0.0; bool hit = false;
    for (int i = 0; i < 66; i++) {
        float d = map(eye + rd * k);
        if (d < 0.0012 * k) { hit = true; break; }
        if (d > was && was < miss * k) { miss = was / k; at = k - was; }
        was = d; k += d; if (k > 24.0) break;
    }
    vec3 back = mix(vec3(0.835, 0.845, 0.865), vec3(0.930, 0.935, 0.945), smoothstep(-0.05, 0.6, rd.y));
    vec3 c = hit ? metal(eye, rd, k, back) : back;
    float some = 1.0 - sat((miss - 0.0012) / (px * 1.6));
    return some > 0.0 ? mix(c, metal(eye, rd, at, back), some) : c;
}
`;
