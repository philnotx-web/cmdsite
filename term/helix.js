// ./helix --glow: a DNA double helix in glowing ASCII.
//
// Two backbones (ribbons wound round the axis, shaded with characters from a density ramp) and the
// base pairs between them, written as their letters, A T G C. Each round: stars, sparks swirling
// in to build it from the bottom up, a while turning, then it blows away and starts over.

import { camera, clamp01, ease, easeOut } from './engine.js';

const TAU = Math.PI * 2;
const RAMP = '.,-~=+*#%@';
const STRANDS = [[40, 214, 255], [255, 70, 210]];  // cyan, magenta
const BASES = { A: [255, 138, 36], T: [84, 236, 118], G: [176, 108, 255], C: [255, 216, 60] };
const PAIR = { A: 'T', T: 'A', G: 'C', C: 'G' };
const LIGHT = (() => { const l = [-0.5, 0.45, -0.75]; const m = Math.hypot(...l); return l.map((v) => v / m); })();

// one round, in seconds
const T = { stars: 0.5, build: 2.8, show: 7.6, blow: 2.4, dark: 0.7 };
const ROUND = T.stars + T.build + T.show + T.blow + T.dark;

// the shape
const LENGTH = 3.6;
const RADIUS = 0.7;
const TURNS = 2.2;
const RIBBON = 0.095;  // half the backbone's width, along the axis
const RUNGS = 24;

// the line a backbone follows; the helix's axis bends a little along its length
const axisX = (u) => 0.16 * Math.sin(u * Math.PI * 1.6 + 0.4);
const axisZ = (u) => 0.1 * Math.cos(u * Math.PI * 1.3);
const angle = (u, strand, spin) => u * TURNS * TAU + spin + strand * Math.PI * 0.82;  // a major and a minor groove

export function create({ rng }) {
    const R = rng(20261129);
    const points = [];
    const scatter = (p) => {
        // where it comes from and where it goes: somewhere on a wide shell round the helix
        const z = R() * 2 - 1, a = R() * TAU, r = 1.4 + R() * 2.2, s = Math.sqrt(1 - z * z);
        p.sx = Math.cos(a) * s * r; p.sy = z * r * 0.8; p.sz = Math.sin(a) * s * r;
        p.j = R();
        return p;
    };
    for (const strand of [0, 1]) {
        for (let i = 0; i <= 960; i++) {
            for (let k = 0; k < 12; k++) points.push(scatter({ kind: 0, strand, u: i / 960, v: (k / 11) * 2 - 1 }));
        }
    }
    for (let n = 0; n < RUNGS; n++) {
        const base = 'ATGC'[Math.floor(R() * 4)];
        const u = 0.02 + ((n + 0.5) / RUNGS) * 0.96;
        for (let s = 0; s <= 48; s++) {
            const f = 0.05 + (s / 48) * 0.9;  // from one backbone's inner edge to the other's
            for (const off of [-0.6, 0, 0.6]) points.push(scatter({ kind: 1, u, f, off, letter: f < 0.5 ? base : PAIR[base] }));
        }
    }

    function phase(g) {
        if (g.reduce) return { build: 2, blow: -1, stars: 1, state: 'still' };
        const tau = g.t % ROUND;
        const tb = tau - T.stars;
        const tw = tb - T.build - T.show;
        return {
            build: tb / T.build,  // below 0: not started; 0..1 building; above 1: built
            blow: tw > T.blow ? 2 : tw / T.blow,
            stars: tw > T.blow ? 1 - ease((tw - T.blow) / T.dark) : ease(tau / T.stars),
            state: tb < 0 ? 'sequencing' : tb < T.build ? 'assembling' : tw < 0 ? 'running' : tw < T.blow ? 'dispersing' : 'restarting',
        };
    }

    return {
        frame(g) {
            const ph = phase(g);
            g.stars = ph.stars;
            if (ph.blow >= 1) return ph.state;  // gone, and dark for a moment
            const time = g.now;
            const spin = (g.reduce ? 0 : time * 0.7) + g.spin;
            const cam = camera({
                roll: 0.16, yaw: g.reduce ? 0 : Math.sin(time * 0.23) * 0.3, tilt: -0.28, dist: 7,
                unit: Math.min(g.cols / 3, (g.rows * g.aspect) / 4.5), cx: g.cols / 2, cy: g.rows / 2,
            });

            for (let n = 0; n < points.length; n++) {
                const p = points[n];
                // building: each point swirls in from its own spot, the bottom first
                let fly = 0;
                if (ph.build < 1) {
                    const k = (ph.build - p.u * 0.62 - p.j * 0.12) / 0.3;
                    if (k <= 0) continue;
                    fly = 1 - easeOut(k);
                    if (fly > 0.3 && p.j > 0.22) continue;  // only some show far out: a trail of sparks
                }
                // blowing away: the top first, carried off to the right, thinning out
                let gone = 0;
                if (ph.blow > 0) {
                    const k = (ph.blow - (1 - p.u) * 0.45 - p.j * 0.15) / 0.4;
                    if (k >= 1) continue;
                    if (k > 0) {
                        gone = easeOut(k);
                        if (gone > 0.1 && p.j < 0.7) continue;
                    }
                }

                const u = p.u;
                const ax = axisX(u), ay = (u - 0.5) * LENGTH, az = axisZ(u);
                let x, y, z, nx, ny, nz, col;
                if (p.kind === 0) {
                    const a = angle(u, p.strand, spin);
                    const c = Math.cos(a), s = Math.sin(a);
                    x = ax + c * RADIUS; y = ay + p.v * RIBBON; z = az + s * RADIUS;
                    nx = c; ny = 0; nz = s;  // a ribbon on the cylinder faces out from the axis
                    col = STRANDS[p.strand];
                } else {
                    const a0 = angle(u, 0, spin), a1 = angle(u, 1, spin);
                    const x0 = Math.cos(a0) * RADIUS, z0 = Math.sin(a0) * RADIUS, x1 = Math.cos(a1) * RADIUS, z1 = Math.sin(a1) * RADIUS;
                    x = ax + x0 + (x1 - x0) * p.f; y = ay + p.off * 0.045; z = az + z0 + (z1 - z0) * p.f;
                    nx = 0; ny = 1; nz = 0;  // the base pairs lie flat
                    col = BASES[p.letter];
                }
                if (fly > 0) {
                    // swirl round the axis on the way in
                    const w = fly * 2.4, c = Math.cos(w), s = Math.sin(w);
                    const ox = x + p.sx * fly, oz = z + p.sz * fly;
                    x = ox * c - oz * s; z = ox * s + oz * c;
                    y += p.sy * fly - fly * 0.4;
                }
                if (gone > 0) {
                    x += gone * gone * 2.6 + p.sx * gone * 0.5 + Math.sin(p.j * 40 + gone * 6) * 0.15 * gone;
                    y += gone * 0.7 + p.sy * gone * 0.45;
                    z += p.sz * gone * 0.5;
                }

                cam.p(x, y, z);
                const px = Math.floor(cam.x), py = Math.floor(cam.y), ooz = cam.z;
                if (px < 0 || px >= g.cols || py < 0 || py >= g.rows || ooz <= g.zbuf[py * g.cols + px]) continue;
                const depth = clamp01((1 / ooz - 7 + 1.2) / 2.4);  // 0 near, 1 far

                // light: both faces of a ribbon are lit, so turn the normal towards the viewer
                cam.n(nx, ny, nz);
                let vx = cam.nx, vy = cam.ny, vz = cam.nz;
                if (vz > 0) { vx = -vx; vy = -vy; vz = -vz; }
                const d = vx * LIGHT[0] + vy * LIGHT[1] + vz * LIGHT[2];
                const lum = Math.pow(d * 0.5 + 0.5, 1.3);
                let k = 1.05 - depth * 0.45;
                let glyph;
                if (fly > 0.04) {
                    glyph = fly > 0.45 ? '.' : fly > 0.15 ? '+' : '*';
                    k *= 1.25;
                } else if (gone > 0.04) {
                    glyph = p.kind === 1 ? p.letter : gone > 0.5 ? '.' : '+';
                    k *= 1.1 - gone * 0.75;
                } else if (p.kind === 1) {
                    glyph = p.letter;
                    k *= 0.8 + 0.3 * lum;
                } else {
                    glyph = RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round((0.08 + 0.84 * lum) * (RAMP.length - 1))))];
                    k *= 0.5 + 0.7 * lum;
                }
                // a little white where the light catches a backbone
                const spec = p.kind === 0 && fly <= 0.04 && gone <= 0.04 ? Math.pow(Math.max(0, d), 14) * 0.45 : 0;
                g.put(px, py, ooz, glyph, Math.min(255, col[0] * k + 255 * spec), Math.min(255, col[1] * k + 255 * spec), Math.min(255, col[2] * k + 255 * spec));
            }
            return ph.state;
        },
    };
}
