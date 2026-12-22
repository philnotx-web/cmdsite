// DNA, seen from inside a slow dive along it: two strands of beads, the pairs between them lit in
// four colours, one after another read out by a ring of light. With music, the pairs move to it.
export const still = 3;
export const glsl = `
const float TURN = 2.6, R = 0.62;
vec2 map(vec3 p) {
    p.xz *= rot(p.y * TURN * 0.5);
    float y = p.y * 7.0, i = floor(y + 0.5), f = (y - i) / 7.0;
    float lv = u_live * band(sat(0.5 + 0.5 * sin(i * 0.37)), 0.05);
    // strands: tubes with beads on them
    float d = 1e3, m = 0.0;
    vec3 q = vec3(abs(p.x) - R, p.y, p.z);
    d = length(q.xz) - 0.055; d *= 0.8;
    float bead = length(vec3(q.x, f, q.z)) - (0.088 + 0.03 * lv);
    d = smin(d, bead, 0.04);
    // the pair: two halves with a gap that opens now and then
    float gap = 0.03 + 0.10 * smoothstep(0.7, 1.0, sin(i * 0.9 - u_time * 1.6));
    float bar = max(length(vec2(f, p.z)) - (0.030 + 0.022 * lv), max(abs(p.x) - R, gap - abs(p.x)));
    if (bar < d) { d = bar; m = 1.0; }
    float at_ = length(vec3(abs(p.x) - gap - 0.05, f, p.z)) - (0.052 + 0.03 * lv);
    if (at_ < d) { d = at_; m = 1.0; }
    return vec2(d * 0.75, m);
}
vec3 scene(vec2 p) {
    float t = u_time;
    // the camera drifts along it, now from the side, now nearly along its axis
    float yaw = t * 0.32 + u_spin, tilt = 0.55 * sin(t * 0.19) + 0.2 * u_mouse.y;
    p *= rot(0.55 + 0.25 * sin(t * 0.13));
    vec3 eye = vec3(sin(yaw) * cos(tilt), sin(tilt), cos(yaw) * cos(tilt)) * 3.9;
    vec3 rd = ray(p, eye, vec3(0.0), 2.6);
    float dive = t * 0.32; eye.y += dive;
    vec3 c = u_c1 * 0.10 * exp(-dot(p, p) * 0.8) + speck(p + vec2(0.0, t * 0.03), 11.0) * u_c3 * 0.7;
    float k = 1.8; vec2 m; bool hit = false; float near = 1.0;
    for (int i = 0; i < 90; i++) {
        m = map(eye + rd * k); if (m.x < 0.003) { hit = true; break; }
        near = min(near, m.x / k * 3.0); k += min(m.x, 0.3); if (k > 13.0) break;
    }
    // the ring that reads it
    float scan = dive + 1.7 * sin(t * 0.55);
    float hitY = (scan - eye.y) / rd.y; vec3 rp = eye + rd * hitY;
    float rr = length(rp.xz), glow = hitY > 0.0 ? smoothstep(0.06, 0.0, abs(rr - 1.0)) + 0.4 * smoothstep(0.03, 0.0, abs(rr - 1.13)) : 0.0;
    vec3 ring = vec3(0.9, 0.97, 1.0) * glow * (hit && k < hitY ? 0.0 : 1.0) * 0.9;
    if (!hit) return c + ring + mix(u_c1, u_c3, sat(0.5 + p.x * 0.5)) * 0.22 * exp(-near * 14.0);
    vec3 q = eye + rd * k; vec2 e = vec2(0.004, 0.0);
    vec3 n = normalize(vec3(map(q + e.xyy).x - map(q - e.xyy).x, map(q + e.yxy).x - map(q - e.yxy).x, map(q + e.yyx).x - map(q - e.yyx).x));
    vec3 L = normalize(vec3(-0.5, 0.8, 0.6)); L.xz *= rot(-yaw);
    float dif = sat(dot(n, L) * 0.65 + 0.35), spec = pow(sat(dot(reflect(rd, n), L)), 24.0), rim = pow(1.0 - sat(dot(n, -rd)), 2.5);
    vec3 b = q; b.xz *= rot(q.y * TURN * 0.5);
    float i = floor(q.y * 7.0 + 0.5), h = hash(i + 0.5);
    vec3 base;
    if (m.y < 0.5) base = b.x > 0.0 ? u_c1 : u_c3;
    else {
        // four bases, always in the same two pairs
        bool pair = h > 0.5, side = (b.x > 0.0) == (fract(h * 7.0) > 0.5);
        base = pair ? (side ? vec3(1.0, 0.75, 0.25) : u_c2) : (side ? vec3(0.35, 1.0, 0.6) : mix(u_c1, vec3(1.0), 0.35));
    }
    c = base * (0.10 + 0.95 * dif * dif) + spec * 1.3 + rim * mix(u_c3, vec3(1.0), 0.3) * 0.7;
    float read = exp(-pow((q.y - scan) * 5.0, 2.0));
    c += base * read * 1.6;
    c *= mix(1.25, 0.04, smoothstep(2.6, 8.5, k));
    return c + ring;
}
`;
