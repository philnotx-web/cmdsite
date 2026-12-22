// A window at night in the rain: drops sit on it, grow and run down, and in every one the city
// behind stands on its head.
export const scale = 0.85;
export const glsl = `
// the city, out of focus: discs of light on dark houses, and the wet street
vec3 city(vec2 p, float soft) {
    p.y += u_scroll * 0.10; float up = p.y * 0.5 + 0.5;
    vec3 c = mix(vec3(0.030, 0.024, 0.045), vec3(0.010, 0.013, 0.030), sat(up));
    c += mix(u_c2, vec3(1.0, 0.35, 0.25), 0.4) * 0.10 * exp(-pow((p.y + 0.35) * 2.6, 2.0));
    float hx = floor(p.x * 2.6 + 0.3); float roof = -0.05 + 0.75 * hash(hx + 3.0);
    c = mix(c, vec3(0.012, 0.012, 0.022), 0.75 * smoothstep(roof + 0.08, roof - 0.08, p.y));
    for (int l = 0; l < 3; l++) {
        float f = float(l), n = 2.1 + 1.5 * f; vec2 g = p * n + vec2(f * 3.3 + u_time * (l == 0 ? 0.05 : 0.0), 0.0), id = floor(g);
        for (int k = 0; k < 4; k++) {
            vec2 i2 = id + vec2(k & 1, k >> 1) * sign(fract(g) - 0.5);
            vec2 h = hash2(i2 + f * 19.0); float on = step(mix(0.62, 0.45, f * 0.5), h.x) * smoothstep(0.75, 0.25, abs(i2.y / n + 0.15));
            if (on <= 0.0) continue;
            vec2 at = i2 + 0.5 + (h - 0.5) * 0.6; float r = mix(0.20, 0.36, h.y) * (1.0 + 0.12 * u_bass * u_live), d = length((g - at));
            float disc = smoothstep(r + 0.03 + soft, r - 0.03 - soft, d), ring = 0.55 + 0.7 * smoothstep(r * 0.55, r, d);
            float pick = fract(h.x * 37.0);
            vec3 col = pick < 0.34 ? vec3(1.0, 0.62, 0.25) : pick < 0.52 ? vec3(1.0, 0.16, 0.18) : pick < 0.76 ? mix(vec3(0.25, 0.75, 1.0), u_c3, 0.5) : mix(vec3(0.95, 0.35, 0.9), u_c2, 0.5);
            float flick = 0.85 + 0.15 * sin(u_time * (0.4 + h.y) + h.x * 50.0);
            c += col * disc * ring * on * flick * mix(0.42, 0.24, f * 0.5);
        }
    }
    return c;
}
// drops are small lenses: xy where on the drop (-1..1), z how much of one is there, w wiped clear
vec4 over(vec4 a, vec4 b) { return vec4(b.z > a.z ? b.xyz : a.xyz, max(a.w, b.w)); }
vec4 lens(vec2 d, float r, float h) {
    float an = atan(d.y, d.x); r *= 1.0 + 0.10 * sin(an * 2.0 + h * 9.0) + 0.06 * sin(an * 3.0 + h * 23.0);
    float l = length(d) / r; return vec4(d / r, smoothstep(1.0, 0.84, l), 0.0);
}
vec4 run(vec2 uv, float t, float n) {
    float tall = 0.30; vec2 g = uv * vec2(n, n * tall); float col = floor(g.x), hc = hash(col + n);
    g.y += t * (0.5 + 0.5 * hc) * 0.10 + hc * 9.0;
    vec2 id = floor(g), f = fract(g); float h = hash(id + 3.1 + n); if (h < 0.42) return vec4(0.0);
    // it hangs, gives way, stops again
    float tt = fract(t * 0.09 * (0.6 + h) + h * 9.0), go = 0.45 * smoothstep(0.10, 0.34, tt) + 0.55 * smoothstep(0.58, 0.96, tt), y = 0.90 - 0.80 * go;
    float px = 0.5 + (hash(id + 9.0) - 0.5) * 0.55;
    float bend = 0.045 * sin(uv.y * 31.0 + h * 40.0) + 0.03 * sin(uv.y * 67.0 + h * 11.0);
    vec2 d = vec2(f.x - px - bend, (f.y - y) / tall);
    float r = mix(0.10, 0.17, fract(h * 13.0)) * smoothstep(0.0, 0.08, tt) * smoothstep(1.0, 0.94, tt);
    vec4 a = lens(d * vec2(1.0, d.y > 0.0 ? 0.72 : 1.0), max(0.001, r), h);
    float above = step(y, f.y) * smoothstep(0.93, 0.80, f.y);
    a.w = smoothstep(r * 1.0, r * 0.55, abs(f.x - px - bend)) * above;
    // beads left on its track
    float ny = n * 1.9, b = floor(uv.y * ny), hb = hash(vec2(b, id.x + n)); vec2 e = vec2(f.x - px - bend - (hb - 0.5) * 0.05, (fract(uv.y * ny) - 0.5) * n / ny);
    if (above > 0.0 && hb > 0.35) a = over(a, lens(e, r * mix(0.18, 0.48, hb) * smoothstep(y, y + 0.06, f.y), hb));
    return a;
}
vec4 sit(vec2 uv, float t, float n) {
    vec2 g = uv * n, id = floor(g), h = hash2(id + n); if (h.x < 0.40) return vec4(0.0);
    float life = fract(t * 0.03 * (0.5 + h.y) + h.x * 7.0);
    float r = mix(0.08, 0.30, h.y * h.y) * smoothstep(0.0, 0.10, life) * smoothstep(1.0, 0.97, life);
    return lens(fract(g) - 0.5 - (h.yx - 0.5) * 0.45, max(0.001, r), h.x);
}
vec3 world(vec2 p) {
    float t = u_time; vec2 uv = p * 0.5 + vec2(0.0, -u_scroll * 0.5);      // the pane goes by as you scroll
    vec4 w = over(over(sit(uv, t, 26.0), sit(uv + 3.7, t, 13.0)), over(run(uv + 0.37, t, 8.0), run(uv, t, 4.6)));
    // breath on the glass, everything soft behind it, except where water wiped it
    float mist = 0.75 + 0.25 * fbm(uv * 3.0);
    vec3 c = mix(city(p, 0.02), city(p, 0.14) * 0.72 + vec3(0.030, 0.032, 0.050), mist * (1.0 - w.w));
    // in a drop: the whole street, small and upside down
    vec2 q = -w.xy * (0.75 + 0.35 * dot(w.xy, w.xy));
    vec3 in_ = city(vec2(q.x * 1.5 + floor(p.x * 3.0) * 0.4, q.y * 0.9 - 0.10), 0.03) * 1.7;
    float l = length(w.xy);
    in_ *= mix(1.0, 0.25, smoothstep(0.55, 1.0, l) * smoothstep(-0.6, 0.6, w.y));
    in_ += vec3(0.75, 0.85, 1.0) * (0.75 * smoothstep(0.26, 0.10, length(w.xy - vec2(-0.32, 0.42))) + 0.22 * smoothstep(0.55, 0.95, l) * smoothstep(0.1, -0.9, w.y));
    c = mix(c, in_, w.z);
    c += vec3(0.14, 0.15, 0.24) * u_beat * u_live * u_bass * smoothstep(-0.2, 1.0, p.y) * 0.5;
    return pow(1.0 - exp(-c * 2.0), vec3(0.90));
}
`;
