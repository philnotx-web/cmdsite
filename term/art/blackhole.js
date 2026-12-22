// A black hole, its light bent the way gravity bends it: every ray is followed step by step past
// the hole, so the far side of the glowing disc shows above and below the shadow.
export const still = 6;
export const glsl = `
vec3 disc(vec3 p, float r) {           // the light of the disc where a ray goes through it
    float a = atan(p.z, p.x), t = u_time;
    float in_ = smoothstep(2.5, 3.1, r) * smoothstep(8.6, 4.6, r);
    if (in_ <= 0.0) return vec3(0.0);
    float turn = t * 5.2 / pow(r, 1.5);            // the inner lanes go round faster
    // wound up by that, renewed before it's wound too tight
    float f = fract(t * 0.05), s = 0.0;
    for (int i = 0; i < 2; i++) {
        float ff = fract(f + 0.5 * float(i)), w = 1.0 - abs(ff * 2.0 - 1.0);
        float aa = a + (ff - 0.5) * 20.0 * 5.2 / pow(r, 1.5) ;
        s += w * (0.55 * noise(vec3(cos(aa) * 2.2, sin(aa) * 2.2, r * 2.6 + float(i) * 9.0)) + 0.6 * noise(vec3(cos(aa) * 5.0, sin(aa) * 5.0, r * 7.0)));
    }
    float band_ = band(sat((r - 2.8) / 5.0), 0.05);
    float hot = sat((8.0 - r) / 5.6);
    vec3 c = mix(mix(u_c1, u_c2, sat(hot * 1.6)), mix(u_c3, vec3(1.0, 0.95, 0.9), 0.75), hot * hot * hot);
    // towards you brighter, away darker (Doppler)
    float dop = 1.0 + 0.42 * sin(a + 0.0) ;
    return 1.5 * c * in_ * pow(s, 1.5) * (1.0 + 3.6 * hot * hot) * dop * dop * (1.15 + 1.6 * band_ * u_live);
}
vec3 scene(vec2 p) {
    float t = u_time;
    float yaw = u_spin + t * 0.05, tilt = 0.155 + 0.07 * sin(t * 0.21) + 0.12 * u_mouse.y;
    vec3 eye = vec3(0.0, sin(tilt), cos(tilt)) * 15.0;
    vec2 q = p; q *= rot(-0.24);
    vec3 rd = ray(q, eye, vec3(0.0), 2.05);
    eye.xz *= rot(yaw); rd.xz *= rot(yaw);
    vec3 c = vec3(0.0); float left = 1.0;
    vec3 x = eye + rd * 5.5, v = rd;
    float h2 = dot(cross(x, v), cross(x, v)); bool in_ = false;
    for (int i = 0; i < 90; i++) {
        float r = length(x);
        if (r < 1.02) { in_ = true; break; }
        if (r > 16.0 && dot(x, v) > 0.0) break;
        float dt = 0.075 * r * (r < 3.5 ? 0.6 : 1.0);
        vec3 a = -1.5 * h2 * x / pow(r, 5.0);
        vec3 v2 = v + a * dt, x2 = x + v2 * dt;
        if (x.y * x2.y < 0.0) {
            vec3 y = mix(x, x2, x.y / (x.y - x2.y)); float rr = length(y);
            vec3 d = y; d.xz *= rot(-yaw);
            vec3 g = disc(vec3(d.x, 0.0, d.z), rr);
            c += g * left; left *= 1.0 - sat(max(g.r, max(g.g, g.b)) * 0.55);
        }
        // a thin haze over the disc, and the ring of light round the shadow
        c += left * u_c2 * 0.010 * exp(-abs(x.y) * 5.0) * smoothstep(2.4, 3.2, r) * smoothstep(9.0, 4.0, r) * dt * 6.0;
        x = x2; v = v2;
    }
    if (!in_) {
        // stars, bent with everything else
        vec3 d = normalize(v); vec2 s = vec2(atan(d.z, d.x) * 3.0, d.y * 5.0);
        c += left * (speck(s, 9.0) * 1.6 * vec3(0.9, 0.95, 1.0) + 0.05 * u_c1 * smoothstep(0.45, 0.9, fbm(s * 0.9)));
    }
    return c * 0.9;
}
`;
