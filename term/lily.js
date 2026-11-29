// ./lily --burn: a fire lily opening, in a red-to-orange fire gradient, in glowing ASCII.
//
// Every frame the flower is a cloud of points on its surfaces (six tepals, stamens, pistil, stem
// and leaves), each with a normal and a colour. How open it is shapes the tepals: from a closed
// bud to wide open with the tips curled back. As it opens it gives off embers; its outline and
// the edges where one tepal lies over another are drawn as - | / \, and its brightest parts spell
// "let it burn". Each round it assembles from glowing bits, opens, burns a while, goes up in
// embers, and grows again.

import { camera, clamp01, ease } from './engine.js';

const RAMP = ' .:-=+*#%@';
const MSG = 'let it burn ';
const GLITCH = '#%&$@!?/\\<>{}[]=+*';
const L = (() => { const l = [-0.4, 0.65, -0.65]; const m = Math.hypot(...l); return l.map((v) => v / m); })();

// the timeline of a round, in seconds
const INTRO = 2.4, BUD = 0.8, OPEN = 8, HOLD = 12, OUTRO = 2, PAUSE = 0.7;
const ROUND = INTRO + BUD + OPEN + HOLD + OUTRO + PAUSE;
const Y_LOW = -1.6, Y_HIGH = 1.5;  // the flower's height, for appearing and going in order

// colours: a fire gradient, then the green parts
function gradient(stops, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
        const x = i / (n - 1);
        for (let s = 0; s < stops.length - 1; s++) {
            const [a, ca] = stops[s], [b, cb] = stops[s + 1];
            if (x >= a && x <= b) {
                const k = (x - a) / (b - a);
                out.push(ca.map((v, j) => Math.round(v + (cb[j] - v) * k)));
                break;
            }
        }
    }
    return out;
}
const FIRE = gradient([
    [0, [170, 0, 10]],      // embers
    [0.25, [245, 16, 12]],  // red
    [0.5, [255, 62, 0]],    // red-orange
    [0.72, [255, 128, 0]],  // orange
    [0.88, [255, 182, 16]], // amber
    [1, [255, 232, 110]],   // the hot heart
], 256);
const PAL = [...FIRE, [46, 128, 44], [34, 96, 34], [60, 150, 52], [104, 190, 74], [150, 24, 0]];
const STEM = 256, STEM_LOW = 257, LEAF = 258, LEAF_EDGE = 259, ANTHER = 260;

function norm(x, y, z) { const m = Math.hypot(x, y, z) || 1; return [x / m, y / m, z / m]; }

export function create({ rng }) {
    const R = rng(7);
    const detail = 0.75;
    const nu = Math.round(96 * detail), nv = Math.round(36 * detail);

    // all the points of a frame go in one buffer: x y z nx ny nz colour
    let buf = new Float32Array(7 * 20000), n = 0;
    const push = (x, y, z, nx, ny, nz, c) => {
        if (n * 7 + 7 > buf.length) { const b = new Float32Array(buf.length * 2); b.set(buf); buf = b; }
        const o = n * 7;
        buf[o] = x; buf[o + 1] = y; buf[o + 2] = z; buf[o + 3] = nx; buf[o + 4] = ny; buf[o + 5] = nz; buf[o + 6] = c;
        n++;
    };

    // where each tepal is freckled, fixed so the spots don't flicker
    const freckles = Array.from({ length: 6 }, () => Array.from({ length: nu + 1 }, (_, a) => Array.from({ length: nv + 1 },
        (_, b) => a / nu > 0.16 && a / nu < 0.6 && Math.abs(-1 + (2 * b) / nv) < 0.7 && R() < 0.06)));
    const sphere = [];
    while (sphere.length < Math.round(90 * detail)) {
        const x = R() * 2 - 1, y = R() * 2 - 1, z = R() * 2 - 1, m = x * x + y * y + z * z;
        if (m > 0.05 && m <= 1) { const s = Math.sqrt(m); sphere.push([x / s, y / s, z / s]); }
    }

    // a thin tube along path(t): filaments, the pistil, the stem
    function tube(path, radius, colour, nAlong, nRound) {
        for (let i = 0; i <= nAlong; i++) {
            const t = i / nAlong;
            const p = path(t), q = path(Math.min(1, t + 0.01)), o = path(Math.max(0, t - 0.01));
            const [dx, dy, dz] = norm(q[0] - o[0], q[1] - o[1], q[2] - o[2]);
            const [rx, ry, rz] = Math.abs(dz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
            const [ax, ay, az] = norm(dy * rz - dz * ry, dz * rx - dx * rz, dx * ry - dy * rx);
            const bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax;
            const col = typeof colour === 'function' ? colour(t) : colour;
            for (let j = 0; j < nRound; j++) {
                const w = (2 * Math.PI * j) / nRound, cw = Math.cos(w), sw = Math.sin(w);
                const nx = ax * cw + bx * sw, ny = ay * cw + by * sw, nz = az * cw + bz * sw;
                push(p[0] + nx * radius, p[1] + ny * radius, p[2] + nz * radius, nx, ny, nz, col);
            }
        }
    }

    // one tepal, opn from 0 (bud) to 1 (open)
    function tepal(phi, inner, opn, fr) {
        const rx = Math.cos(phi), rz = Math.sin(phi), sx = -rz, sz = rx;
        const length = inner ? 1.42 : 1.32, wmax = inner ? 0.36 : 0.29;
        const cupk = 0.4 + 0.75 * (1 - opn);  // a bud's tepals wrap round each other
        const ruffle = 0.018 * opn;
        const step = length / nu;
        let r = 0.04, y = 0;
        for (let a = 0; a <= nu; a++) {
            const u = a / nu;
            // the angle of the tepal's line from the horizontal: a bud's leans in at the tips; an
            // open one leaves steeply, bends out and curls down
            const angBud = ((84 + 32 * u * u) * Math.PI) / 180;
            const angOpen = ((65 - 135 * u ** 1.25) * Math.PI) / 180;
            const ang = angBud + (angOpen - angBud) * opn;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            if (a) {
                const w = wmax * Math.sin(Math.PI * Math.min(u, 0.999) ** 0.72) ** 0.8;
                const nr = -sa, ny = ca;                    // the tepal's own "up"
                const tx = rx * ca, ty = sa, tz = rz * ca;  // along it
                const heat = 0.98 - 0.72 * u ** 0.9;
                const row = fr[a];
                for (let b = 0; b <= nv; b++) {
                    const v = -1 + (2 * b) / nv;
                    const cup = cupk * w * v * v + ruffle * Math.sin(u * 26) * v ** 4;
                    const rad = r + nr * cup;
                    const k = 2 * cupk * w * v;
                    const ax = sx * w + rx * nr * k, ay = ny * k, az = sz * w + rz * nr * k;
                    const [nx, ny_, nz] = norm(ty * az - tz * ay, tz * ax - tx * az, tx * ay - ty * ax);
                    const h = heat + 0.12 * Math.abs(v);
                    push(rx * rad + sx * v * w, y + ny * cup, rz * rad + sz * v * w, nx, ny_, nz, row[b] ? 18 : Math.floor(Math.min(1, h) * 255));
                }
            }
            r += ca * step;
            y += sa * step;
        }
    }

    // the stem and leaves don't change: built once, copied in each frame
    const stem = (t) => [0.05 * Math.sin(t * 2.2), -0.02 - 1.55 * t, 0.03 * t];
    tube(stem, 0.06, (t) => (t < 0.55 ? STEM : STEM_LOW), Math.round(80 * detail), 10);
    const leafPoint = (yy, ang, length, u, v) => {
        const dx = Math.cos(ang), dz = Math.sin(ang), sx = -dz, sz = dx;
        const w = 0.12 * Math.sin(Math.PI * u ** 0.8), r = length * u;
        return [dx * r + sx * v * w, yy + 0.75 * u - 0.85 * u * u + 0.35 * w * Math.abs(v), dz * r + sz * v * w];
    };
    for (const [yy, ang, length] of [[-0.8, 0.5, 0.95], [-1.15, 3.5, 0.85]]) {
        const na = Math.round(60 * detail), nb = Math.round(12 * detail);
        for (let a = 1; a <= na; a++) {
            const u = a / na;
            for (let b = 0; b <= nb; b++) {
                const v = -1 + (2 * b) / nb;
                const p = leafPoint(yy, ang, length, u, v);
                const pu = leafPoint(yy, ang, length, Math.min(1, u + 0.01), v);
                const pv = leafPoint(yy, ang, length, u, v < 1 ? v + 0.02 : v - 0.02);
                const ux = pu[0] - p[0], uy = pu[1] - p[1], uz = pu[2] - p[2], vx = pv[0] - p[0], vy = pv[1] - p[1], vz = pv[2] - p[2];
                const [nx, ny, nz] = norm(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
                push(p[0], p[1], p[2], nx, ny, nz, Math.abs(v) > 0.6 ? LEAF_EDGE : LEAF);
            }
        }
    }
    const staticCount = n;
    const staticPts = buf.slice(0, n * 7);

    let emitters = [];
    function build(opn, t) {
        n = 0;
        buf.set(staticPts);
        n = staticCount;
        emitters = [];
        for (let i = 0; i < 6; i++) {
            const inner = i % 2 === 0;
            // the outer three open a little ahead of the inner three; once open it breathes a little
            let o = ease((opn - (inner ? 0.08 : 0)) / 0.92);
            o *= 1 - 0.025 * (1 + Math.sin(t * 0.8 + i)) * o;
            tepal((i * Math.PI) / 3 + 0.12, inner, o, freckles[i]);
            const e = (n - Math.floor(nv / 2) - 1) * 7;  // the middle of its tip
            emitters.push([buf[e], buf[e + 1], buf[e + 2]]);
        }
        // stamens and pistil: tucked in the bud, reaching out as it opens
        const spread = 0.15 + 0.85 * ease(opn), rise = 0.6 + 0.4 * ease(opn);
        for (let j = 0; j < 6; j++) {
            const phi = (j * Math.PI) / 3 + 0.12 + Math.PI / 6;
            const dx = Math.cos(phi), dz = Math.sin(phi);
            const filament = (s) => [dx * 0.7 * s * spread, 0.05 + (1.15 * s - 0.55 * s * s * spread) * rise, dz * 0.7 * s * spread];
            tube(filament, 0.016, (s) => Math.floor(170 + 70 * s), Math.round(34 * detail), 5);
            const tip = filament(1);
            emitters.push(tip);
            const ax = -dz * 0.13, az = dx * 0.13;
            for (const [x, y, z] of sphere) push(tip[0] + ax * x + dx * 0.045 * z, tip[1] + 0.03 + 0.045 * y, tip[2] + az * x + dz * 0.045 * z, x, y, z, ANTHER);
        }
        const pistil = (s) => [0.1 * s * spread, 0.05 + (1.2 * s - 0.25 * s * s) * rise, 0.06 * s * spread];
        tube(pistil, 0.022, (s) => Math.floor(200 + 40 * s), Math.round(40 * detail), 6);
        const top = pistil(1);
        for (let k = 0; k < 3; k++) {
            const a = (k * 2 * Math.PI) / 3;
            const cx = top[0] + 0.045 * Math.cos(a), cy = top[1] + 0.02, cz = top[2] + 0.045 * Math.sin(a);
            for (let i = 0; i < sphere.length; i += 3) {
                const [x, y, z] = sphere[i];
                push(cx + 0.05 * x, cy + 0.04 * y, cz + 0.05 * z, x, y, z, 250);
            }
        }
    }

    // per point: where it flies from as the flower appears, and to as it goes
    build(0, 0);
    const N = n;
    const spreadDir = new Float32Array(N * 4);
    const gauss = () => Math.sqrt(-2 * Math.log(R() || 1e-9)) * Math.cos(2 * Math.PI * R());
    for (let i = 0; i < N; i++) {
        const [x, y, z] = norm(gauss(), gauss(), gauss());
        const s = 0.5 + R() * 1.1;
        spreadDir.set([x * s, Math.abs(y) * s * 0.6 + 0.25, z * s, R()], i * 4);
    }

    // embers: puffed out as it opens, rising off it once open; each slows in the air, drifts up and
    // cools from yellow through orange to red
    const parts = [];
    const emit = (o, count, speed = 0.9, up = 0.4, heat = 1, life = [1.2, 2.6]) => {
        for (let c = 0; c < count && parts.length < 600; c++) {
            const a = R() * 2 * Math.PI, e = -0.3 + R() * 1.3, sp = speed * (0.35 + R() * 0.65);
            parts.push({ x: o[0], y: o[1], z: o[2], vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp + up, vz: Math.sin(a) * Math.cos(e) * sp, age: 0, life: life[0] + R() * (life[1] - life[0]), heat: heat * (0.8 + R() * 0.2) });
        }
    };
    let prevOpn = 0, burst = false, round = -1;

    return {
        frame(g) {
            const t = g.now;
            let opn = 1, intro = null, outro = null, state = 'still';
            if (!g.reduce) {
                const r = Math.floor(g.t / ROUND), e = g.t % ROUND;
                if (r !== round) { round = r; burst = false; prevOpn = 0; }
                if (e < INTRO) { opn = 0; intro = e / INTRO + 0.02; state = 'igniting'; }
                else if (e < INTRO + BUD + OPEN) { opn = ease((e - INTRO - BUD) / OPEN); state = 'blooming'; }
                else if (e < INTRO + BUD + OPEN + HOLD) { opn = 1; state = 'burning'; }
                else if (e < ROUND - PAUSE) { opn = 1; outro = (e - INTRO - BUD - OPEN - HOLD) / OUTRO; state = 'burning out'; }
                else { outro = 2; state = 'restarting'; }
            }
            build(opn, t);

            // as it opens it puffs out glowing bits, more the faster it's opening right now
            const dt = g.dt;
            if (!g.reduce) {
                const grow = opn - prevOpn;
                if (outro === null && grow > 0) {
                    const k = Math.floor(grow * 600 + R());
                    for (let i = 0; i < k; i++) emit(emitters[Math.floor(R() * emitters.length)], 1, 0.8, 0.3);
                }
                if (opn > 0.995 && !burst && outro === null) {  // wide open: one last puff from its heart
                    burst = true;
                    for (const e of emitters.slice(6)) emit(e, 10, 1.3, 0.5);
                }
                if (opn > 0.35 && outro === null && R() < dt * 9) emit(emitters[Math.floor(R() * emitters.length)], 1, 0.25, 0.45, 0.9, [2, 4]);
                if (outro !== null && outro < 1) for (let i = 0; i < Math.floor(dt * 90 + R()); i++) emit(emitters[Math.floor(R() * emitters.length)], 1, 1.1, 0.6, 0.85);
                if (outro === null) prevOpn = opn;
                const drag = 0.25 ** dt;
                for (let i = parts.length - 1; i >= 0; i--) {
                    const p = parts[i];
                    p.age += dt;
                    if (p.age >= p.life) { parts.splice(i, 1); continue; }
                    p.vx *= drag; p.vz *= drag;
                    p.vy = p.vy * drag + 0.35 * dt;  // warm air: they drift upwards
                    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
                }
            }

            const cam = camera({
                roll: 0.04 * Math.sin(t * 0.8),
                yaw: (g.reduce ? 0.6 : t * 0.42) + g.spin,
                tilt: -0.45 + 0.07 * Math.sin(t * 0.45),
                dist: 6,
                unit: Math.min(g.cols / 3, (g.rows * g.aspect) / 3.3),
                cx: g.cols / 2,
                cy: g.rows * (0.42 + 0.2 * (1 - opn)),
            });
            const phase = intro ?? outro;
            const span = Y_HIGH - Y_LOW;
            const shimmer = t * 5;

            if (outro === null || outro < 1) {
                for (let i = 0; i < n; i++) {
                    const o = i * 7;
                    let x = buf[o], y = buf[o + 1], z = buf[o + 2];
                    let flying = 0;
                    if (phase !== null) {
                        const h = (y - Y_LOW) / span;
                        const sx = spreadDir[i * 4], sy = spreadDir[i * 4 + 1], sz = spreadDir[i * 4 + 2], jit = spreadDir[i * 4 + 3];
                        if (intro !== null) {
                            // bottom first, spiralling in: each bit circles the stem as it comes into place
                            const p = (phase - (h * 0.55 + jit * 0.1)) / 0.3;
                            if (p <= 0) continue;
                            flying = 1 - ease(p);
                            if (flying > 0.3 && jit > 0.3) continue;  // far out, only some show: a trail, not a cloud
                            const ang = flying * (2.6 + jit), grow = 1 + flying * 0.8, ca = Math.cos(ang), sa = Math.sin(ang);
                            [x, z] = [(x * ca - z * sa) * grow, (x * sa + z * ca) * grow];
                            y -= flying * 0.9;
                        } else {
                            // top first, spiralling up and away like smoke; a hot edge burns down through
                            // it, nearly all go out as they let go, and a few drift off as sparks
                            const p = (phase - ((1 - h) * 0.55 + jit * 0.12)) / 0.35;
                            if (p >= 1) continue;
                            if (p > 0) {
                                flying = ease(p);
                                if (flying > 0.85 || (flying > 0.1 && jit < 0.97)) continue;
                                const ang = -flying * (1.8 + 2.4 * jit), grow = 1 + flying * (0.25 + 0.4 * jit), ca = Math.cos(ang), sa = Math.sin(ang);
                                [x, z] = [(x * ca - z * sa) * grow, (x * sa + z * ca) * grow];
                                x += sx * flying * 0.7; y += flying * 0.9 + sy * flying * 1.6; z += sz * flying * 0.7;
                            }
                        }
                    }
                    cam.p(x, y, z);
                    const px = Math.floor(cam.x), py = Math.floor(cam.y);
                    if (px < 0 || px >= g.cols || py < 0 || py >= g.rows || cam.z <= g.zbuf[py * g.cols + px]) continue;
                    if (flying > 0.04) {
                        let ch, heat;
                        if (intro !== null) {
                            // arriving: a glowing bit, and a flicker of glitch characters as it lands
                            heat = 1 - flying * 0.55;
                            ch = flying < 0.22 ? GLITCH[(i + Math.floor(t * 30)) % GLITCH.length] : heat > 0.7 ? '*' : '+';
                        } else {
                            // leaving: it flies off as a letter of the message, cooling as it goes
                            heat = (1 - flying) * 0.9;
                            ch = MSG[i % (MSG.length - 1)].replace(' ', '.');
                        }
                        const c = FIRE[Math.floor(255 * clamp01(heat))];
                        g.put(px, py, cam.z, ch, c[0], c[1], c[2]);
                        continue;
                    }
                    cam.n(buf[o + 3], buf[o + 4], buf[o + 5]);
                    let nx = cam.nx, ny = cam.ny, nz = cam.nz;
                    if (nz > 0) { nx = -nx; ny = -ny; nz = -nz; }  // seen from either side: face the viewer
                    const d = nx * L[0] + ny * L[1] + nz * L[2];
                    const lum = (d * 0.5 + 0.5) ** 1.5;  // wrapped light: nothing goes flat on the shadow side
                    const ch = RAMP[Math.max(2, Math.min(9, Math.floor((0.34 + 0.66 * lum) * 9 + 0.5)))];
                    let c = buf[o + 6];
                    if (c < 256) c = Math.max(0, Math.min(255, c + Math.floor(14 * Math.sin(shimmer - c * 0.06 + (cam.x / g.cols) * 6))));  // a flicker running outwards
                    const [r, gg, b] = PAL[c | 0];
                    const k = 0.72 + 0.45 * lum, spec = Math.max(0, d) ** 14 * 0.4;
                    g.put(px, py, cam.z, ch, Math.min(255, r * k + 255 * spec), Math.min(255, gg * k + 220 * spec), Math.min(255, b * k + 160 * spec), lum);
                }
            }

            for (const p of parts) {
                cam.p(p.x, p.y, p.z);
                const h = p.heat * (1 - p.age / p.life) * (0.8 + 0.2 * Math.sin(t * 11 + p.age * 7));
                const c = FIRE[Math.max(0, Math.floor(255 * clamp01(h)))];
                g.put(cam.x, cam.y, cam.z, h > 0.6 ? '*' : h > 0.35 ? '+' : '.', c[0], c[1], c[2]);
            }

            // its outline and overlaps as lines, and the brightest parts spell the message
            g.edges(0.05);
            const { cols, rows, lit, edge, glyph } = g;
            for (let i = 0; i < cols * rows; i++) {
                if (lit[i] > 0.86 && !edge[i]) glyph[i] = MSG[((i % cols) + ((i / cols) | 0) * 5) % MSG.length];
            }
            return state;
        },
    };
}
