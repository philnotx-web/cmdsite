// Prints pictures out of characters. Whoever draws the picture works it out with one pixel per
// character (r: how hot, g: how dense, b: how much it's noise, a: a random number that stays); this
// makes the characters of it, in the colours that are asked for. The eye and the tapes both use it.

export const COMMON = `#version 300 es
precision highp float;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
`;
const FLAT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`;

const PRINT = `${COMMON}
uniform sampler2D u_cells, u_atlas;
uniform vec2 u_cell, u_off, u_grid, u_all;
uniform vec3 u_heat[6], u_back, u_snow;
uniform float u_glyphs;
out vec4 o;
vec3 heat(float t) {
    vec3 c = mix(u_heat[0], u_heat[1], smoothstep(.0, .3, t));
    c = mix(c, u_heat[2], smoothstep(.3, .5, t));
    c = mix(c, u_heat[3], smoothstep(.56, .74, t));
    c = mix(c, u_heat[4], smoothstep(.72, .88, t));
    return mix(c, u_heat[5], smoothstep(.86, 1., t));
}
void main() {
    vec2 at = gl_FragCoord.xy - u_off; ivec2 id = ivec2(floor(at / u_cell));
    vec4 c = texelFetch(u_cells, clamp(id, ivec2(0), ivec2(u_grid) - 1), 0);
    vec3 col = u_back;
    if (c.g > 0.) {
        float n = clamp(floor(c.g * u_glyphs + (c.a - .5) * 1.7), 0., u_glyphs - 1.);
        vec2 in_ = floor(mod(at, u_cell)); in_.y = u_cell.y - 1. - in_.y;
        float ink = texelFetch(u_atlas, ivec2(in_ + vec2(n * u_cell.x, 0)), 0).r;
        vec3 h = mix(heat(c.r), u_snow * (.4 + .6 * c.r), c.b);
        col = mix(u_back, h, min(1., ink * 1.2 + .2 * c.g));
    }
    // a little light spills over, like on a real screen
    vec2 uv = at / (u_cell * u_all), d = 1.6 / u_all; vec3 spill = vec3(0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 s = texture(u_cells, uv + vec2(x, y) * d); spill += heat(s.r) * s.g * (1. - s.b); }
    o = vec4(col + spill * .011, 1);
}`;

const RAMP = '.-:=+*cxzesao%&8B#@';

export function makePrinter() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) return null;
    const build = (frag) => {
        const p = gl.createProgram();
        for (const [type, src] of [[gl.VERTEX_SHADER, FLAT], [gl.FRAGMENT_SHADER, frag]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); }
        gl.linkProgram(p);
        const at = {};
        for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const { name } = gl.getActiveUniform(p, i); at[name] = gl.getUniformLocation(p, name); }
        return { p, at };
    };
    let print;
    try { print = build(PRINT); } catch (e) { console.warn('No characters:', e.message); return null; }
    gl.bindVertexArray(gl.createVertexArray());
    const texture = (filter) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    const sets = new Map();   // the characters in the sizes that were needed so far
    let cw = 0, ch = 0, wide = 1, high = 1;

    // the characters, sorted by how much ink they really have
    function letters(w, h) {
        cw = w; ch = h;
        const key = `${w}x${h}`;
        if (sets.has(key)) return;
        const c = document.createElement('canvas'), n = RAMP.length;
        c.width = w * n; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        const draw = (chars) => { x.fillStyle = '#000'; x.fillRect(0, 0, c.width, h); x.fillStyle = '#fff'; x.font = `700 ${h * 0.98}px ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; const scale = Math.min(1.35, w / x.measureText('0').width * 1.06); [...chars].forEach((g, i) => { x.save(); x.beginPath(); x.rect(i * w, 0, w, h); x.clip(); x.translate((i + 0.5) * w, h * 0.54); x.scale(scale, 1); x.fillText(g, 0, 0); x.restore(); }); return x.getImageData(0, 0, c.width, h).data; };
        const d = draw(RAMP), sum = [...RAMP].map((g, i) => { let s = 0; for (let yy = 0; yy < h; yy++) for (let xx = i * w; xx < (i + 1) * w; xx++) s += d[(yy * c.width + xx) * 4]; return [g, s]; });
        draw(sum.sort((a, b) => a[1] - b[1]).map((s) => s[0]).join(''));
        sets.set(key, texture(gl.NEAREST));
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
    }
    return {
        canvas, gl, build, texture,
        lost: () => gl.isContextLost(),
        // as big as it's going to get, so it needn't grow while it moves
        room(w, h, dpr) { canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr)); },
        // w, h in css pixels; char: how high one character is. Says how many fit
        size(w, h, char, dpr) {
            wide = Math.max(1, Math.round(w * dpr)); high = Math.max(1, Math.round(h * dpr));
            const nh = Math.max(4, Math.round(char * dpr)), nw = Math.max(3, Math.round(char * 0.58 * dpr));
            if (canvas.width < wide || canvas.height < high) { canvas.width = Math.max(wide, canvas.width); canvas.height = Math.max(high, canvas.height); }
            if (nw !== cw || nh !== ch) letters(nw, nh);
            const cols = Math.ceil(wide / nw), rows = Math.ceil(high / nh);
            return { cols, rows, aspect: (cols * nw) / (rows * nh) };
        },
        // a picture to draw into, one pixel per character. It only ever grows
        plate() { return { tex: texture(gl.LINEAR), fb: gl.createFramebuffer(), w: 0, h: 0 }; },
        onPlate(t, cols, rows) {
            if (cols > t.w || rows > t.h) { t.w = Math.max(cols, t.w); t.h = Math.max(rows, t.h); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, t.w, t.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0); }
            gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, cols, rows);
        },
        // heat: six colours from the darkest to the brightest, as 18 numbers
        print(t, cols, rows, heat, back = [0, 0, 0], snow = [0.82, 0.74, 0.72]) {
            const q = print.at;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, wide, high);
            gl.useProgram(print.p);
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sets.get(`${cw}x${ch}`)); gl.uniform1i(q.u_atlas, 1);
            gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(q.u_cells, 0);
            gl.uniform2f(q.u_cell, cw, ch); gl.uniform2f(q.u_grid, cols, rows); gl.uniform2f(q.u_all, t.w, t.h); gl.uniform2f(q.u_off, Math.floor((wide - cols * cw) / 2), Math.floor((high - rows * ch) / 2));
            gl.uniform3fv(q['u_heat[0]'], heat); gl.uniform3fv(q.u_back, back); gl.uniform3fv(q.u_snow, snow);
            gl.uniform1f(q.u_glyphs, RAMP.length);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        },
        // puts what was printed last into a box on a 2D canvas
        onto(ctx, x, y, w, h) { ctx.imageSmoothingEnabled = false; ctx.drawImage(canvas, 0, canvas.height - high, wide, high, x, y, w, h); ctx.imageSmoothingEnabled = true; },
    };
}
