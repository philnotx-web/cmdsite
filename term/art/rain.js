// Make it rain: coins (bitcoin, solana, dollars, euros) and notes, tumbling down in layers; the
// ones up front are big, and a kick throws them up.
export const still = 3;
export const glsl = `
float coin(vec2 u, float kind) {       // the mark on a coin, u from -1 to 1
    vec2 uv = vec2((kind + 0.5 + clamp(u.x * 0.42, -0.48, 0.48)) / 4.0, (4.5 - clamp(u.y * 0.42, -0.48, 0.48)) / 5.0);
    return (texture(u_words, uv).r * 255.0 - 128.0) / 127.0;
}
vec3 scene(vec2 p) {
    float t = u_time; vec3 c = vec3(0.0);
    // light from above, with dust in it
    float shaft = fbm(vec2(p.x * 1.4 + p.y * 0.5, t * 0.12)) ;
    c += mix(u_c1, u_c3, sat(0.5 + p.x * 0.4)) * 0.20 * smoothstep(0.45, 0.9, shaft) * smoothstep(-1.2, 1.0, p.y);
    vec3 L = normalize(vec3(-0.45, 0.65, 0.62));
    for (int l = 0; l < 6; l++) {
        float f = float(l) / 5.0, size = mix(0.10, 0.44, f * f), cell = size * 3.5;
        float fall = t * mix(0.16, 0.95, f) + 7.0 * f - 0.05 * u_beat * (0.3 + f);
        vec2 g = p + vec2(0.35 * f * sin(t * 0.11) + 3.7 * f + u_spin * f, fall);
        float col = floor(g.x / cell);
        g.y += hash(vec2(col, float(l) * 3.1)) * cell * 5.0;
        vec2 id = floor(g / cell); float h = hash(id + float(l) * 17.3);
        if (h > mix(0.42, 0.40, f)) continue;
        vec2 o = (fract(g / cell) - 0.5) * cell; float h2 = hash(id * 1.7 + 5.0), h3 = hash(id * 2.3 + 9.0);
        o += (vec2(h2, h3) - 0.5) * (cell - 2.3 * size);
        float dim = mix(0.10, 1.0, f);
        float roll = h3 * TAU + t * (h2 - 0.5) * 1.6; o *= rot(roll);
        float turn = t * mix(1.6, 3.2, h2) * (h3 > 0.5 ? 1.0 : -1.0) + h * 30.0 + u_beat * 0.5, ct = cos(turn), st = sin(turn);
        if (h2 < 0.30) {               // a note, bent as it falls
            vec2 b = vec2(1.15, 0.55) * size; float bend = 0.35 * sin(o.x / size * 2.2 + t * 2.0 + h * 9.0);
            float yy = o.y / max(0.12, abs(ct + bend * 0.5)); if (abs(o.x) > b.x || abs(yy) > b.y) continue;
            vec2 u = vec2(o.x, yy) / size;
            float ink = smoothstep(0.06, 0.02, abs(length(u) - 0.36)) + smoothstep(0.05, 0.02, abs(box(u, vec2(1.0, 0.42)))) + smoothstep(-0.05, 0.12, coin(u / 0.26, 2.0)) * step(length(u), 0.30);
            float shade = 0.35 + 0.65 * sat(0.5 + 0.5 * (ct + bend));
            c = mix(c, (vec3(0.10, 0.50, 0.28) * (0.35 + 0.25 * fbm(u * 9.0)) + vec3(0.45, 1.0, 0.65) * 0.75 * ink) * shade * dim, 1.0);
            continue;
        }
        // a coin: its two faces are ellipses, a rim's width apart
        float w = max(0.02, abs(ct)), thick = 0.13 * size, up = sign(ct * st);
        vec2 face = vec2(o.x, (o.y - 0.5 * thick * abs(st) * up) / w), back = vec2(o.x, (o.y + 0.5 * thick * abs(st) * up) / w);
        float kind = h3 < 0.36 ? 0.0 : h3 < 0.64 ? 1.0 : h3 < 0.84 ? 2.0 : 3.0;
        vec3 metal = kind == 0.0 ? vec3(1.0, 0.60, 0.14) : kind == 1.0 ? mix(vec3(0.60, 0.27, 1.0), vec3(0.10, 0.95, 0.60), sat(0.5 + 0.8 * o.x / size)) : kind == 2.0 ? vec3(1.0, 0.82, 0.40) : vec3(0.82, 0.86, 0.95);
        float r1 = length(face) / size, r2 = length(back) / size;
        vec3 n = vec3(0.0, st, abs(ct)); n.xy *= rot(-roll);
        if (r1 < 1.0) {
            float m = coin(vec2(face.x, face.y * sign(ct)) / size, kind);
            float raised = smoothstep(-0.03, 0.06, m), rim = smoothstep(0.80, 0.86, r1);
            vec2 grad = vec2(dFdx(m), dFdy(m));
            float gl = sat(dot(normalize(n), L)), sweep = pow(sat(1.0 - abs(dot(normalize(vec3(face, 0.35 * size)), normalize(vec3(st, ct, 0.4))) - 0.45)), 7.0);
            vec3 k = metal * (0.10 + 0.32 * gl * gl) * mix(0.5, 1.0, rim) + (metal * 0.55 + 0.45) * (raised * (0.55 + 0.8 * gl) + sweep * 0.7 + rim * (0.25 + 0.4 * gl));
            c = k * dim;
        } else if (r2 < 1.0 || (abs(o.x) < size && abs(o.y) < 0.5 * thick * abs(st))) {
            c = metal * (0.25 + 0.35 * step(0.5, fract(asin(clamp(o.x / size, -1.0, 1.0)) * 12.0))) * dim;
        }
    }
    return c;
}
`;
