// The stole.cc banner: a heist. In the dark a torch finds the letters, chrome, on a wall behind
// lasers. The lights go on, and then the letters are lifted out one by one on wires, each leaving
// its glowing outline, until there's only the outline of a name. Then they're let down again.
export const still = 6.2;
export const glsl = `
const float LOOP = 17.0;
const float DEEP = 0.12;
float s_, line_;                       // the letters' scale, and whether it's all on one line
float T;

// where a letter is on its wire: 0 in place, up when it's been taken
float lift(float id) {
    float t = T;
    float up = smoothstep(0.0, 1.0, (t - 8.4 - id * 0.42) / 1.25), down = smoothstep(0.0, 1.0, (t - 14.2 - fract(id * 0.618) * 0.9) / 0.85);
    float jerk = 0.05 * smoothstep(0.0, 0.12, t - 8.2 - id * 0.42) * (1.0 - up);
    float land = t - 15.05 - fract(id * 0.618) * 0.9;
    float bounce = land > 0.0 && land < 0.8 ? abs(sin(land * 9.0)) * exp(-land * 7.0) * 0.12 : 0.0;
    return up * up * (1.0 - down) * 3.2 + jerk + bounce;
}
// the letters' shape: x the distance (positive inside), y which letter
vec2 letters(vec2 q) {
    if (line_ > 0.5) {
        q.x += 0.76;                              // all in one line
        if (q.x > 1.45) { vec2 a = (q - vec2(2.2, -0.08)) / 0.8; return vec2(word(a, 1.0) * 0.8, a.x < -0.566 ? 5.0 : a.x < 0.191 ? 6.0 : 7.0); }
    } else {
        if (q.y < -0.06) { vec2 a = (q - vec2(0.62, -0.56)) / 0.8; return vec2(word(a, 1.0) * 0.8, a.x < -0.566 ? 5.0 : a.x < 0.191 ? 6.0 : 7.0); }
        q.y -= 0.42;
    }
    return vec2(word(q, 0.0), q.x < -0.74 ? 0.0 : q.x < -0.249 ? 1.0 : q.x < 0.437 ? 2.0 : q.x < 0.738 ? 3.0 : 4.0);
}
float map(vec3 p, out float id) {
    vec2 a = letters(p.xy / s_);
    id = a.y;
    float up = lift(id);
    if (up > 0.001) { vec2 b = letters(p.xy / s_ - vec2(0.0, up)); a.x = b.y == id ? b.x : -0.3; }
    float d = -a.x * s_, z = abs(p.z) - DEEP - clamp(-d, 0.0, 0.075) * 0.95;  // cut like a gem: the strokes rise to a ridge
    vec2 w = vec2(d, z) + 0.012;
    return (min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.012) * 0.8;
}
vec3 scene(vec2 p) {
    T = mod(u_time, LOOP);
    line_ = u_wide > 2.35 ? 1.0 : 0.0;
    s_ = line_ > 0.5 ? min(0.40 * u_wide, 0.95) : min(0.60 * u_wide, 0.86);
    float t = u_time;
    float on = smoothstep(4.0, 4.15, T) * (0.55 + 0.45 * step(0.35, fract(sin(floor(T * 22.0)) * 91.7) + smoothstep(4.2, 4.7, T)));
    float dark = 1.0 - on + smoothstep(16.2, 16.9, T) * on;
    on = 1.0 - dark;
    vec2 torch = vec2(sin(t * 0.9) * 1.15 * max(1.0, u_wide * 0.8), 0.25 * sin(t * 1.7) + 0.05);
    torch = mix(torch, u_mouse, 0.35);

    float yaw = 0.30 * sin(t * 0.31) + u_spin + 0.12 * u_mouse.x;
    vec3 eye = vec3(sin(yaw) * 4.2, 0.35 + 0.2 * sin(t * 0.23), cos(yaw) * 4.2);
    vec3 rd = ray(p, eye, vec3(0.0), 4.0);
    vec3 c = vec3(0.0);

    // the wall behind, with the outlines of what's missing
    float wall = (-0.5 - eye.z) / rd.z;
    vec3 wp = eye + rd * wall;
    float beam = exp(-dot(wp.xy - torch, wp.xy - torch) * 2.4);
    if (wall > 0.0) {
        vec2 tile = abs(fract(wp.xy * 2.2) - 0.5);
        float seam = smoothstep(0.46, 0.5, max(tile.x, tile.y));
        vec3 paint = mix(vec3(0.05, 0.055, 0.075), vec3(0.015), seam) + 0.02 * noise(wp.xy * 14.0);
        c += paint * (beam * dark * 9.0 + on * (0.12 + 0.55 * exp(-dot(wp.xy, wp.xy) * 0.5)));
        vec2 a = letters(wp.xy / s_);
        float gone = smoothstep(0.1, 0.5, lift(a.y));
        float flick = 0.75 + 0.25 * sin(t * 31.0 + a.y * 9.0) * step(0.86, noise(vec2(t * 3.0, a.y)));
        c += mix(u_c3, vec3(1.0), 0.25) * gone * flick * (1.9 * smoothstep(0.035, 0.0, abs(a.x)) + 0.3 * exp(-abs(a.x) * 16.0));
        // the letters' shadows on it
        float id_; c *= 1.0 - 0.6 * smoothstep(0.12, 0.0, map(vec3(wp.xy + vec2(0.1, 0.12), 0.0), id_));
    }
    // the letters
    float d = 0.0, k = max(0.0, 3.2), id = 0.0; bool hit = false;
    for (int i = 0; i < 70; i++) {
        d = map(eye + rd * k, id);
        if (d < 0.003) { hit = true; break; }
        k += clamp(d, 0.004, 0.11);
        if (k > 6.4) break;
    }
    if (hit) {
        vec3 q = eye + rd * k; float n_;
        vec2 e = vec2(0.006, 0.0);
        vec3 n = normalize(vec3(map(q + e.xyy, n_) - map(q - e.xyy, n_), map(q + e.yxy, n_) - map(q - e.yxy, n_), map(q + e.yyx, n_) - map(q - e.yyx, n_)));
        vec3 rr = reflect(rd, n);
        rr.xy += 0.05 * sin(q.yx * 9.0 + t);   // the metal isn't quite flat
        float front = smoothstep(0.35, 0.6, abs(n.z));
        vec3 tint = mix(u_c1, u_c3, sat(q.x * 0.35 + 0.5));
        vec3 m = front * (0.42 + 0.55 * abs(n.x)) * mix(tint, vec3(1.0), 0.45);
        m += 0.85 * badge(normalize(rr + vec3(0.0, 0.18 * sin(t * 0.7), 0.0)), tint) * mix(0.0, 1.0, front);
        m += (1.0 - front) * tint * (0.03 + 0.22 * sat(n.y));
        // a glint that runs across them
        float run = q.x + q.y * 0.5 - mix(-3.5, 3.5, fract(t * 0.16)) * max(1.0, u_wide * 0.6);
        m += 1.6 * exp(-run * run * 40.0);
        float lit = exp(-dot(q.xy - torch, q.xy - torch) * 2.4);
        c = m * (on * 1.05 + dark * lit * 1.8) + dark * lit * vec3(1.0, 0.93, 0.8) * 0.6 * max(0.0, n.z);
    }
    // the wires they hang on
    float seen = hit ? k : wall;
    vec3 mid = eye + rd * (-eye.z / rd.z);
    if (-eye.z / rd.z < seen + 0.2) {
        for (int i = 0; i < 8; i++) {
            float f = float(i), up = lift(f);
            if (up < 0.01) continue;
            float x = line_ > 0.5 ? (f < 4.5 ? (f == 0.0 ? -1.08 : f == 1.0 ? -0.5 : f == 2.0 ? 0.1 : f == 3.0 ? 0.59 : 1.07) - 0.76 : -0.76 + 2.2 + 0.8 * (f == 5.0 ? -0.75 : f == 6.0 ? -0.18 : 0.57))
                : (f < 4.5 ? (f == 0.0 ? -1.08 : f == 1.0 ? -0.5 : f == 2.0 ? 0.1 : f == 3.0 ? 0.59 : 1.07) : 0.62 + 0.8 * (f == 5.0 ? -0.75 : f == 6.0 ? -0.18 : 0.57));
            float y0 = (line_ > 0.5 || f > 4.5 ? (line_ > 0.5 ? 0.3 : -0.3) : 0.75) + up;
            c += vec3(0.7, 0.8, 1.0) * 0.8 * smoothstep(0.012, 0.0, abs(mid.x - x * s_)) * step(y0 * s_, mid.y);
        }
    }
    // the lasers, sweeping in front, off once the lights are on and the coast is clear
    float guard = (1.0 - smoothstep(7.4, 7.9, T)) + smoothstep(16.0, 16.4, T);
    vec3 red = vec3(1.0, 0.08, 0.12);
    for (int i = 0; i < 5; i++) {
        float f = float(i), a = 0.5 * sin(t * (0.23 + f * 0.05) + f * 2.4) + (f - 2.0) * 0.3;
        float y = p.y - (f - 2.0) * 0.36 - 0.14 * sin(t * 0.37 + f * 1.7), dd = abs(y * cos(a) - p.x * sin(a) * 0.55);
        c += red * guard * (1.2 * smoothstep(0.012, 0.0, dd) + 0.10 * exp(-dd * 26.0)) * (0.55 + 0.45 * noise(vec2(p.x * 3.0 - t * 2.0, f * 7.0)));
    }
    return c;
}
`;
