// Colours from an album cover, for the visualizer: three that glow well on black.
//
//   import { coverPalette } from './term/palette.js';
//   const { low, mid, high } = await coverPalette(url, fallback);   // each [r, g, b]
//
// The cover is drawn small onto a hidden canvas (Apple's image server allows that) and its pixels
// sorted into hue buckets, weighted by how colourful they are. The three strongest hues that are
// far enough apart become the palette, each brightened and saturated so it glows: low is the one
// there's most of, then mid, then high. w holds how much of the cover's colour each one really is
// (a cover that's nearly all blue with a speck of red gives red only a sliver of every gradient).
// A cover with hardly any colour (black and white art) gets a cool palette tinted by whatever
// colour it has. Results are cached.

const cache = new Map();

function toHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
}
function toRgb(h, s, l) {
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}
// bright and colourful enough to glow on a black screen
// bright enough to show on a black screen, but only as colourful as the cover itself: a muted
// colour stays muted, a grey stays grey (no saturation is made up)
const glowing = (h, s, l) => toRgb(h, s >= 0.35 ? Math.min(1, s * 1.2) : s * 1.1, Math.max(0.45, Math.min(0.66, l)));
// a neutral tone of the cover (its greys, whites, blacks), lifted so it shows on black
const neutral = (r, g, b) => { const [h, s, l] = toHsl(r, g, b); return toRgb(h, Math.min(0.25, s), Math.max(0.5, Math.min(0.82, l))); };

function fromPixels(data) {
    const BUCKETS = 24;
    const weight = new Float32Array(BUCKETS), count = new Float32Array(BUCKETS), sum = Array.from({ length: BUCKETS }, () => [0, 0, 0, 0]);
    let colourful = 0, n = 0, warm = 0;
    const greys = [0, 0, 0, 0];  // the cover's neutral pixels, added up (r, g, b, how many)
    const lums = [];
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        const [h, s, l] = toHsl(data[i], data[i + 1], data[i + 2]);
        n++;
        lums.push([l, data[i], data[i + 1], data[i + 2]]);
        const v = l < 0.08 || l > 0.95 ? 0 : s * (1 - Math.abs(l - 0.5) * 1.4);  // colourful, and neither nearly black nor white
        if (v < 0.12) {
            if (l > 0.12) { greys[0] += data[i]; greys[1] += data[i + 1]; greys[2] += data[i + 2]; greys[3]++; }
            continue;
        }
        colourful++;
        const b = Math.floor(h / (360 / BUCKETS)) % BUCKETS;
        weight[b] += v * v;
        count[b]++;
        const acc = sum[b];
        acc[0] += h * v; acc[1] += s * v; acc[2] += l * v; acc[3] += v;
        warm += h < 60 || h > 300 ? 1 : 0;
    }
    if (!n) return null;
    // a cover with hardly any colour: its own tones, dark to light, nothing added
    if (colourful < n * 0.04) return tones(lums);
    // the strongest hues, at least 45 degrees apart, each with how much of the cover it is
    const order = [...weight.keys()].sort((a, b) => weight[b] - weight[a]);
    const picked = [];
    for (const b of order) {
        if (!weight[b] || picked.length === 3) break;
        const [hh, ss, ll, w] = sum[b];
        const h = hh / w;
        if (picked.some((p) => Math.min(Math.abs(p[0] - h), 360 - Math.abs(p[0] - h)) < 45)) continue;
        const share = count[b] + count[(b + 1) % BUCKETS] + count[(b + BUCKETS - 1) % BUCKETS];
        picked.push({ rgb: glowing(h, ss / w, ll / w), share });
    }
    // the neutral part of the cover counts too: a mostly white cover with a blue sticker is mostly
    // a pale tone, with a little blue, not all blue
    const greyShare = greys[3];
    if (greyShare > n * 0.2) {
        const tone = { rgb: neutral(greys[0] / greyShare, greys[1] / greyShare, greys[2] / greyShare), share: greyShare };
        if (picked.length === 3) picked.pop();
        picked.push(tone);
    }
    // fewer than three: the main colour again, darker and lighter (never a hue that isn't there)
    while (picked.length < 3) {
        const [h, s, l] = toHsl(...picked[0].rgb);
        picked.push({ rgb: toRgb(h, s, picked.length === 1 ? Math.max(0.38, l * 0.7) : Math.min(0.8, l * 1.25)), share: picked[0].share * 0.15 });
    }
    // the most there comes first; each with its real share, at least a sliver so it still shows
    picked.sort((x, y) => y.share - x.share);
    const total = picked.reduce((t, p) => t + p.share, 0) || 1;
    let w = picked.map((p) => Math.max(0.04, p.share / total));
    const wt = w.reduce((t, x) => t + x, 0);
    w = w.map((x) => x / wt);
    return { low: picked[0].rgb, mid: picked[1].rgb, high: picked[2].rgb, w, warm: warm / Math.max(1, colourful) };
}
// the tones of a cover without colour: its mid shades, its lights and its darks, each lifted to
// show on black, with the faint tint they have
function tones(lums) {
    lums.sort((x, y) => x[0] - y[0]);
    const avg = (from, to) => {
        const part = lums.slice(Math.floor(lums.length * from), Math.max(Math.floor(lums.length * from) + 1, Math.floor(lums.length * to)));
        const c = [0, 0, 0];
        for (const p of part) { c[0] += p[1]; c[1] += p[2]; c[2] += p[3]; }
        return c.map((x) => x / part.length);
    };
    const lift = (c, l) => { const [h, s] = toHsl(...c); return toRgb(h, Math.min(0.22, s * 1.2), l); };
    return { low: lift(avg(0.3, 0.65), 0.5), mid: lift(avg(0.65, 0.9), 0.68), high: lift(avg(0.9, 1), 0.86), w: [0.55, 0.3, 0.15], warm: 0 };
}
function plain(fallback) {
    // no picture to read: a quiet grey, tinted by the track's own accent if it has one
    let h = 220, s = 0.08;
    if (fallback && /^#[0-9a-f]{6}$/i.test(fallback)) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(fallback.slice(i, i + 2), 16));
        const [fh, fs] = toHsl(r, g, b);
        if (fs > 0.2) { h = fh; s = Math.min(0.6, fs); }
    }
    return { low: toRgb(h, s, 0.5), mid: toRgb(h, s * 0.8, 0.66), high: toRgb(h, s * 0.5, 0.84), w: [0.55, 0.3, 0.15], warm: 0 };
}
export function coverPalette(url, fallback) {
    if (!url) return Promise.resolve(plain(fallback));
    const key = `${url}|${fallback || ''}`;
    if (!cache.has(key)) {
        cache.set(key, new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.decoding = 'async';
            img.onload = () => {
                try {
                    const c = document.createElement('canvas');
                    c.width = 40; c.height = 40;
                    const x = c.getContext('2d', { willReadFrequently: true });
                    x.drawImage(img, 0, 0, 40, 40);
                    resolve(fromPixels(x.getImageData(0, 0, 40, 40).data) || plain(fallback));
                } catch {
                    resolve(plain(fallback));  // the image wasn't allowed to be read
                }
            };
            img.onerror = () => resolve(plain(fallback));
            img.src = url;
        }));
    }
    return cache.get(key);
}
