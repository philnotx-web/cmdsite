// Above the clouds on a clear morning. The page's scroll sinks you towards them; balloons drift by.
export const scale = 0.6;
export const glsl = `
const vec3 SUN = vec3(0.561, 0.374, -0.738);
float puff(vec3 p) {                   // how thick the cloud is at p
    p.x += u_time * 0.10; p.z -= u_time * 0.04;
    float base = noise(p * 0.42) * 1.25 + noise(p * 0.95 + 3.1) * 0.55; vec3 q = p * 1.7;
    base += noise(q) * 0.28 + noise(q * 2.3 + 1.7) * 0.13;
    return base - 1.06 - 0.62 * p.y - 0.10 * u_bass * u_live * noise(p * 0.5);
}
vec3 air(vec3 d) {
    float s = sat(dot(d, SUN));
    vec3 c = mix(vec3(0.930, 0.920, 0.905), vec3(0.480, 0.700, 0.915), smoothstep(-0.02, 0.50, d.y));
    c = mix(c, vec3(0.735, 0.855, 0.950), 0.55 * smoothstep(0.35, 0.0, d.y));
    return mix(c, vec3(1.0, 0.965, 0.880), 0.40 * pow(s, 9.0) + 0.45 * pow(s, 120.0) + smoothstep(0.9982, 0.9990, s));
}
// a balloon: a sphere drawn out below, in stripes, its basket under it
vec4 balloon(vec2 q, vec3 a, vec3 b, float e) {   // e: a pixel, in its size
    float y = q.y < 0.0 ? q.y * mix(1.0, 0.70, sat(-q.y)) : q.y, r = length(vec2(q.x * (q.y < 0.0 ? 1.0 + 0.32 * q.y * q.y : 1.0), y));
    vec4 o_ = vec4(0.0);
    if (r < 1.0 + e) {
        float z = sqrt(max(0.0, 1.0 - r * r)), lon = atan(q.x, z) * 7.0 / PI + 0.5;
        vec3 n = normalize(vec3(q.x, y, z)); float l = 0.62 + 0.45 * dot(n, normalize(vec3(0.62, 0.5, 0.35)));
        o_ = vec4(mix(a, b, smoothstep(-1.0, 1.0, (0.25 - abs(fract(lon * 0.5) - 0.75)) / (e * 1.2))) * l + 0.10 * pow(sat(dot(n, normalize(vec3(0.5, 0.5, 0.75)))), 12.0), smoothstep(1.0 + e, 1.0 - e, r));
    }
    vec2 k = q - vec2(0.0, -1.86); float bas = max(abs(k.x) - 0.17, abs(k.y) - 0.13);
    if (bas < e) o_ = vec4(vec3(0.46, 0.32, 0.22), smoothstep(e, -e, bas));
    float ro = abs(abs(q.x) - mix(0.17, 0.46, sat((q.y + 1.74) / 0.5)));
    if (q.y < -1.2 && q.y > -1.74 && ro < e) o_ = vec4(vec3(0.4, 0.33, 0.3), 0.7 * smoothstep(e, 0.0, ro) * min(1.0, 0.03 / e));
    return o_;
}
vec3 world(vec2 p) {
    float t = u_time, sink = 1.0 - exp(-u_scroll * 0.35);
    vec3 eye = vec3(0.0, mix(1.95, 1.25, sink), 0.0), rd = normalize(vec3(p.x, p.y * 0.95 - mix(0.10, 0.02, sink), -1.75));
    vec3 c = air(rd);
    float cir = fbm(vec2(rd.x * 1.6 + t * 0.004, rd.y * 7.0 + rd.x * 1.4)); c = mix(c, vec3(1.0), 0.45 * smoothstep(0.50, 0.85, cir) * smoothstep(0.10, 0.35, rd.y));
    for (int i = 0; i < 4; i++) {
        float f = float(i), size = 0.032 + 0.034 * hash(f + 3.0) + (i == 3 ? 0.05 : 0.0);
        float x = mod(hash(f + 1.0) * 4.0 + t * (0.006 + 0.004 * f), 2.0 * u_wide + 0.8) - u_wide - 0.4;
        float y = 0.28 + 0.52 * hash(f + 8.0) + 0.025 * sin(t * 0.25 + f * 2.0) + u_scroll * (0.10 + 0.16 * f) * (i == 3 ? 1.6 : 1.0);
        y = mod(y + 0.2, 2.2) - 0.2;
        vec3 a = i == 0 ? vec3(0.95, 0.42, 0.34) : i == 1 ? vec3(0.98, 0.76, 0.34) : i == 2 ? vec3(0.36, 0.55, 0.82) : mix(vec3(0.92, 0.40, 0.46), u_c2, 0.35);
        vec4 b = balloon((p - vec2(x, y)) / size, a, vec3(0.99, 0.96, 0.91), 2.2 / (size * u_res.y));
        c = mix(c, mix(b.rgb, air(rd), 0.22), b.a);
    }
    // the clouds, walked through from where they can begin
    float top = 1.15; float k = rd.y < 0.0 ? max(0.0, (top - eye.y) / rd.y) : (eye.y < top ? 0.0 : 99.0);
    k += hash(p * 311.0 + fract(t)) * 0.16;
    vec3 sum = vec3(0.0); float left = 1.0;
    if (k < 28.0) for (int i = 0; i < 38; i++) {
        vec3 q = eye + rd * k; if (q.y > top + 0.05 && rd.y > 0.0) break; if (k > 30.0 || left < 0.03) break;
        float d = puff(q);
        if (d > 0.0) {
            float lit = sat((d - puff(q + SUN * 0.42)) * 1.9 + 0.30), low = smoothstep(-1.2, 0.8, q.y);
            vec3 col = mix(mix(vec3(0.590, 0.690, 0.830), vec3(0.790, 0.825, 0.895), low), vec3(1.0, 0.982, 0.955), lit);
            col = mix(col, air(normalize(vec3(rd.x, 0.05, rd.z))), 1.0 - exp(-k * k * 0.0020));
            float a = sat(d * 3.2) * min(1.0, 0.65 + k * 0.05); sum += col * a * left; left *= 1.0 - a;
        }
        k += max(0.10, 0.052 * k) * (d < -0.35 ? 2.4 : 1.0);
    }
    return sum + c * left;
}
`;
