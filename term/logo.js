// ./stole --3d: the stole.cc mark as a solid, in glowing ASCII.
//
// The mark (as in icon.svg, on its 32-unit grid): a rounded square with its top-right corner taken,
// and the piece, turned a little, floating beside the gap. Both are extruded into solids: points on
// their faces and round their sides, shaded by the light, with their outlines drawn as - | / \.
// It sways, now and then spins all the way round, and the piece bobs out in front of it.

import { camera, easeOut } from './engine.js';

const RAMP = '.:-=+*#%@';
const BODY = [228, 232, 240];
const PIECE = [255, 132, 86];  // the mark's orange, a little brighter to glow
const L = (() => { const l = [-0.45, 0.55, -0.7]; const m = Math.hypot(...l); return l.map((v) => v / m); })();
const SCALE = 1 / 12, DEPTH = 2.6;  // grid units to scene units; half the thickness, in grid units
const INTRO = 1.6;

// the name in a small pixel font, 6 rows tall (the first for t and l): # is a lit cell
const FONT = {
    s: ['....', '.###', '#...', '.##.', '...#', '###.'],
    t: ['.#..', '####', '.#..', '.#..', '.#..', '..##'],
    o: ['....', '.##.', '#..#', '#..#', '#..#', '.##.'],
    l: ['##..', '.#..', '.#..', '.#..', '.#..', '.##.'],
    e: ['....', '.##.', '#..#', '####', '#...', '.###'],
    '.': ['..', '..', '..', '..', '..', '#.'],
    c: ['....', '.###', '#...', '#...', '#...', '.###'],
};

// is a point of the grid inside the body: x 3..29, y 3..29, corners of 4 except the one that's taken
function inBody(x, y) {
    if (x < 3 || x > 29 || y < 3 || y > 29) return false;
    if (x > 15.5 && y < 16.5) return false;  // the taken corner
    const corner = (cx, cy) => (x - cx) ** 2 + (y - cy) ** 2 <= 16;
    if (x < 7 && y < 7) return corner(7, 7);
    if (x < 7 && y > 25) return corner(7, 25);
    if (x > 25 && y > 25) return corner(25, 25);
    return true;
}
// the piece, in its own frame: a 9 x 9 square with corners of 2.2, centred on 0
function inPiece(x, y) {
    if (Math.abs(x) > 4.5 || Math.abs(y) > 4.5) return false;
    const ax = Math.abs(x) - 2.3, ay = Math.abs(y) - 2.3;
    return ax <= 0 || ay <= 0 || ax * ax + ay * ay <= 2.2 * 2.2;
}

// an outline as points with outward normals: straight runs and quarter circles (angles as on screen,
// y pointing down)
function outline(parts, step) {
    const out = [];
    for (const p of parts) {
        if (p.line) {
            const [[x0, y0], [x1, y1]] = p.line;
            const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / step));
            const nx = (y1 - y0) / len, ny = -(x1 - x0) / len;  // clockwise on screen: the outside is to the left
            for (let i = 0; i < n; i++) out.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, nx, ny]);
        } else {
            const [cx, cy, r, a0, a1] = p.arc;
            const n = Math.max(2, Math.round((r * Math.abs(a1 - a0)) / step));
            for (let i = 0; i < n; i++) {
                const a = a0 + ((a1 - a0) * i) / n;
                out.push([cx + r * Math.cos(a), cy + r * Math.sin(a), Math.cos(a), Math.sin(a)]);
            }
        }
    }
    return out;
}
const Q = Math.PI / 2;
const BODY_EDGE = [
    { line: [[7, 3], [15.5, 3]] }, { line: [[15.5, 3], [15.5, 16.5]] }, { line: [[15.5, 16.5], [29, 16.5]] },
    { line: [[29, 16.5], [29, 25]] }, { arc: [25, 25, 4, 0, Q] }, { line: [[25, 29], [7, 29]] },
    { arc: [7, 25, 4, Q, 2 * Q] }, { line: [[3, 25], [3, 7]] }, { arc: [7, 7, 4, 2 * Q, 3 * Q] },
];
const PIECE_EDGE = [
    { line: [[-2.3, -4.5], [2.3, -4.5]] }, { arc: [2.3, -2.3, 2.2, 3 * Q, 4 * Q] }, { line: [[4.5, -2.3], [4.5, 2.3]] },
    { arc: [2.3, 2.3, 2.2, 0, Q] }, { line: [[2.3, 4.5], [-2.3, 4.5]] }, { arc: [-2.3, 2.3, 2.2, Q, 2 * Q] },
    { line: [[-4.5, 2.3], [-4.5, -2.3]] }, { arc: [-2.3, -2.3, 2.2, 2 * Q, 3 * Q] },
];

// a solid: both faces sampled on a grid, and the sides round the outline, in layers
function solid(inside, x0, x1, edge, step) {
    const pts = [];
    for (let y = x0; y <= x1; y += step) {
        for (let x = x0; x <= x1; x += step) {
            if (!inside(x, y)) continue;
            pts.push([x, y, -DEPTH, 0, 0, -1], [x, y, DEPTH, 0, 0, 1]);
        }
    }
    const layers = Math.round((2 * DEPTH) / (step * 0.9));
    for (const [x, y, nx, ny] of outline(edge, step * 0.7)) {
        for (let k = 0; k <= layers; k++) pts.push([x, y, -DEPTH + (2 * DEPTH * k) / layers, nx, ny, 0]);
    }
    return pts;
}

export function create({ rng }) {
    const R = rng(32);
    const body = solid(inBody, 3, 29, BODY_EDGE, 0.42).map((p) => ({ p, piece: false }));
    const piece = solid(inPiece, -4.5, 4.5, PIECE_EDGE, 0.42).map((p) => ({ p, piece: true }));
    const all = body.concat(piece);
    // where each point flies in from: out to the sides and behind, in a swirl
    for (const q of all) {
        const a = R() * Math.PI * 2, r = 1.2 + R() * 2;
        q.sx = Math.cos(a) * r; q.sy = (R() * 2 - 1) * 1.2; q.sz = Math.sin(a) * r; q.j = R();
    }

    return {
        frame(g) {
            const t = g.reduce ? 6 : g.t;
            g.stars = 0.75;
            // now and then it spins all the way round, quickly, settling back into its sway
            const every = 9, k = (t - 3) % every;
            const flourish = t > 3 && k < 1.5 ? Math.PI * 2 * easeOut(k / 1.5) : 0;
            const unit = Math.min(g.cols / 3.1, (g.rows * g.aspect) / 3.8), cy = g.rows * 0.42;
            const cam = camera({
                roll: 0.05 * Math.sin(t * 0.4),
                yaw: 0.5 * Math.sin(t * 0.7) + flourish + g.spin,
                tilt: -0.2 + 0.08 * Math.sin(t * 0.5),
                dist: 6, unit, cx: g.cols / 2, cy,
            });
            // the piece: where it sits in the mark, turned, bobbing out in front and rocking
            const pa = (14 * Math.PI) / 180 + 0.1 * Math.sin(t * 0.9);
            const pc = Math.cos(pa), ps = Math.sin(pa);
            const rock = 0.45 * Math.sin(t * 1.1), rc = Math.cos(rock), rs = Math.sin(rock);
            const lift = -0.16 - 0.06 * Math.sin(t * 1.6);
            const intro = g.reduce ? 1 : t / INTRO;

            for (const q of all) {
                let [x, y, z, nx, ny, nz] = q.p;
                if (q.piece) {
                    // turn in the plane of the mark, rock round its own vertical, then into place
                    [x, y] = [x * pc - y * ps, x * ps + y * pc];
                    [nx, ny] = [nx * pc - ny * ps, nx * ps + ny * pc];
                    [x, z] = [x * rc + z * rs, -x * rs + z * rc];
                    [nx, nz] = [nx * rc + nz * rs, -nx * rs + nz * rc];
                    x = (x + 24 - 16) * SCALE; y = -(y + 8 - 16) * SCALE; z = z * SCALE + lift;
                } else {
                    x = (x - 16) * SCALE; y = -(y - 16) * SCALE; z *= SCALE;
                }
                ny = -ny;  // the grid's y points down, the scene's up
                let fly = 0;
                if (intro < 1) {
                    // in from the swirl, left to right, the piece last
                    const p = (intro - ((x + 1.2) / 2.4) * 0.45 - q.j * 0.15 - (q.piece ? 0.2 : 0)) / 0.3;
                    if (p <= 0) continue;
                    fly = 1 - easeOut(p);
                    if (fly > 0.3 && q.j > 0.25) continue;
                    const w = fly * 2.2, c = Math.cos(w), s = Math.sin(w);
                    const ox = x + q.sx * fly, oz = z + q.sz * fly;
                    x = ox * c - oz * s; z = ox * s + oz * c; y += q.sy * fly;
                }
                cam.p(x, y, z);
                if (cam.x < 0 || cam.x >= g.cols || cam.y < 0 || cam.y >= g.rows) continue;
                const col = q.piece ? PIECE : BODY;
                if (fly > 0.04) {
                    g.put(cam.x, cam.y, cam.z, fly < 0.25 ? '#%&$@!?<>{}'[(q.j * 97 + t * 30) % 11 | 0] : '*', col[0], col[1], col[2]);
                    continue;
                }
                cam.n(nx, ny, nz);
                let vx = cam.nx, vy = cam.ny, vz = cam.nz;
                if (vz > 0) { vx = -vx; vy = -vy; vz = -vz; }
                const d = vx * L[0] + vy * L[1] + vz * L[2];
                const lum = (d * 0.5 + 0.5) ** 1.4;
                const kk = 0.42 + 0.6 * lum, spec = Math.max(0, d) ** 16 * 0.3;
                // the faces are engraved with fine diagonal lines; the sides are shaded solid
                const face = Math.abs(q.p[5]) > 0.5, cx = cam.x | 0, cy_ = cam.y | 0;
                const ch = face && (cx + cy_ * 2) % 4 !== 0 ? ((cx + cy_ * 2) % 4 === 2 ? '/' : '.')
                    : RAMP[Math.max(1, Math.min(RAMP.length - 2, Math.round((0.2 + 0.8 * lum) * (RAMP.length - 1))))];
                g.put(cam.x, cam.y, cam.z, ch, Math.min(255, col[0] * kk + 255 * spec), Math.min(255, col[1] * kk + 255 * spec), Math.min(255, col[2] * kk + 255 * spec), lum);
            }
            g.edges(0.04);

            // the name under it in the pixel font, typed out letter by letter once it's there
            const name = 'stole.cc';
            const shown = g.reduce ? name.length : Math.floor((t - INTRO) / 0.09);
            const width = [...name].reduce((w, ch) => w + FONT[ch][0].length + 1, -1);
            const ty = Math.min(g.rows - 7, Math.round(cy + (1.15 * unit) / g.aspect + 3));
            let tx = Math.floor(g.cols / 2 - width / 2);
            for (let i = 0; i < name.length; i++) {
                const glyph = FONT[name[i]];
                if (i < shown) {
                    const c = i === 5 ? PIECE : i > 5 ? [140, 164, 190] : BODY;
                    glyph.forEach((row, r) => [...row].forEach((on, k) => { if (on === '#') g.set(tx + k, ty + r, '#', ...c); }));
                } else if (i === shown && Math.floor(t * 2.5) % 2 === 0) {
                    for (let k = 0; k < 3; k++) g.set(tx + k, ty + 5, '_', ...BODY);  // the cursor, where the next letter goes
                }
                tx += glyph[0].length + 1;
            }
            return g.reduce ? 'still' : intro < 1 ? 'assembling' : 'running';
        },
    };
}
