// Three inks from a cover: the paper, what's printed on it, and a third colour that pops.
// Worked out in OKLab, where a step looks as big as it is. A cover without colour gets a paper in a
// spot colour, the way a cheap poster would be printed: the same one every time.

const toLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), toGam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export function lab(r, g, b) {
    r = toLin(r / 255); g = toLin(g / 255); b = toLin(b / 255);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function lin([L, a, b]) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
// lightness, chroma, hue to #rrggbb, with as much of the chroma as a screen can show
export function hex(L, C, h) {
    for (let c = C; ; c -= 0.004) {
        const v = lin([L, Math.max(0, c) * Math.cos(h), Math.max(0, c) * Math.sin(h)]);
        if (c <= 0 || v.every((x) => x > -0.002 && x < 1.002)) return `#${v.map((x) => Math.round(Math.min(1, Math.max(0, toGam(Math.min(1, Math.max(0, x))))) * 255).toString(16).padStart(2, '0')).join('')}`;
    }
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => rgb(h).reduce((s, v, i) => s + toLin(v / 255) * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// red, orange, yellow, green, blue, violet, pink: for the covers without colour
const SPOTS = [[0.64, 0.24, 0.50], [0.76, 0.17, 1.02], [0.87, 0.18, 1.72], [0.78, 0.2, 2.5], [0.56, 0.22, 4.6], [0.62, 0.2, 5.1], [0.76, 0.17, 6.15]];

// px: RGBA bytes of a small copy of the cover
export function inksFrom(px, seed = 0) {
    // twelve groups of similar colours
    const pts = [];
    for (let i = 0; i < px.length; i += 4) pts.push(lab(px[i], px[i + 1], px[i + 2]));
    let mid = Array.from({ length: 12 }, (_, k) => pts[Math.floor(((k + 0.5) / 12) * pts.length)].slice());
    let size = [];
    for (let round = 0; round < 9; round++) {
        const sum = mid.map(() => [0, 0, 0, 0]);
        for (const p of pts) {
            let best = 0, bd = 9;
            for (let k = 0; k < mid.length; k++) { const d = (p[0] - mid[k][0]) ** 2 + 2.2 * ((p[1] - mid[k][1]) ** 2 + (p[2] - mid[k][2]) ** 2); if (d < bd) { bd = d; best = k; } }
            const s = sum[best];
            s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
        }
        size = sum.map((s) => s[3] / pts.length);
        mid = mid.map((m, k) => (sum[k][3] ? sum[k].slice(0, 3).map((v) => v / sum[k][3]) : m));
    }
    const groups = mid.map(([L, a, b], k) => ({ L, C: Math.hypot(a, b), h: Math.atan2(b, a), n: size[k] })).filter((g) => g.n > 0.004);
    const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

    // the paper: the colour there's most of, more for a strong one, made stronger still
    const strong = groups.filter((g) => g.C > 0.05 && g.L > 0.22 && g.L < 0.95).sort((a, b) => b.n ** 0.5 * b.C - a.n ** 0.5 * a.C)[0];
    let L, C, h;
    if (strong && strong.n > 0.012) { C = Math.min(0.26, Math.max(0.13, strong.C * 1.35)); h = strong.h; L = Math.min(0.86, Math.max(0.5, strong.L + 0.06)); } else [L, C, h] = SPOTS[seed % SPOTS.length];
    // no paper in a grey middle, where neither black nor white reads well
    if (L > 0.55 && L < 0.66) L = 0.66;
    if (L <= 0.55) L = Math.min(L, 0.5);
    const paper = hex(L, C, h), dark = L > 0.6;
    const ink = dark ? hex(0.17, 0.035, h) : hex(0.965, 0.03, h);

    // the third: another colour of the cover if there is one, else white on a light paper, else a bright turn of the hue
    const other = groups.filter((g) => g.C > 0.06 && turn(g.h, h) > 0.7).sort((a, b) => b.n ** 0.4 * b.C - a.n ** 0.4 * a.C)[0];
    let pop = null;
    if (other) {
        for (const l of dark ? [0.5, 0.44, 0.38, 0.97] : [0.72, 0.8, 0.88]) { const p = hex(l, Math.max(0.2, other.C * 1.3), other.h); if (contrast(p, paper) >= 2.4 && contrast(p, ink) >= 1.7) { pop = p; break; } }
    }
    if (!pop && dark) { const white = hex(0.985, 0.012, h); pop = contrast(white, paper) >= 2.2 ? white : hex(0.5, 0.23, h + 2.5); }
    pop ??= hex(0.86, 0.17, h + 1.9);
    return [paper, ink, pop];
}
