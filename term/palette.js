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
const glowing = (h, s, l) => toRgb(h, Math.max(0.62, Math.min(1, s * 1.25)), Math.max(0.5, Math.min(0.62, l)));  // never near white

function fromPixels(data) {
    const BUCKETS = 24;
    const weight = new Float32Array(BUCKETS), count = new Float32Array(BUCKETS), sum = Array.from({ length: BUCKETS }, () => [0, 0, 0, 0]);
    let colourful = 0, n = 0, warm = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        const [h, s, l] = toHsl(data[i], data[i + 1], data[i + 2]);
        n++;
        if (l < 0.08 || l > 0.95) continue;
        const v = s * (1 - Math.abs(l - 0.5) * 1.4);  // colourful, and neither nearly black nor white
        if (v < 0.12) continue;
        colourful++;
        const b = Math.floor(h / (360 / BUCKETS)) % BUCKETS;
        weight[b] += v * v;
        count[b]++;
        const acc = sum[b];
        acc[0] += h * v; acc[1] += s * v; acc[2] += l * v; acc[3] += v;
        warm += h < 60 || h > 300 ? 1 : 0;
    }
    // the strongest hues, at least 45 degrees apart
    const order = [...weight.keys()].sort((a, b) => weight[b] - weight[a]);
    const picked = [];
    for (const b of order) {
        if (!weight[b] || picked.length === 3) break;
        const [hh, ss, ll, w] = sum[b];
        const h = hh / w;
        if (picked.some((p) => Math.min(Math.abs(p[0] - h), 360 - Math.abs(p[0] - h)) < 45)) continue;
        // how much of the cover is this colour: its bucket and the two next to it
        const share = count[b] + count[(b + 1) % BUCKETS] + count[(b + BUCKETS - 1) % BUCKETS];
        picked.push([h, ss / w, ll / w, share]);
    }
    if (colourful < n * 0.04 || !picked.length) return null;  // black and white
    // fill up with neighbours of the main hue if there were fewer than three
    while (picked.length < 3) {
        const [h, s, l, share] = picked[0];
        picked.push([(h + (picked.length === 1 ? 25 : -25) + 360) % 360, s, l, share * 0.12]);
    }
    // their real shares, each at least a sliver so it still shows
    const total = picked.reduce((t, p) => t + p[3], 0) || 1;
    let w = picked.map((p) => Math.max(0.04, p[3] / total));
    const wt = w.reduce((t, x) => t + x, 0);
    w = w.map((x) => x / wt);
    const [a, b, c] = picked;
    return { low: glowing(a[0], a[1], a[2]), mid: glowing(b[0], b[1], b[2]), high: glowing(c[0], c[1], c[2]), w, warm: warm / Math.max(1, colourful) };
}

// for covers with no colour to speak of: cool and pale, leaning to the track's own accent if it has one
function plain(fallback) {
    let h = 200;
    if (fallback && /^#[0-9a-f]{6}$/i.test(fallback)) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(fallback.slice(i, i + 2), 16));
        const [fh, fs] = toHsl(r, g, b);
        if (fs > 0.2) h = fh;
    }
    return { low: toRgb(h, 0.7, 0.55), mid: toRgb((h + 50) % 360, 0.55, 0.64), high: toRgb((h + 160) % 360, 0.6, 0.66), w: [0.6, 0.3, 0.1], warm: 0 };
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
