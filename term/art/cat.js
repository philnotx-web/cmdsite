// A black cat in the dark. It watches the pointer, blinks, twitches an ear, and its pupils go wide
// on the beat.
export const still = 2;
export const glsl = `
float blink_, ear_; vec2 look_;
vec3 head(vec3 p) {                    // turned to what it looks at
    p.yz *= rot(-look_.y * 0.20); p.xz *= rot(-look_.x * 0.42 + u_spin); p.xy *= rot(0.05 * sin(u_time * 0.6));
    return p;
}
vec2 map(vec3 p0) {
    // the body: shoulders in the dark
    float body = ball(p0 - vec3(0.0, -1.42, -0.55), vec3(0.95, 0.92, 0.85));
    vec3 p = head(p0 - vec3(0.0, 0.0, 0.0));
    vec3 q = vec3(abs(p.x), p.y, p.z);
    float d = ball(p - vec3(0.0, 0.0, -0.06), vec3(0.72, 0.58, 0.58));
    d = smin(d, ball(q - vec3(0.36, -0.16, 0.14), vec3(0.30, 0.26, 0.32)), 0.16);        // cheeks
    d = smin(d, ball(q - vec3(0.105, -0.235, 0.52), vec3(0.135, 0.105, 0.12)), 0.05);    // muzzle
    d = smin(d, ball(p - vec3(0.0, -0.36, 0.40), vec3(0.13, 0.09, 0.12)), 0.06);         // chin
    d = smin(d, ball(p - vec3(0.0, 0.02, 0.46), vec3(0.09, 0.26, 0.13)), 0.10);          // bridge
    // ears: hollow cones, one of them twitching
    vec3 er = q - vec3(0.44, 0.36, -0.04);
    er.xy *= rot(-0.24 - (p.x > 0.0 ? ear_ : 0.0) * 0.35);
    float ear = max(cone(er * vec3(1.0, 1.0, 1.5), vec3(0.0), vec3(0.03, 0.58, 0.0), 0.26, 0.015), -cone((er - vec3(0.0, 0.03, 0.11)) * vec3(1.0, 1.0, 1.3), vec3(0.0), vec3(0.03, 0.46, 0.0), 0.175, 0.01));
    d = smin(d, ear, 0.07);
    // eye sockets
    vec3 ep = q - vec3(0.265, 0.045, 0.455);
    d = max(d, -(length(ep * vec3(1.0, 1.2, 1.0)) - 0.178));
    d = smin(d, body, 0.18);
    vec2 r = vec2(d, 0.0);
    float eye = length(q - vec3(0.262, 0.045, 0.36)) - 0.205;
    if (eye < r.x) r = vec2(eye, 1.0);
    float nose = ball(p - vec3(0.0, -0.165, 0.625), vec3(0.055, 0.036, 0.035));
    if (nose < r.x) r = vec2(nose, 2.0);
    return r;
}
vec3 scene(vec2 p) {
    float t = u_time;
    look_ = clamp(u_mouse, -1.6, 1.6);
    float bt = mod(t, 4.7); blink_ = smoothstep(0.0, 0.07, bt - 4.3) * (1.0 - smoothstep(0.12, 0.24, bt - 4.3));
    float et = mod(t, 3.1); ear_ = step(2.5, et) * sin((et - 2.5) * 40.0) * exp(-(et - 2.5) * 6.0);
    vec3 eye = vec3(0.0, 0.12, 5.0), rd = ray(p - vec2(0.0, 0.06), eye, vec3(0.0, 0.0, 0.0), 5.6);
    vec3 c = vec3(0.0);
    // the moon behind, and dust in its light
    float moon = length(p - vec2(0.0, 0.22));
    c += mix(u_c1, u_c2, sat(p.y + 0.5)) * (0.55 * smoothstep(1.02, 0.98, moon) * (0.55 + 0.45 * fbm(p * 3.0 + 5.0)) + 0.35 * exp(-max(0.0, moon - 1.0) * 5.0));
    c += u_c3 * speck(p + vec2(t * 0.01, 0.0), 12.0);

    float k = 3.4; vec2 m; bool hit = false; float near = 1.0;
    for (int i = 0; i < 70; i++) {
        m = map(eye + rd * k); if (m.x < 0.003) { hit = true; break; }
        near = min(near, m.x); k += m.x * 0.8; if (k > 7.0) break;
    }
    // whiskers, thin and light
    vec3 wh = vec3(0.0);
    vec2 h2 = p - vec2(look_.x * 0.18, look_.y * 0.09 + 0.05);
    for (int i = 0; i < 3; i++) for (int s = -1; s < 2; s += 2) {
        float f = float(i), x = h2.x * float(s) - 0.24, y = h2.y + 0.255 + 0.045 * f - x * (0.17 - f * 0.17) + x * x * (0.10 + 0.02 * sin(t * 2.0 + f));
        wh += vec3(0.55, 0.6, 0.75) * smoothstep(0.011, 0.0, abs(y)) * smoothstep(0.0, 0.05, x) * smoothstep(0.74, 0.45, x);
    }
    if (!hit) return c + u_c3 * 0.5 * exp(-near * 40.0) + wh * 0.8;
    vec3 q = eye + rd * k; vec2 e = vec2(0.005, 0.0);
    vec3 n = normalize(vec3(map(q + e.xyy).x - map(q - e.xyy).x, map(q + e.yxy).x - map(q - e.yxy).x, map(q + e.yyx).x - map(q - e.yyx).x));
    vec3 hp = head(q);
    float rim = pow(1.0 - sat(dot(n, -rd)), 2.2);
    if (m.y < 0.5) {
        // fur: short strokes that catch the light from the sides and behind
        float fur = noise(vec3(hp.x * 34.0, hp.y * 11.0, hp.z * 14.0));
        n = normalize(n + (fur - 0.5) * 0.7);
        float l1 = sat(dot(n, normalize(vec3(-0.8, 0.5, 0.35)))), l2 = sat(dot(n, normalize(vec3(0.85, 0.35, 0.1))));
        c = u_c1 * l1 * l1 * 0.13 * (0.4 + fur) + u_c3 * l2 * l2 * 0.15 * (0.4 + fur) + rim * rim * mix(u_c1, u_c3, sat(0.5 + n.x)) * (0.9 + 1.6 * fur);
        c += vec3(0.010, 0.011, 0.018) * (0.4 + fur);
        // pink inside the ears
        vec3 qe = vec3(abs(hp.x), hp.yz) - vec3(0.47, 0.60, 0.05);
        c += vec3(0.75, 0.25, 0.35) * 0.35 * exp(-dot(qe, qe) * 45.0) * sat(n.z + 0.3);
        // the light of its own eyes
        vec3 qq = vec3(abs(hp.x), hp.yz) - vec3(0.262, 0.045, 0.52);
        c += mix(u_c3, vec3(0.7, 1.0, 0.3), 0.5) * 0.34 * exp(-dot(qq, qq) * 30.0) * (1.0 - blink_);
        // the mouth
        float my = hp.y + 0.255 + 0.05 * cos(min(abs(hp.x), 0.16) * 20.0) * 0.6;
        c *= 1.0 - 0.8 * smoothstep(0.014, 0.004, abs(my)) * smoothstep(0.17, 0.13, abs(hp.x)) * step(0.3, hp.z);
        c *= 1.0 - 0.8 * smoothstep(0.012, 0.003, abs(hp.x)) * step(-0.29, hp.y) * step(hp.y, -0.19) * step(0.4, hp.z);
    } else if (m.y < 1.5) {
        vec2 u = vec2(abs(hp.x) - 0.262, hp.y - 0.045) / 0.175; float sgn = sign(hp.x);
        vec2 iris = u - vec2(look_.x * sgn * 0.10, look_.y * 0.16);
        float wideOpen = 0.13 + 0.45 * mix(0.25 + 0.2 * sin(t * 0.5), u_beat * 0.8 + u_bass * 0.4, u_live);
        float pupil = length(iris / vec2(wideOpen, 0.80));
        // almond lids
        float lid = 1.0 - abs(u.y - 0.22 * u.x * sgn * sgn) * 1.25 - 0.42 * u.x * u.x;
        float open_ = smoothstep(0.0, 0.08, lid - blink_ * 1.1);
        float a = atan(iris.y, iris.x);
        vec3 ic = mix(vec3(1.0, 0.85, 0.15), u_c3 * vec3(0.6, 1.2, 0.9), sat(length(iris) * 1.1)) * (0.75 + 0.5 * noise(vec2(a * 7.0, length(iris) * 3.0)));
        c = ic * 1.9 * smoothstep(0.82, 1.08, pupil) * smoothstep(1.12, 0.9, length(iris));
        c += vec3(2.0) * smoothstep(0.16, 0.06, length(u - vec2(-0.28 * sgn, 0.34)));
        c *= open_;
        c += (1.0 - open_) * (0.03 + 0.03 * noise(hp.xy * 40.0) + 0.9 * smoothstep(0.13, 0.0, abs(u.y + 0.25 - 0.22 * u.x * u.x)) * smoothstep(1.05, 0.8, abs(u.x))) * mix(u_c1, u_c3, sat(0.5 + hp.x));
    } else c = vec3(0.85, 0.35, 0.42) * (0.35 + 0.8 * sat(n.y)) + rim * 0.3;
    return c + wh * 0.9;
}
`;
