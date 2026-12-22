// A desert in the low sun. You walk on into it as the page goes down; the wind carries sand off
// the crests, more of it when the bass blows.
export const scale = 0.7;
export const glsl = `
float ridge(vec2 p) {                  // long crests, steep on the side away from the wind
    float w = p.x + 0.55 * sin(p.y * 0.23 + 1.0) + 0.9 * noise(p * 0.22);
    float f = fract(w * 0.23), up = smoothstep(0.0, 0.74, f), down = 1.0 - smoothstep(0.74, 1.0, f);
    return up * down * (0.55 + 0.75 * noise(vec2(floor(w * 0.23) * 3.7, p.y * 0.16)));
}
float land(vec2 p, int fine) {
    vec2 q = p; q *= rot(0.35);
    float h = 1.15 * ridge(q) + 0.55 * noise(p * 0.11) + 0.30 * ridge(q * 1.9 + 4.0);
    if (fine > 0) { float r = q.x * 9.0 + 2.4 * noise(p * 1.1) + 1.2 * noise(p * 3.1); h += 0.0055 * sin(r * 2.0) * (0.4 + noise(p * 0.8)); }
    return h;
}
vec3 sky(vec3 d, vec3 sun) {
    float y = max(0.0, d.y), s = sat(dot(d, sun));
    vec3 c = mix(vec3(1.0, 0.800, 0.600), vec3(0.985, 0.890, 0.770), smoothstep(0.0, 0.18, y));
    c = mix(c, vec3(0.830, 0.875, 0.880), smoothstep(0.12, 0.60, y));
    c = mix(c, vec3(1.0, 0.900, 0.700), 0.50 * pow(s, 7.0) + 0.35 * pow(s, 60.0));
    float disc = smoothstep(0.079, 0.075, length(d.xy / max(0.1, -d.z) - sun.xy / -sun.z)) * step(d.z, -0.1);   // round on the screen, wherever it stands
    c = mix(c, vec3(1.0, 0.995, 0.965), disc);
    float cl = fbm(vec2(d.x * 2.2 + u_time * 0.006, d.y * 13.0));
    return mix(c, vec3(1.0, 0.93, 0.87), smoothstep(0.52, 0.78, cl) * 0.55 * smoothstep(0.02, 0.10, y) * (1.0 - disc));
}
vec3 world(vec2 p) {
    float t = u_time, go = u_scroll * 2.6 + t * 0.05;
    vec3 sun = normalize(vec3(0.62, 0.20, -1.0));
    vec2 at = vec2(1.2 + 0.4 * u_scroll, -go);
    vec3 eye = vec3(at.x, land(at, 0) * 0.35 + 2.05, at.y);
    vec3 rd = normalize(vec3(p.x, p.y - 0.18, -2.1)); rd.xz *= rot(0.05 * sin(t * 0.05));
    vec3 c = sky(rd, sun);
    float k = 0.4, hit = -1.0, dh = 0.0;
    if (rd.y < 0.16) for (int i = 0; i < 74; i++) {
        vec3 q = eye + rd * k; dh = q.y - land(q.xz, 0);
        if (dh < 0.004 * k) { hit = k; break; }
        k += max(0.02, dh * 0.62); if (k > 46.0) break;
    }
    float blow = 0.0;
    if (hit > 0.0) {
        vec3 q = eye + rd * hit; float e = 0.012 + 0.006 * hit;
        int fine = hit < 9.0 ? 1 : 0;
        float h = land(q.xz, fine); vec3 n = normalize(vec3(h - land(q.xz + vec2(e, 0.0), fine), e, h - land(q.xz + vec2(0.0, e), fine)));
        float l = sat(dot(n, sun)), sh = 1.0, s = 0.08;
        for (int i = 0; i < 16; i++) { vec3 z = q + sun * s; float d = z.y - land(z.xz, 0); sh = min(sh, 9.0 * d / s); s += clamp(d, 0.08, 0.7); if (sh < 0.01 || s > 9.0) break; }
        sh = sat(sh);
        vec3 lit = vec3(1.0, 0.840, 0.640), shade = mix(vec3(0.800, 0.600, 0.530), vec3(0.735, 0.600, 0.610), sat(n.y));
        float grain = noise(q.xz * 60.0) * smoothstep(5.0, 1.0, hit);
        c = mix(shade, lit, sat(l * 1.75) * sh) + vec3(0.06, 0.045, 0.03) * sat(n.y) + (grain - 0.5) * 0.045;
        // light catching single grains
        vec2 g = floor(q.xz * 85.0); vec3 fn = normalize(n + (vec3(hash(g), hash(g + 3.0), hash(g + 7.0)) - 0.5) * 1.1);
        c += vec3(1.0, 0.95, 0.85) * pow(sat(dot(reflect(rd, fn), sun)), 60.0) * 0.8 * sh * smoothstep(9.0, 2.0, hit);
        c = mix(c, sky(normalize(vec3(rd.x, 0.02, rd.z)), sun), 1.0 - exp(-hit * hit * 0.0021));
    }
    // sand in the air, low over the ground
    float gust = fbm(vec2(p.x * 1.3 - t * (0.55 + 0.5 * u_bass * u_live), p.y * 6.0 + 0.4 * sin(p.x * 2.0 + t * 0.2)));
    blow = smoothstep(0.50, 0.85, gust) * exp(-pow((p.y + 0.12) * 2.6, 2.0)) * (0.35 + 0.6 * u_bass * u_live);
    c = mix(c, vec3(1.0, 0.86, 0.70), blow * 0.7);
    return c;
}
`;
