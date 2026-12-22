// The music as a tunnel: its wall is made of blocks that stand in as high as the sound was; around
// you is now, further in is a moment ago. The low notes are at the bottom, the high ones on top.
export const still = 4;
export const glsl = `
const float SEG = 24.0, ROW = 0.42;
float roll_, eye_;
vec2 bend(float z) { return vec2(sin(z * 0.33 + 1.0) + 0.5 * sin(z * 0.71), cos(z * 0.27)) * 0.42; }
float level(float id, float row) {
    float k = abs(id + 0.5 - SEG * 0.5) / (SEG * 0.5);
    float ago = max(0.0, row * ROW - eye_) * 0.34;
    float quiet = 0.06 + 0.42 * pow(noise(vec2(id * 0.45, row * 0.35)), 2.0) + 0.05 * sin(id * 0.9 + row * 0.45 + u_time * 0.6);
    return mix(max(0.02, quiet), 0.02 + pow(band(k * 0.92, ago), 1.4) * 0.60, u_live);
}
vec4 map(vec3 p) {                     // distance, level, which block, how far up it
    p.xy -= bend(p.z); p.xy *= rot(roll_);
    float r = length(p.xy), a = atan(p.x, -p.y) / TAU + 0.5, s = a * SEG, id = floor(s), row = floor(p.z / ROW);
    float h = level(id, row), arc = TAU / SEG;
    vec3 q = vec3((fract(s) - 0.5) * arc * r, r - 1.0, (fract(p.z / ROW) - 0.5) * ROW);
    vec3 b = abs(q) - vec3(arc * 0.34 * (1.0 - h), h, ROW * 0.33);
    float d = length(max(b, 0.0)) + min(max(b.x, max(b.y, b.z)), 0.0) - 0.008;
    return vec4(min(d, 1.03 - r), h, id + row * 57.0, 1.0 - r);
}
vec3 scene(vec2 p) {
    float t = u_time;
    eye_ = t * 1.15; roll_ = 0.12 * t + u_spin;
    vec3 eye = vec3(bend(eye_) , eye_), at = vec3(bend(eye_ + 1.6), eye_ + 1.6);
    vec3 f = normalize(at - eye), x = normalize(cross(vec3(0, 1, 0), f)), y = cross(f, x);
    vec2 q = p + 0.12 * u_mouse;
    vec3 rd = normalize(x * q.x + y * q.y + f * 1.05);
    float k = 0.02; vec4 m; bool hit = false; vec3 c = vec3(0.0), halo = vec3(0.0);
    for (int i = 0; i < 84; i++) {
        m = map(eye + rd * k); if (m.x < 0.0035 * (1.0 + k)) { hit = true; break; }
        halo += lights(sat(m.y * 1.3)) * m.y * m.y * exp(-m.x * 14.0) * 0.020 * exp(-k * 0.3);
        k += min(m.x * 0.9, 0.10 + 0.03 * k); if (k > 11.0) break;
    }
    if (hit) {
        vec3 z = eye + rd * k; vec2 e = vec2(0.006, 0.0);
        vec3 n = normalize(vec3(map(z + e.xyy).x - map(z - e.xyy).x, map(z + e.yxy).x - map(z - e.yxy).x, map(z + e.yyx).x - map(z - e.yyx).x));
        float top = sat(m.w / max(0.02, m.y)), face = sat(dot(n, -rd));
        vec3 col = lights(sat(0.12 + m.y * 1.25));
        vec2 mid = normalize(z.xy - bend(z.z)); float in_ = sat(-dot(n.xy, mid));
        bool wall = m.w < 0.02;
        c = wall ? col * 0.02 : col * 0.05 * face + (col * 0.65 + 0.35) * step(0.7, in_) * (0.12 + 2.6 * m.y) + col * smoothstep(0.70, 1.0, top) * (0.10 + 1.1 * m.y);
        c *= smoothstep(0.1, 0.9, k) * exp(-k * 0.16);
        c *= 0.85 + 0.6 * u_beat * exp(-k * 0.6);
    }
    // the light at its end
    c += halo + mix(u_c3, vec3(1.0), 0.4) * 0.8 * smoothstep(5.5, 11.0, k) * (0.5 + 1.2 * u_beat);
    return c;
}
`;
