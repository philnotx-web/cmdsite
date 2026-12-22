// The snake that eats itself, tied into a knot: it runs along the knot for ever, scales and all,
// and shimmers like oil.
export const still = 2;
export const glsl = `
const float R1 = 0.78, R2 = 0.30;
// how far to the two strands of a (2,3) knot near p; y: where along it (0..1), z, w: across it
vec4 knot(vec3 p) {
    float a = atan(p.z, p.x);
    vec2 q = vec2(length(p.xz) - R1, p.y);
    float best = 1e3; vec4 o_;
    for (int i = 0; i < 2; i++) {
        float b = (a + TAU * float(i)) * 1.5;
        vec2 c = R2 * vec2(cos(b), sin(b)), d = q - c;
        float l = dot(d, d);
        if (l < best) { best = l; o_ = vec4(0.0, fract((a + TAU * float(i)) / (2.0 * TAU)), d * rot(-b)); }
    }
    o_.x = sqrt(best);
    return o_;
}
float along(float s) { return fract(s - u_time * 0.035); }          // 0 at the head, 1 at the tail's tip
float girth(float s) { return 0.150 * smoothstep(1.0, 0.72, s) * mix(0.82, 1.0, smoothstep(0.03, 0.14, s)) + 0.006; }
vec3 at(float s) {
    float a = s * 2.0 * TAU, b = a * 1.5; vec2 c = R2 * vec2(cos(b), sin(b));
    return vec3(cos(a) * (R1 + c.x), c.y, sin(a) * (R1 + c.x));
}
vec3 hC, hF, hU, hS;
vec2 map(vec3 p) {
    vec4 k = knot(p); float s = along(k.y), w = girth(s);
    float a = atan(k.w, k.z);
    vec2 g = vec2(k.y * 150.0, a / TAU * 12.0); g.y += 0.5 * mod(floor(g.x), 2.0);
    vec2 f = fract(g) - 0.5;
    float d = (k.x - w - 0.016 * (0.5 - length(f)) * smoothstep(0.0, 0.05, w)) * 0.55;
    vec2 m = vec2(d, 0.0);
    // the head, jaws round the tail
    vec3 h = p - hC; h = vec3(dot(h, hF), dot(h, hU), dot(h, hS));
    vec3 q = vec3(h.xy, abs(h.z));
    float up = cone(q * vec3(1.0, 1.25, 1.0), vec3(-0.10, 0.03, 0.0), vec3(0.26, 0.11, 0.0), 0.215, 0.125);
    up = smin(up, ball(q - vec3(0.02, 0.18, 0.125), vec3(0.12, 0.06, 0.06)), 0.04);
    float lo = cone(q * vec3(1.0, 1.35, 1.0), vec3(-0.10, -0.09, 0.0), vec3(0.20, -0.22, 0.0), 0.175, 0.09);
    float hd = min(up, lo);
    hd = min(hd, cone(q, vec3(0.20, 0.03, 0.075), vec3(0.185, -0.08, 0.072), 0.016, 0.002));
    if (hd < 0.02 + m.x) { m.y = hd < m.x ? 1.0 : 0.0; m.x = smin(m.x, hd, 0.03); }
    return m;
}
vec3 scene(vec2 p) {
    float t = u_time;
    float hs = fract(t * 0.035); hC = at(hs); hF = normalize(hC - at(hs + 0.004)); hS = normalize(cross(hF, normalize(vec3(hC.x * 0.2, 1.0, hC.z * 0.2)))); hU = cross(hS, hF);
    float yaw = t * 0.12 + u_spin, tilt = 0.95 + 0.25 * sin(t * 0.17) + 0.15 * u_mouse.y;
    vec3 eye = vec3(sin(yaw) * cos(tilt), sin(tilt), cos(yaw) * cos(tilt)) * 5.0;
    vec3 rd = ray(p, eye, vec3(0.0), 3.75);
    vec3 c = vec3(0.0);
    float r = length(p);
    // signs round it, turning the other way
    float a = atan(p.y, p.x) + t * 0.05;
    float ring = smoothstep(0.02, 0.0, abs(r - 1.42)) + smoothstep(0.012, 0.0, abs(r - 1.27)) ;
    float tick = step(0.5, fract(a / TAU * 36.0)) * step(abs(r - 1.345), 0.045) * step(0.35, hash(floor(a / TAU * 36.0) + floor(r * 40.0) * 3.0));
    c += (ring * 0.45 + tick * 0.5) * lights(fract(a / TAU + t * 0.02));
    c += u_c1 * 0.12 * exp(-r * r);
    float k = 3.2; vec2 m; bool hit = false; float near = 1.0;
    for (int i = 0; i < 90; i++) {
        m = map(eye + rd * k); if (m.x < 0.003) { hit = true; break; }
        near = min(near, m.x); k += min(m.x, 0.25); if (k > 6.8) break;
    }
    if (!hit) return c + u_c3 * 0.3 * exp(-near * 40.0);
    vec3 q = eye + rd * k; vec2 e = vec2(0.005, 0.0);
    vec3 n = normalize(vec3(map(q + e.xyy).x - map(q - e.xyy).x, map(q + e.yxy).x - map(q - e.yxy).x, map(q + e.yyx).x - map(q - e.yyx).x));
    vec4 kn = knot(q); float s = along(kn.y);
    vec3 L = normalize(vec3(0.4, 1.0, 0.3)); L.xz *= rot(yaw);
    float key = sat(dot(n, L)), spec = pow(sat(dot(reflect(rd, n), L)), 22.0), face = sat(dot(n, -rd)), rim = pow(1.0 - face, 2.6);
    // bands along the back, and a sheen that changes with the angle
    float band_ = smoothstep(0.25, 0.45, abs(fract(s * 22.0) - 0.5));
    vec3 skin = mix(u_c1, u_c2, band_), sheen = lights(fract(face * 1.4 + s * 3.0 + t * 0.06));
    float wave = u_live * band(0.05 + 0.5 * s, s * 2.0);
    c = skin * (0.05 + 0.65 * key) + sheen * (0.35 * face * key + 0.9 * rim) + spec * 1.6 + u_c3 * wave * 0.9;
    c *= 0.35 + 0.65 * smoothstep(0.0, 0.16, map(q + n * 0.16).x * 1.5);
    c *= mix(1.45, 0.16, smoothstep(4.1, 5.9, k));       // the far side fades into the dark
    vec3 h = q - hC; h = vec3(dot(h, hF), dot(h, hU), abs(dot(h, hS)));
    c = mix(c, vec3(1.0, 0.75, 0.1) * 2.6, smoothstep(0.065, 0.04, length(h - vec3(0.09, 0.175, 0.15))) * step(0.5, m.y));
    return c;
}
`;
