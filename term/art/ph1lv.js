// The @ph1lv banner: blackletter in liquid metal. Mercury runs together from all sides into the
// letters, ripples with the bass, drips from their feet, and now and then it all lets go and
// pours down, and gathers again.
export const still = 5;
export const glsl = `
const float LOOP = 15.0;
float s_, row_, form_, melt_, T;

float drip(vec2 q, float n) {          // drops hanging from the letters' feet, letting go
    float x = q.x * 5.0, i = floor(x), h = hash(i + 11.0 * n), f = fract(x) - 0.5;
    if (h < 0.4 || word(vec2((i + 0.5) / 5.0, -0.29), n) < 0.0) return 1e3;
    float t = fract(u_time * (0.10 + 0.12 * h) + h * 7.0);
    float y0 = -0.30, len = 0.10 + 0.5 * t * t * h, y = y0 - len;
    vec2 a = vec2((f + 0.3 * (h - 0.7)) / 5.0, q.y);
    float neck = (1.0 - smoothstep(0.55, 0.7, t)) * 0.017;
    float str = max(abs(a.x) - neck * (0.5 + 0.8 * sat((q.y - y) / len)), max(y - q.y, q.y - y0 - 0.1));
    float ball = length(a - vec2(0.0, y - 0.9 * max(0.0, t - 0.6) * max(0.0, t - 0.6) * 6.0)) - 0.026 * (0.6 + 0.7 * t);
    return min(neck > 0.001 ? str : 1e3, ball);
}
float shape(vec2 p) {                  // negative inside
    float w = 0.018 * sin(p.y * 13.0 + u_time * 2.1) + 0.012 * sin(p.x * 17.0 - u_time * 1.7);
    vec2 q = p + w * (0.35 + u_bass * 1.1 + (1.0 - form_) * 4.0);
    float sag = melt_ * (0.4 + 0.9 * noise(vec2(p.x * 5.0, 3.0)));     // letting go: columns run down
    q.y += sag * 1.6 * (0.6 + p.y * 0.35) ;
    float d;
    if (row_ > 0.5) {                  // in one line: @ then the name
        vec2 a = q / s_;
        d = -max(word((a - vec2(-1.0, 0.0)) / 0.92, 2.0) * 0.92, word(a - vec2(0.50, 0.0), 3.0)) * s_;
        d = smin(d, min(drip(a - vec2(0.5, 0.0), 3.0), drip((a - vec2(-1.0, 0.0)) / 0.92, 2.0)) * s_, 0.05);
    } else {
        vec2 a = q / s_;
        d = -max(word((a - vec2(0.0, 0.58)) / 0.95, 2.0) * 0.95, word(a - vec2(0.0, -0.42), 3.0)) * s_;
        d = smin(d, drip(a - vec2(0.0, -0.42), 3.0) * s_, 0.05);
    }
    d += (1.0 - form_) * 0.16 + melt_ * 0.05;
    // the mercury it comes from
    float wide = max(1.0, u_wide);
    for (int i = 0; i < 9; i++) {
        float f = float(i), a = f * 2.4 + u_time * 0.35, r = (0.55 + 0.45 * hash(f)) ;
        vec2 far = vec2(cos(a) * wide * 1.25, sin(a) * 1.15) * r;
        vec2 home = vec2((hash(f + 4.0) - 0.5) * 1.6 * wide * 0.8, (hash(f + 9.0) - 0.5) * 0.5);
        vec2 c = mix(far, home, form_ * (1.0 - melt_));
        float size = mix(0.15 + 0.10 * hash(f + 2.0), 0.0, smoothstep(0.55, 1.0, form_) * (1.0 - melt_));
        if (i < 4) { c = mix(c, vec2(cos(a * 1.3 + f) * wide * 0.92, sin(a * 1.1 + f * 2.0) * 0.82), form_); size = max(size, 0.045 + 0.02 * u_beat); }
        d = smin(d, length(p - c) - size, 0.13);
    }
    // the pool at the bottom
    float pool = p.y + 1.02 - 0.05 * sin(p.x * 4.0 + u_time) - 0.03 * sin(p.x * 9.0 - u_time * 1.6) - 0.22 * melt_;
    return smin(d, pool, 0.12);
}
float high(vec2 p) {                   // how thick the metal is there
    float k = sat(-shape(p) / 0.085);
    return 0.085 * sqrt(k * (2.0 - k));
}
vec3 scene(vec2 p) {
    T = mod(u_time, LOOP);
    form_ = smoothstep(0.2, 2.6, T); melt_ = smoothstep(12.6, 14.6, T);
    form_ *= 1.0 - smoothstep(14.2, 15.0, T);
    row_ = u_wide > 1.35 ? 1.0 : 0.0;
    s_ = row_ > 0.5 ? min(0.60 * u_wide, 1.35) : 0.95 * min(1.0, u_wide);
    float turn = 0.5 * sin(u_time * 0.4) + u_spin;
    vec2 q = p; q.x /= mix(1.0, cos(turn), 0.25);
    float d = shape(q);
    vec3 c = vec3(0.0);
    // behind it: heat, rising
    float heat = fbm(vec2(p.x * 1.6, p.y * 1.1 - u_time * 0.35) + 0.6 * fbm(p * 2.0 + u_time * 0.1));
    c += mix(u_c1, u_c2, heat) * 0.26 * smoothstep(0.42, 0.95, heat + 0.12 * u_bass) * (0.6 + 0.6 * smoothstep(0.8, -1.0, p.y));
    c += mix(u_c1, u_c3, 0.5 + 0.5 * sin(p.x * 2.0)) * 0.34 * exp(-max(d, 0.0) * 12.0) * (0.7 + 0.8 * u_beat);
    if (d < 0.0) {
        vec2 e = vec2(0.007, 0.0);
        float h = high(q);
        vec3 n = normalize(vec3(high(q - e.xy) - high(q + e.xy), high(q - e.yx) - high(q + e.yx), 0.0135));
        vec3 rd = normalize(vec3(p * 0.45, -1.6));
        vec3 rr = reflect(rd, n);
        rr.xz *= rot(turn + 0.6 * sin(u_time * 0.23));
        rr += 0.12 * vec3(noise(q * 6.0 + u_time * 0.4) - 0.5, noise(q * 6.0 - u_time * 0.3 + 9.0) - 0.5, 0.0);
        rr.y += 0.22 + 0.15 * sin(u_time * 0.5 + p.x * 1.5);
        vec3 tint = lights(sat(0.5 + 0.35 * p.x + 0.35 * n.y));
        vec3 m = badge(normalize(rr), tint);
        float rim = 1.0 - n.z;
        m += rim * rim * mix(u_c1, u_c3, sat(0.5 + n.x)) * 0.5;
        m = mix(m, m * 1.7 * lights(fract(n.y * 0.5 + n.x * 0.3 + p.x * 0.2 + u_time * 0.05)), 0.45);   // a film of oil on it
        c = m * 1.1 * smoothstep(0.0, 0.02, -d) + c * 0.2;
    }
    return c;
}
`;
