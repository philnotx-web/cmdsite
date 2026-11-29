// ./make-it-rain: bitcoins, solana coins, gold watches, lambos and money, raining down in glowing
// ASCII, with a counter adding them up.
//
// Each kind of thing is built once as points with normals and colours. Faces with a design on them
// (the coins, the watch dial, the notes) take their colours from a small picture drawn on a hidden
// canvas, and their raised parts (the ₿, the bars, the border) push the normals out, so they catch
// the light like embossing. Then, every frame, each falling thing is turned and moved: coins flip
// over and over, notes flutter and sway like leaves, watches tumble, cars roll slowly. Near ones
// are drawn with all their points, far ones with fewer and dimmer, in a blue haze. Metal glints.

import { camera, clamp01, lighting, norm3, texture } from './engine.js';

const TAU = Math.PI * 2;
const RAMP = '.:-=+*#%@';
const L = lighting([-0.45, 0.6, -0.65], 36, 1.1);
const STRIDE = 10;  // x y z nx ny nz r g b gloss

const hash = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

// ---- the pictures on their faces ----------------------------------------------------------------

function coinTexture(kind) {
    return texture(128, 128, (c, w, h) => {
        const cx = w / 2, cy = h / 2, R = w / 2 - 1;
        c.beginPath(); c.arc(cx, cy, R, 0, TAU);
        if (kind === 'btc') {
            c.fillStyle = '#f7931a'; c.fill();
            c.lineWidth = 5; c.strokeStyle = '#ffd08a'; c.beginPath(); c.arc(cx, cy, R * 0.88, 0, TAU); c.stroke();
            // the ₿: a B, tilted, with its two strokes through the top and bottom
            c.save(); c.translate(cx, cy); c.rotate(0.24);
            c.fillStyle = '#fff6e8';
            c.font = 'bold 74px Arial, Helvetica, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
            c.fillText('B', 2, 4);
            c.fillRect(-12, -42, 7, 14); c.fillRect(3, -42, 7, 14); c.fillRect(-12, 30, 7, 14); c.fillRect(3, 30, 7, 14);
            c.restore();
        } else {
            c.fillStyle = '#15131c'; c.fill();
            const grad = c.createLinearGradient(cx - 40, cy + 30, cx + 40, cy - 30);
            grad.addColorStop(0, '#9945ff'); grad.addColorStop(1, '#14f195');
            c.lineWidth = 5; c.strokeStyle = grad; c.beginPath(); c.arc(cx, cy, R * 0.88, 0, TAU); c.stroke();
            // three slanted bars, the middle one slanting the other way
            c.fillStyle = grad;
            for (const [y, dir] of [[-26, 1], [0, -1], [26, 1]]) {
                c.beginPath();
                c.moveTo(cx - 34 + (dir > 0 ? 10 : 0), cy + y - 8); c.lineTo(cx + 34 + (dir > 0 ? 0 : -10) + 10 * (dir > 0 ? 0 : 1), cy + y - 8);
                c.lineTo(cx + 34 - (dir > 0 ? 10 : 0), cy + y + 8); c.lineTo(cx - 34 + (dir > 0 ? 0 : 10), cy + y + 8);
                c.closePath(); c.fill();
            }
        }
    });
}
function dialTexture() {
    return texture(128, 128, (c, w, h) => {
        const cx = w / 2, cy = h / 2;
        const g = c.createRadialGradient(cx, cy, 4, cx, cy, w / 2);
        g.addColorStop(0, '#1d9a62'); g.addColorStop(1, '#063a23');
        c.fillStyle = g; c.beginPath(); c.arc(cx, cy, w / 2, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(255,255,255,.06)';
        for (let a = 0; a < 120; a++) { c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos((a / 120) * TAU) * 64, cy + Math.sin((a / 120) * TAU) * 64); c.stroke(); }
        // the minute track and the hour markers: gold-framed, white bars
        for (let m = 0; m < 60; m++) {
            const a = (m / 60) * TAU;
            c.fillStyle = '#e8d9a0';
            c.save(); c.translate(cx + Math.sin(a) * 58, cy - Math.cos(a) * 58); c.rotate(a); c.fillRect(-0.6, -2, 1.2, 4); c.restore();
        }
        for (let hr = 0; hr < 12; hr++) {
            const a = (hr / 12) * TAU, long = hr % 3 === 0;
            c.save(); c.translate(cx + Math.sin(a) * 44, cy - Math.cos(a) * 44); c.rotate(a);
            c.fillStyle = '#d9b45a'; c.fillRect(-4.5, -(long ? 9 : 7), 9, long ? 18 : 14);
            c.fillStyle = '#f4f2e8'; c.fillRect(-3, -(long ? 7.5 : 5.5), 6, long ? 15 : 11);
            c.restore();
        }
        // the crown at the top, and the name
        c.fillStyle = '#e2c46a';
        c.beginPath(); c.moveTo(cx - 9, cy - 22); c.lineTo(cx - 9, cy - 30); c.lineTo(cx - 4.5, cy - 25); c.lineTo(cx, cy - 32); c.lineTo(cx + 4.5, cy - 25); c.lineTo(cx + 9, cy - 30); c.lineTo(cx + 9, cy - 22); c.closePath(); c.fill();
        c.font = 'bold 9px Arial, sans-serif'; c.textAlign = 'center'; c.fillText('OYSTER', cx, cy + 26);
    });
}
function noteTexture(back) {
    return texture(160, 68, (c, w, h) => {
        c.fillStyle = back ? '#4e7c55' : '#a9c49a'; c.fillRect(0, 0, w, h);
        c.strokeStyle = back ? '#2c4f33' : '#3c6a45'; c.lineWidth = 4; c.strokeRect(3, 3, w - 6, h - 6);
        c.lineWidth = 1; c.strokeRect(8, 8, w - 16, h - 16);
        for (let x = 10; x < w - 10; x += 3) { c.strokeStyle = 'rgba(40,80,50,.18)'; c.beginPath(); c.moveTo(x, 9); c.lineTo(x + 6, h - 9); c.stroke(); }
        c.fillStyle = back ? '#2e5536' : '#2f5b3a';
        c.font = 'bold 17px Georgia, serif'; c.textBaseline = 'top';
        c.fillText('100', 12, 10); c.textAlign = 'right'; c.fillText('100', w - 12, h - 27);
        if (back) { c.textAlign = 'center'; c.font = 'bold 30px Georgia, serif'; c.fillText('100', w / 2, 18); return; }
        // the portrait, in its oval
        c.fillStyle = '#dfe8d2'; c.beginPath(); c.ellipse(w / 2, h / 2, 22, 27, 0, 0, TAU); c.fill();
        c.fillStyle = '#4a6b4f'; c.beginPath(); c.ellipse(w / 2, h / 2 - 5, 9, 11, 0, 0, TAU); c.fill();
        c.beginPath(); c.ellipse(w / 2, h / 2 + 22, 18, 12, 0, Math.PI, TAU); c.fill();
        c.textAlign = 'left'; c.font = 'bold 22px Georgia, serif'; c.fillStyle = '#2f5b3a'; c.fillText('$', w - 46, 12);
    });
}

// a colour from a picture, and how raised that spot is (bright, coloured parts stand up)
function sampleTex(tex, u, v) {
    const i = tex.at(u, v), d = tex.data;
    return [d[i], d[i + 1], d[i + 2], d[i + 3]];
}
const height = (tex, u, v) => { const [r, g, b, a] = sampleTex(tex, u, v); return a < 10 ? 0 : (Math.max(r, g, b) / 255) ** 2; };

// ---- the things -------------------------------------------------------------------------------------

function coin(kind) {
    const tex = coinTexture(kind), pts = [];
    const R = 0.3, H = 0.032;
    const rim = kind === 'btc' ? [230, 150, 40] : [120, 80, 200];
    for (const side of [-1, 1]) {
        for (let ri = 0; ri <= 26; ri++) {
            const r = (ri / 26) * R, na = Math.max(1, Math.round((TAU * r) / 0.012));
            for (let k = 0; k < na; k++) {
                const a = (k / na) * TAU;
                const x = Math.cos(a) * r, y = Math.sin(a) * r;
                const u = 0.5 + (x / R) * 0.5 * side * -1, v = 0.5 - (y / R) * 0.5;
                const [cr, cg, cb] = sampleTex(tex, u, v);
                // embossing: tilt the normal down the slope of what's raised
                const e = 0.012;
                const hx = height(tex, u + e, v) - height(tex, u - e, v), hy = height(tex, u, v + e) - height(tex, u, v - e);
                const hh = height(tex, u, v);
                const [nx, ny, nz] = norm3(-hx * 1.8 * side * -1, hy * 1.8, side);
                pts.push(x, y, side * (H + hh * 0.012), nx, ny, nz, cr, cg, cb, 1.4);
            }
        }
    }
    // the edge, reeded: fine ridges round it
    for (let k = 0; k < 150; k++) {
        const a = (k / 150) * TAU, ca = Math.cos(a), sa = Math.sin(a), ridge = 0.35 * Math.sin(a * 75);
        for (let j = 0; j <= 4; j++) {
            const z = -H + (2 * H * j) / 4;
            const [nx, ny, nz] = norm3(ca - sa * ridge, sa + ca * ridge, 0);
            pts.push(ca * R, sa * R, z, nx, ny, nz, rim[0], rim[1], rim[2], 1.2);
        }
    }
    return { pts: Float32Array.from(pts), size: R };
}

function watch() {
    const dial = dialTexture(), pts = [];
    const GOLD = [232, 190, 92], STEEL = [196, 202, 212];
    const RC = 0.215, H = 0.05;
    // the case's side, and its back
    for (let k = 0; k < 130; k++) {
        const a = (k / 130) * TAU, ca = Math.cos(a), sa = Math.sin(a);
        for (let j = 0; j <= 6; j++) pts.push(ca * RC, sa * RC, -H + (2 * H * j) / 6, ca, sa, 0, ...GOLD, 1.6);
    }
    for (let ri = 0; ri <= 14; ri++) {
        const r = (ri / 14) * RC, na = Math.max(1, Math.round((TAU * r) / 0.014));
        for (let k = 0; k < na; k++) { const a = (k / na) * TAU; pts.push(Math.cos(a) * r, Math.sin(a) * r, H, 0, 0, 1, ...STEEL, 1); }
    }
    // the fluted bezel: a ring of ridges catching the light
    for (let k = 0; k < 220; k++) {
        const a = (k / 220) * TAU, ca = Math.cos(a), sa = Math.sin(a), flute = 0.6 * Math.sin(a * 48);
        for (let j = 0; j <= 5; j++) {
            const r = 0.172 + (0.043 * j) / 5, dome = Math.sin((j / 5) * Math.PI);
            const [nx, ny, nz] = norm3(ca * (0.5 - j / 10) - sa * flute, sa * (0.5 - j / 10) + ca * flute, -1);
            pts.push(ca * r, sa * r, -H - 0.012 * dome, nx, ny, nz, ...GOLD, 2);
        }
    }
    // the dial
    for (let ri = 0; ri <= 26; ri++) {
        const r = (ri / 26) * 0.172, na = Math.max(1, Math.round((TAU * r) / 0.01));
        for (let k = 0; k < na; k++) {
            const a = (k / na) * TAU, x = Math.cos(a) * r, y = Math.sin(a) * r;
            const [cr, cg, cb] = sampleTex(dial, 0.5 + (x / 0.172) * 0.5, 0.5 - (y / 0.172) * 0.5);
            pts.push(x, y, -H + 0.004, 0, 0, -1, cr, cg, cb, 0.8);
        }
    }
    // the winding crown, at three o'clock
    for (let k = 0; k < 24; k++) {
        const a = (k / 24) * TAU;
        for (let j = 0; j <= 4; j++) pts.push(RC + 0.006 + j * 0.008, Math.cos(a) * 0.026, Math.sin(a) * 0.026, 0, Math.cos(a), Math.sin(a), ...GOLD, 1.6);
    }
    // the bracelet, curling back from twelve and six: steel outer links, gold centre links
    for (const sy of [-1, 1]) {
        const RB = 0.27;
        for (let k = 0; k <= 70; k++) {
            const f = (k / 70) * 1.95;
            const cy = sy * (0.19 + RB * Math.sin(f)), cz = RB * (1 - Math.cos(f)) - 0.02;
            const ny = sy * Math.sin(f), nz = -Math.cos(f);
            const gap = ((f / 0.13) % 1) < 0.12;
            for (let j = 0; j <= 18; j++) {
                const x = -0.095 + (0.19 * j) / 18, centre = Math.abs(x) < 0.033;
                const col = gap ? [40, 36, 30] : centre ? GOLD : STEEL;
                const bulge = Math.cos((x / 0.095) * (Math.PI / 2)) * 0.25;
                const [nnx, nny, nnz] = norm3(x * 3, ny + bulge * ny, nz + bulge * nz);
                pts.push(x, cy, cz, nnx, nny, nnz, col[0], col[1], col[2], centre ? 2.2 : 1);
            }
        }
    }
    return { pts: Float32Array.from(pts), size: 0.42, hands: true };
}

function car() {
    // a wedge: low nose, the cabin set back, wide hips; x along it (nose at +x), y up, z across
    const pts = [];
    const PAINT = [255, 196, 10];
    const belt = (x) => (x > 0.1 ? 0.075 + (0.5 - x) * 0.19 : x > -0.42 ? 0.15 + 0.012 * Math.sin((x + 0.42) * 6) : 0.15 - (x + 0.42) * 0.3);
    const width = (x) => 0.19 + 0.035 * Math.sin(((x + 0.5) / 1) * Math.PI) ** 0.6 + (x < -0.2 ? 0.012 : 0);
    const roof = (x) => (x > 0.18 ? null : x > -0.02 ? 0.15 + ((0.18 - x) / 0.2) * 0.095 : x > -0.16 ? 0.245 : x > -0.45 ? 0.245 - ((-0.16 - x) / 0.29) * 0.08 : null);
    const bottom = 0.035;
    const add = (x, y, z, n, col, gloss) => pts.push(x, y, z, n[0], n[1], n[2], col[0], col[1], col[2], gloss);
    // the lower body: a rounded box section along it
    for (let i = 0; i <= 80; i++) {
        const x = 0.5 - i / 80;
        const top = belt(x), w = width(x), yc = (top + bottom) / 2, hh = (top - bottom) / 2;
        for (let k = 0; k < 44; k++) {
            const a = (k / 44) * TAU, ca = Math.cos(a), sa = Math.sin(a);
            const sx = Math.sign(ca) * Math.abs(ca) ** 0.35, sy = Math.sign(sa) * Math.abs(sa) ** 0.35;  // boxy
            const y = yc + hh * sy, z = w * sx;
            if (sy < -0.9) continue;  // the underside, never seen
            let col = PAINT, gloss = 1.8;
            // dark intakes behind the doors, a black diffuser at the back, lights front and rear
            if (Math.abs(sx) > 0.85 && x < -0.05 && x > -0.3 && sy > -0.3 && sy < 0.4) { col = [24, 24, 26]; gloss = 0.3; }
            if (x > 0.44 && sy > 0.2 && Math.abs(sx) > 0.45 && Math.abs(sx) < 0.9) { col = [255, 255, 240]; gloss = 3; }
            if (x < -0.47 && sy > 0.1 && Math.abs(sx) > 0.3) { col = [255, 30, 30]; gloss = 3; }
            if (x < -0.44 && sy < -0.2) { col = [20, 20, 22]; gloss = 0.3; }
            add(x, y, z, norm3((i === 0 ? 1 : i === 80 ? -1 : 0) * 0.5 + (x > 0.3 ? 0.35 : 0) * sy, sy, sx), col, gloss);
        }
    }
    // the cabin: glass at the front and sides, painted roof and engine cover
    for (let i = 0; i <= 60; i++) {
        const x = 0.18 - (i / 60) * 0.63;
        const r = roof(x);
        if (r === null) continue;
        const b = belt(x);
        for (let k = 0; k <= 30; k++) {
            const f = k / 30;  // from one side, over the top, to the other
            const ang = (f - 0.5) * Math.PI;
            const y = b + (r - b) * Math.cos(ang) ** 0.5, z = Math.sin(ang) * (0.15 - 0.04 * Math.cos(ang));
            const glass = x > -0.2 && Math.abs(Math.sin(ang)) < 0.97 && (x > -0.02 || Math.abs(Math.sin(ang)) > 0.45);
            add(x, y, z, norm3(x > -0.02 && x < 0.18 ? 0.6 : 0, Math.cos(ang), Math.sin(ang)), glass ? [30, 40, 56] : PAINT, glass ? 3 : 1.8);
        }
    }
    // wheels: black tyres, five-spoke silver rims
    for (const wx of [0.31, -0.31]) {
        for (const wz of [-1, 1]) {
            const cz = wz * 0.205, R = 0.078;
            for (let k = 0; k < 48; k++) {
                const a = (k / 48) * TAU, ca = Math.cos(a), sa = Math.sin(a);
                for (let j = 0; j <= 4; j++) add(wx + ca * R, 0.078 + sa * R, cz + wz * (j / 4) * 0.05 - wz * 0.025, [ca, sa, 0], [26, 26, 28], 0.5);
            }
            for (let ri = 1; ri <= 8; ri++) {
                const r = (ri / 8) * R * 0.85, na = Math.round((TAU * r) / 0.008);
                for (let k = 0; k < na; k++) {
                    const a = (k / na) * TAU, spoke = Math.abs(Math.sin(a * 2.5)) < 0.32 || ri <= 2 || ri >= 8;
                    add(wx + Math.cos(a) * r, 0.078 + Math.sin(a) * r, cz + wz * 0.026, [0, 0, wz], spoke ? [210, 214, 222] : [16, 16, 18], spoke ? 2.4 : 0.2);
                }
            }
        }
    }
    // centred on its middle
    for (let i = 0; i < pts.length; i += STRIDE) pts[i + 1] -= 0.13;
    return { pts: Float32Array.from(pts), size: 0.55 };
}

function note() {
    const front = noteTexture(false), back = noteTexture(true), pts = [];
    const W = 0.31, H = 0.132;
    for (let j = 0; j <= 30; j++) {
        for (let i = 0; i <= 70; i++) {
            const u = i / 70, v = j / 30;
            const [r, g, b] = sampleTex(front, u, v), [r2, g2, b2] = sampleTex(back, 1 - u, v);
            // the front's colour in r g b; the back's packed for the other side
            pts.push((u - 0.5) * 2 * W, (0.5 - v) * 2 * H, 0, 0, 0, -1, r, g, b, (Math.round(r2 / 4) * 4096 + Math.round(g2 / 4) * 64 + Math.round(b2 / 4)) + 10);
        }
    }
    return { pts: Float32Array.from(pts), size: 0.33, flutter: true };
}

function stack() {
    const front = noteTexture(false), pts = [];
    const W = 0.31, H = 0.132, D = 0.06;
    for (let j = 0; j <= 26; j++) {
        for (let i = 0; i <= 60; i++) {
            const u = i / 60, v = j / 26;
            let [r, g, b] = sampleTex(front, u, v);
            if (Math.abs(u - 0.5) < 0.09) [r, g, b] = [236, 222, 170];  // the paper band
            pts.push((u - 0.5) * 2 * W, (0.5 - v) * 2 * H, -D, 0, 0, -1, r, g, b, 0.6);
            pts.push((u - 0.5) * 2 * W, (0.5 - v) * 2 * H, D, 0, 0, 1, r * 0.8, g * 0.8, b * 0.8, 0.6);
        }
    }
    // the sides: the edges of a hundred notes, in fine lines
    const side = (x0, y0, x1, y1, nx, ny, n) => {
        for (let i = 0; i <= n; i++) {
            const f = i / n, x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f;
            for (let k = 0; k <= 12; k++) {
                const z = -D + (2 * D * k) / 12, line = k % 2 === 0;
                const band = Math.abs(x) < W * 0.18 && ny !== 0;
                const col = band ? [236, 222, 170] : line ? [214, 224, 196] : [92, 130, 96];
                pts.push(x, y, z, nx, ny, 0, ...col, 0.4);
            }
        }
    };
    side(-W, H, W, H, 0, 1, 60); side(-W, -H, W, -H, 0, -1, 60); side(-W, -H, -W, H, -1, 0, 26); side(W, -H, W, H, 1, 0, 26);
    return { pts: Float32Array.from(pts), size: 0.34 };
}

// ---- the rain -------------------------------------------------------------------------------------

const KINDS = [
    { name: 'note', w: 30, make: note, fall: [0.45, 0.7], value: 100 },
    { name: 'btc', w: 20, make: () => coin('btc'), fall: [1.3, 1.9], value: 97000 },
    { name: 'sol', w: 15, make: () => coin('sol'), fall: [1.3, 1.9], value: 240 },
    { name: 'stack', w: 11, make: stack, fall: [1.1, 1.5], value: 10000 },
    { name: 'watch', w: 14, make: watch, fall: [1, 1.4], value: 42000 },
    { name: 'car', w: 8, make: car, fall: [1.5, 2], value: 380000 },
];

export function create({ rng }) {
    const R = rng(777);
    const kinds = KINDS.map((k) => ({ ...k, ...k.make() }));
    const total = kinds.reduce((s, k) => s + k.w, 0);
    const pick = () => { let r = R() * total; for (const k of kinds) { r -= k.w; if (r <= 0) return k; } return kinds[0]; };
    const things = [];
    let worth = 0, shown = 0, spawnAt = 0, started = false;
    const TOP = 2.9;

    const spawn = (y) => {
        const k = pick();
        const z = -1.4 + R() * 3.8;
        const spread = 1.9 + z * 0.5;
        things.push({
            k, x: (R() * 2 - 1) * spread, y, z,
            vy: -(k.fall[0] + R() * (k.fall[1] - k.fall[0])),
            a: [R() * TAU, R() * TAU, R() * TAU],
            w: k.name === 'btc' || k.name === 'sol' ? [0.6 + R(), 4 + R() * 4, 0.3] : k.name === 'note' ? [0.8, 0.6, 0.5] : k.name === 'car' ? [0.4, 0.8, 0.25] : [1.2 + R(), 1.6 + R(), 0.6],
            s: 1 + R() * 0.55, seed: R() * 100, counted: false,
        });
    };

    return {
        frame(g) {
            const dt = g.reduce ? 0 : g.dt, time = g.now;
            g.stars = 0.3;
            // it starts already raining: some in the air at once, the rest arriving from the top
            if (!things.length && !started) { started = true; for (let i = 0; i < 10; i++) spawn(-1 + R() * 3.8); }
            // keep it raining: about two dozen in the air
            const want = Math.round(8 + g.cols / 14);
            spawnAt -= dt;
            if (!g.reduce && things.length < want && spawnAt <= 0) { spawn(TOP + R() * 0.6); spawnAt = 0.08 + R() * 0.18; }

            const unit = Math.min(g.cols / 3.3, (g.rows * g.aspect) / 4.2);
            const cam = camera({ yaw: 0.12 * Math.sin(time * 0.13) + g.spin * 0.5, tilt: -0.06, dist: 7, unit, cx: g.cols / 2, cy: g.rows / 2 });
            const date = new Date();
            const hAng = ((date.getHours() % 12) + date.getMinutes() / 60) / 12 * TAU, mAng = (date.getMinutes() + date.getSeconds() / 60) / 60 * TAU, sAng = (date.getSeconds() + date.getMilliseconds() / 1000) / 60 * TAU;

            for (let n = things.length - 1; n >= 0; n--) {
                const o = things[n];
                o.y += o.vy * dt;
                if (o.k.name === 'note') { o.x += Math.sin(time * 1.3 + o.seed) * 0.35 * dt; }
                for (let j = 0; j < 3; j++) o.a[j] += o.w[j] * dt;
                if (!o.counted && o.y < -1.2) { o.counted = true; worth += o.k.value; }
                if (o.y < -3.4) { things.splice(n, 1); continue; }
            }
            // far ones first doesn't matter: the depth buffer sorts it out
            for (const o of things) {
                const k = o.k;
                // turn: notes rock like a falling leaf; the rest tumble
                let ax = o.a[0], ay = o.a[1], az = o.a[2];
                if (k.name === 'note') { ax = 0.9 * Math.sin(time * 1.7 + o.seed) + 1.2; ay = 0.6 * Math.sin(time * 1.1 + o.seed * 2); az = 0.5 * Math.sin(time * 1.3 + o.seed); }
                if (k.name === 'car') { ax = 0.35 * Math.sin(o.a[0]); az = 0.25 * Math.sin(o.a[2]); }
                const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
                // a rotation matrix: z, then x, then y
                const m00 = cy * cz + sy * sx * sz, m01 = -cy * sz + sy * sx * cz, m02 = sy * cx;
                const m10 = cx * sz, m11 = cx * cz, m12 = -sx;
                const m20 = -sy * cz + cy * sx * sz, m21 = sy * sz + cy * sx * cz, m22 = cy * cx;
                cam.p(o.x, o.y, o.z);
                if (cam.x < -40 || cam.x > g.cols + 40 || cam.y < -40 || cam.y > g.rows + 40) continue;
                // how big it is on screen decides how many of its points it needs
                const across = k.size * o.s * unit * 7 * cam.z;
                const count = k.pts.length / STRIDE;
                const step = Math.max(1, Math.floor(count / Math.max(120, across * across * 14)));
                const depth = clamp01((o.z + 1.4) / 3.8), haze = 1 - 0.5 * depth;
                // a streak behind the fast ones
                if (Math.abs(o.vy) > 1.2) {
                    for (let q = 1; q < 5; q++) g.put(cam.x, cam.y - across / g.aspect - q, cam.z * 0.9, q < 3 ? '|' : ':', 90 * haze, 100 * haze, 120 * haze);
                }
                const glints = [];
                for (let i = 0; i < count; i += step) {
                    const b = i * STRIDE;
                    let x = k.pts[b] * o.s, y = k.pts[b + 1] * o.s, z = k.pts[b + 2] * o.s;
                    let nx = k.pts[b + 3], ny = k.pts[b + 4], nz = k.pts[b + 5];
                    let r = k.pts[b + 6], gg = k.pts[b + 7], bb = k.pts[b + 8], gloss = k.pts[b + 9];
                    if (k.flutter) {
                        // a note bends in waves as it falls
                        const w1 = Math.sin(x * 9 + time * 5 + o.seed), w2 = Math.sin(y * 13 + time * 3.7 + o.seed);
                        z = 0.035 * w1 + 0.02 * w2;
                        const dzdx = 0.035 * 9 * Math.cos(x * 9 + time * 5 + o.seed), dzdy = 0.02 * 13 * Math.cos(y * 13 + time * 3.7 + o.seed);
                        [nx, ny, nz] = norm3(dzdx, dzdy, -1);
                    }
                    const wx = o.x + m00 * x + m01 * y + m02 * z, wy = o.y + m10 * x + m11 * y + m12 * z, wz = o.z + m20 * x + m21 * y + m22 * z;
                    cam.p(wx, wy, wz);
                    const px = cam.x | 0, py = cam.y | 0;
                    if (px < 0 || px >= g.cols || py < 0 || py >= g.rows || cam.z <= g.zbuf[py * g.cols + px]) continue;
                    const rnx = m00 * nx + m01 * ny + m02 * nz, rny = m10 * nx + m11 * ny + m12 * nz, rnz = m20 * nx + m21 * ny + m22 * nz;
                    cam.n(rnx, rny, rnz);
                    if (k.flutter && cam.nz > 0) {
                        // the back of the note, from the packed colour
                        const p = gloss - 10;
                        r = Math.floor(p / 4096) * 4; gg = (Math.floor(p / 64) % 64) * 4; bb = (p % 64) * 4;
                    }
                    if (k.flutter) gloss = 0.5;
                    L(cam.nx, cam.ny, cam.nz);
                    const kk = (0.28 + 0.75 * L.lum) * haze;
                    const spec = L.spec * gloss * 0.5 * haze;
                    let R_ = r * kk + 255 * spec + L.rim * 40 * haze, G_ = gg * kk + 240 * spec + L.rim * 50 * haze, B_ = bb * kk + 200 * spec + L.rim * 70 * haze;
                    // the haze is a little blue; and nothing burns out to white, so the colours stay
                    R_ = R_ * (1 - depth * 0.25); B_ = B_ + depth * 30;
                    const top = Math.max(R_, G_, B_);
                    if (top > 225) { const f = 225 / top; R_ *= f; G_ *= f; B_ *= f; }
                    const bright = Math.min(1, Math.max(R_, G_, B_) / 255);
                    const ch = RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round((0.15 + 0.45 * L.lum + 0.4 * bright) * (RAMP.length - 1))))];
                    g.put(px, py, cam.z, ch, Math.min(255, R_), Math.min(255, G_), Math.min(255, B_), L.lum);
                    if (spec > 0.75 && glints.length < 3 && hash(i + Math.floor(time * 8)) > 0.6) glints.push([px, py, cam.z]);
                }
                // the watch's hands, at the real time, just over the dial
                if (k.hands) {
                    for (const [ang, len, wid, col] of [[hAng, 0.095, 0.011, [240, 220, 160]], [mAng, 0.145, 0.009, [240, 220, 160]], [sAng, 0.155, 0.003, [235, 236, 240]]]) {
                        for (let q = 0; q <= 30; q++) {
                            const f = q / 30;
                            for (const sd of [-1, 0, 1]) {
                                const hx = Math.sin(ang) * len * f + Math.cos(ang) * wid * sd, hy = Math.cos(ang) * len * f - Math.sin(ang) * wid * sd, hz = -0.05 - 0.004;
                                const x = hx * o.s, y = hy * o.s, z = hz * o.s;
                                const wx = o.x + m00 * x + m01 * y + m02 * z, wy = o.y + m10 * x + m11 * y + m12 * z, wz = o.z + m20 * x + m21 * y + m22 * z;
                                cam.p(wx, wy, wz);
                                g.put(cam.x, cam.y, cam.z, '#', col[0] * haze, col[1] * haze, col[2] * haze);  // the case hides them from behind
                            }
                        }
                    }
                }
                // glints: a little star where the light catches gold or chrome
                for (const [px, py, z] of glints) {
                    g.set(px, py, '*', 255, 255, 240);
                    g.put(px - 1, py, z + 0.01, '-', 255, 240, 200); g.put(px + 1, py, z + 0.01, '-', 255, 240, 200);
                    g.put(px, py - 1, z + 0.01, '|', 255, 240, 200); g.put(px, py + 1, z + 0.01, '|', 255, 240, 200);
                }
            }
            // the running total, counting up as it lands
            shown += (worth - shown) * Math.min(1, dt * 3);
            const label = `net worth  $${Math.round(shown).toLocaleString('en-US')}`;
            g.text(2, 1, label, 236, 200, 90);
            return g.reduce ? 'still' : 'raining';
        },
    };
}
