// Under water. At the top of the page the light still falls in from above; further down it's dark,
// and the jellyfish are the light.
export const scale = 0.62;
export const glsl = `
// one jellyfish: q in its own size, how it's lit; the bell pumps, the arms trail behind
vec4 jelly(vec2 q, float id, float blur) {
    float ph = u_time * (0.9 + 0.3 * hash(id)) + id * 2.4, pump = 0.5 + 0.5 * sin(ph + 0.6 * sin(ph)); pump = mix(pump, sat(pump * 0.6 + u_bass * 0.8), u_live * 0.7);
    float w = 0.50 - 0.10 * pump, hh = 0.40 + 0.09 * pump;
    vec2 b = vec2(q.x / w, q.y / hh);
    float r = length(vec2(b.x, max(b.y, b.y * 2.4)));       // a dome, tucked in below
    float hem = 0.05 * sin(q.x * 34.0 + id) * smoothstep(0.1, -0.1, q.y);
    float in_ = smoothstep(1.0 + blur, 1.0 - blur - 0.04, r + hem);
    float shell = smoothstep(0.55, 1.0, r) * in_;
    float ribs = pow(abs(sin(asin(clamp(b.x / max(0.15, sqrt(max(0.0, 1.0 - b.y * b.y * 0.9))), -1.0, 1.0)) * 7.0)), 6.0);
    float core = exp(-pow(length(vec2(q.x, q.y - 0.07) * vec2(1.0, 1.5)) * 5.0, 2.0));
    float light = in_ * (0.16 + 0.10 * ribs) + shell * 0.55 + core * 0.8;
    float arms = 0.0;
    if (q.y < 0.05) {
        float dn = -q.y;
        for (int i = 0; i < 9; i++) {
            float f = (float(i) - 4.0) / 4.0, len = 1.5 + 0.9 * hash(id + float(i) * 3.0);
            if (dn > len) continue;
            float x = f * w * 0.88 * (1.0 - 0.25 * sat(dn)) + (0.05 + 0.12 * dn) * sin(dn * (3.4 + f) - u_time * 1.3 + id * 3.0 + f * 2.0) + 0.05 * sin(dn * 9.0 - u_time * 2.0 + float(i));
            float th = 0.006 + blur * 0.12;
            arms += th / (abs(q.x - x) + th) * smoothstep(len, len * 0.2, dn) * smoothstep(-0.05, 0.08, dn) * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(dn * 16.0 - u_time * 3.0 + float(i) * 2.0), 3.0));
        }
        // the frilled ones in the middle
        float fr = 0.06 * sin(dn * 7.0 - u_time * 1.6 + id) ;
        arms += 0.55 * smoothstep(0.11, 0.0, abs(q.x - fr) - 0.03 * sin(dn * 30.0 + q.x * 20.0)) * smoothstep(1.1, 0.1, dn) * (0.5 + 0.5 * noise(vec2(q.x * 22.0, dn * 14.0 - u_time)));
    }
    return vec4(light, arms * smoothstep(1.1, 0.5, abs(q.x)), core, in_);
}
vec3 world(vec2 p) {
    float t = u_time, deep = 1.0 - exp(-u_scroll * 0.55);
    vec3 c = mix(mix(vec3(0.004, 0.030, 0.062), vec3(0.012, 0.115, 0.170), sat(p.y * 0.5 + 0.5)), mix(vec3(0.003, 0.008, 0.022), vec3(0.004, 0.022, 0.050), sat(p.y * 0.5 + 0.5)), deep);
    // shafts of light from the surface
    vec2 src = vec2(0.5, 2.3 + deep * 1.2); vec2 d = p - src; float an = atan(d.x, -d.y);
    float sh = noise(vec2(an * 9.0 + t * 0.06, t * 0.10)) * noise(vec2(an * 21.0 - t * 0.09, 4.0 + t * 0.07));
    c += vec3(0.16, 0.55, 0.62) * pow(sat(sh * 1.7), 2.0) * exp(-length(d) * 0.62) * 1.25 * mix(0.55, 1.0, smoothstep(-0.9, 0.3, p.x / u_wide)) * (1.0 - deep * 0.85);
    // the ripple of the surface, right at the top
    float ca = 0.0; vec2 q = vec2(p.x * 2.4, (p.y - 1.0) * 7.0) + vec2(t * 0.15, u_scroll * 6.0);
    for (int i = 0; i < 3; i++) { q += vec2(sin(q.y * 1.3 + t * 0.5), cos(q.x * 1.1 - t * 0.4)) * 0.6; ca += abs(sin(q.x + q.y)); }
    c += vec3(0.25, 0.75, 0.8) * pow(sat(1.0 - ca / 3.0), 3.0) * smoothstep(0.1, 1.0, p.y - u_scroll * 1.4) * mix(0.25, 0.55, smoothstep(-0.9, 0.7, p.x / u_wide));
    // jellyfish, far ones first
    for (int i = 0; i < 8; i++) {
        float f = float(i) / 7.0, id = float(i) * 3.7 + 1.0, size = mix(0.10, 0.52, f * f), par = mix(0.25, 1.15, f);
        float rise = t * 0.016 * (0.6 + hash(id)) + u_scroll * par * 0.55 + hash(id + 2.0) * 3.0;
        float y = mod(rise, 3.6) - 1.8, x = (hash(id + 5.0 + floor(rise / 3.6) * 7.0) * 2.0 - 1.0) * u_wide * 0.95 + 0.10 * sin(t * 0.13 + id);
        vec2 z = p - vec2(x, y); z *= rot(0.28 * sin(t * 0.17 + id)); z /= size;
        if (abs(z.x) > 1.1 || z.y > 0.8 || z.y < -2.6) continue;
        vec4 j = jelly(z, id, mix(0.10, 0.02, f));
        vec3 col = mix(mix(vec3(0.30, 0.85, 1.0), u_c3, 0.35), mix(vec3(1.0, 0.45, 0.80), u_c2, 0.35), step(0.5, hash(id + 8.0)));
        float glow = exp(-dot(z - vec2(0.0, 0.05), z - vec2(0.0, 0.05)) * 2.6) * smoothstep(0.8, 0.45, z.y) * smoothstep(1.1, 0.7, abs(z.x));
        float a = mix(0.22, 0.95, f) * (0.75 + 0.45 * deep);
        c = mix(c, c * 0.72, j.w * f * 0.6);
        c += a * (col * (j.x * 0.75 + j.y * 0.30 + glow * 0.10) + vec3(1.0, 0.95, 0.9) * j.z * 0.22);
    }
    // what drifts in the water
    for (int i = 0; i < 3; i++) {
        float f = float(i); vec2 g = p * (5.0 + 5.0 * f) + vec2(t * 0.05 * (1.0 + f), -t * 0.10 - u_scroll * (3.0 + 2.0 * f)); vec2 id = floor(g), h = hash2(id + f * 13.0);
        float s = smoothstep(0.10, 0.0, length(fract(g) - 0.5 - 0.35 * (h - 0.5)));
        c += mix(vec3(0.35, 0.7, 0.8), u_c3, 0.3) * s * step(0.55, h.x) * (0.12 + 0.45 * u_high * u_live) * (0.6 + 0.4 * sin(t + h.y * 30.0));
    }
    return pow(1.0 - exp(-c * 1.9), vec3(0.86));
}
`;
