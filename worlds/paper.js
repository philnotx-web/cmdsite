// Layers of cut paper, one over the other, each with its soft shadow. They slide apart a little as
// the page scrolls, and breathe with the music.
export const scale = 0.8;
export const glsl = `
float cut(vec2 p, float i) {           // the edge of layer i: positive on the paper
    float t = u_time * 0.028; vec2 q = p * 0.62 + vec2(i * 0.07 + t * 0.6, -i * 0.05 + u_scroll * (0.10 + 0.045 * i));
    float n = noise(q * 1.15 + vec2(t, i * 0.10)) * 0.68 + noise(q * 2.3 + vec2(3.0, t + i * 0.13)) * 0.32;
    // the words' side stays quiet: the cuts gather to the right
    float x = p.x / u_wide;
    return n - 0.25 - i * 0.022 - smoothstep(-0.75, 0.95, x) * (0.05 + 0.040 * i) - 0.02 * u_bass * u_live;
}
vec3 world(vec2 p) {
    vec3 c = vec3(0.0); vec2 light = normalize(vec2(-0.6, 0.8));
    // from the deepest up; each hides what's under it, and throws a shadow on it
    vec3 deep = mix(vec3(0.980, 0.500, 0.350), vivid(mix(u_c1, u_c2, 0.5), 1.0), 0.22);
    for (int k = 0; k < 8; k++) {
        float i = float(k), f = i / 7.0;
        vec3 col = mix(deep, vec3(0.985, 0.720, 0.560), smoothstep(0.0, 0.30, f));
        col = mix(col, vec3(0.970, 0.880, 0.800), smoothstep(0.25, 0.55, f));
        col = mix(col, vec3(0.957, 0.945, 0.925), smoothstep(0.5, 0.9, f));
        if (k == 0) { c = col; continue; }
        float h = 0.018 + 0.006 * i, d = cut(p, i);
        float sh = smoothstep(-0.050, 0.030, cut(p + light * h * 2.2, i)), near = smoothstep(-0.020, 0.010, cut(p + light * h * 0.7, i));
        c *= 1.0 - (0.20 * sh + 0.16 * near) * (0.55 + 0.45 * f);
        float px = 1.6 * fwidth(d);
        float edge = smoothstep(0.0, px, d);
        // the cut edge catches the light on one side
        vec2 g = vec2(dFdx(d), dFdy(d)); float rim = smoothstep(px * 5.0, px, d) * edge * sat(dot(-normalize(g + 1e-6), light));
        c = mix(c, col + rim * 0.07, edge);
    }
    // the tooth of the paper
    vec2 g = gl_FragCoord.xy; float tooth = noise(g * 0.55) * 0.5 + noise(g * vec2(0.09, 0.32)) * 0.5;
    return c + (tooth - 0.5) * 0.016;
}
`;
