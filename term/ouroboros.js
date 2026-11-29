// ./ouroboros --loop: a snake in a ring, chasing its own tail, in glowing ASCII.
//
// The ring stands over a glossy floor. Its body is a tube round the ring, thickest in the middle
// and thinning to the tail, slithering in waves; its back is emerald with a gold zigzag, its sides
// are covered in diamond scales (each one domed, catching the light), its belly in cream scutes,
// and its outline shimmers teal to violet. The head (an upper skull and a jaw that drops open, with
// eyes, nostrils, fangs and a flicking forked tongue) creeps up on the tail, lunges, snaps, and
// misses: the tail flicks away, and it starts again. The floor under it is lit in a pool, with the
// ring's real shadow in it (from a shadow map) and a faint reflection of the ring.

import { camera, clamp01, ease, easeOut, lighting, mix, norm3 } from './engine.js';

const TAU = Math.PI * 2;
const RAMP = '.:-=+*#%@';
const L = lighting([-0.4, 0.65, -0.65], 30);
const RING = 1.05;          // the ring's radius
const FLOOR = -1.55;        // where the floor is
const SUN = norm3(-0.35, 1, -0.3);  // towards the light, for the shadow
const CHASE = 4.4;          // one try at the tail, in seconds
const COIL = 2;             // coiling into the ring at the start

const hash = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

// the body's thickness along it: s = 0 at the nose, 1 at the tip of the tail
const radius = (s) => 0.012 + 0.135 * Math.pow(1 - clamp01((s - 0.5) / 0.5), 0.85) * (s < 0.06 ? 0.8 + 0.2 * (s / 0.06) : 1);

export function create() {
    let buf = new Float32Array(16 * 26000), n = 0;
    const SH = 110, SHE = 2.8;  // the shadow map: cells across, and how far it reaches from the middle
    const shadow = new Uint8Array(SH * SH);
    // the floor's points, laid out once: x, z, on a grid line, how lit the pool is there, shadow cell
    const floorList = [], ditherList = [];
    for (let fz = -2.6; fz <= 2.6; fz += 0.056) {
        for (let fx = -2.6; fx <= 2.6; fx += 0.056) {
            const r2 = (fx * fx + fz * fz) / 6.2;
            if (r2 > 1) continue;
            const grid = Math.abs(fx / 0.42 - Math.round(fx / 0.42)) < 0.07 || Math.abs(fz / 0.42 - Math.round(fz / 0.42)) < 0.07;
            floorList.push(fx, fz, grid ? 1 : 0, (1 - r2) ** 1.5, Math.floor(((fx + SHE) / (2 * SHE)) * SH), Math.floor(((fz + SHE) / (2 * SHE)) * SH));
            ditherList.push(hash(Math.round(fx * 97) * 31 + Math.round(fz * 89)));
        }
    }
    const floor = Float32Array.from(floorList), floorDither = Float32Array.from(ditherList);

    return {
        frame(g) {
            const t = g.reduce ? 3 : g.t, time = g.reduce ? 3 : g.now;
            g.stars = 0.25;

            // ---- the chase: creep up, lunge, snap, the tail flicks away ----
            const coil = g.reduce ? 1 : easeOut(t / COIL);
            const c = Math.max(0, t - COIL) % CHASE;
            let gap, jaw, state;  // gap: the angle from the head's neck to the tail tip; the head itself takes about 0.3
            if (c < 2.5) { const k = ease(c / 2.5); gap = 0.95 - 0.38 * k; jaw = 0.05 + 0.4 * k; state = 'chasing'; }
            else if (c < 2.8) { const k = easeOut((c - 2.5) / 0.3); gap = 0.57 - 0.21 * k; jaw = 0.45 + 0.35 * k; state = 'lunging'; }
            else if (c < 2.95) { const k = (c - 2.8) / 0.15; gap = 0.36 + 0.06 * k; jaw = 0.8 * (1 - k) + 0.02; state = 'snap!'; }
            else { const k = ease((c - 2.95) / (CHASE - 2.95)); gap = 0.42 + 0.53 * k; jaw = 0.02; state = 'missed'; }
            if (t < COIL) state = 'coiling';
            const flick = c > 2.8 && c < 3.5 ? Math.sin(((c - 2.8) / 0.7) * Math.PI) : 0;  // the tail getting away
            const tongue = c > 3.3 && c < 4.1 ? Math.sin(((c - 3.3) / 0.8) * Math.PI) : 0;
            const psi = time * 0.32;  // round and round it goes

            // ---- the ring in the world: turning to show itself, bobbing over the floor ----
            const ry = 0.55 * Math.sin(time * 0.17) + 0.25, rx = 0.12 * Math.sin(time * 0.23);
            const cy_ = Math.cos(ry), sy_ = Math.sin(ry), cx_ = Math.cos(rx), sx_ = Math.sin(rx);
            const lift = 0.05 * Math.sin(time * 0.9);
            let X = 0, Y = 0, Z = 0;
            const place = (x, y, z, dir) => {
                [y, z] = [y * cx_ - z * sx_, y * sx_ + z * cx_];
                [x, z] = [x * cy_ + z * sy_, -x * sy_ + z * cy_];
                X = x; Y = y + (dir ? 0 : lift); Z = z;
            };

            // ---- build the snake's points: position, normal, colour, glow, gloss ----
            n = 0;
            const push = (x, y, z, nx, ny, nz, r, gg, b, er, eg, eb, gloss, id) => {
                if (n * 16 + 16 > buf.length) { const nb = new Float32Array(buf.length * 2); nb.set(buf); buf = nb; }
                place(x, y, z, false);
                const o = n * 16;
                buf[o] = X; buf[o + 1] = Y; buf[o + 2] = Z;
                place(nx, ny, nz, true);
                buf[o + 3] = X; buf[o + 4] = Y; buf[o + 5] = Z;
                buf[o + 6] = r; buf[o + 7] = gg; buf[o + 8] = b; buf[o + 9] = er; buf[o + 10] = eg; buf[o + 11] = eb;
                buf[o + 12] = gloss; buf[o + 13] = id;
                n++;
            };
            // the centre line: round the ring, waving in and out as it slithers
            const span = TAU - gap;
            const centre = (s) => {
                const th = psi - s * span;
                const env = Math.sin(Math.PI * clamp01(s * 1.1));
                const tailWhip = flick * clamp01((s - 0.82) / 0.18) ** 2;
                const dr = 0.012 * Math.sin(s * 19 - time * 4.2) * env + 0.1 * tailWhip * Math.sin(time * 30);
                const dz = 0.035 * Math.sin(s * 13 - time * 3.1 + 1) * env + 0.18 * tailWhip;
                const rr = RING + dr;
                return [rr * Math.cos(th), rr * Math.sin(th), dz];
            };
            const NS = 520;
            const shown = coil;  // while it coils, only the front of it is there
            let headF = null;
            for (let i = 0; i <= NS; i++) {
                const s = i / NS;
                if (s > shown) break;
                const p = centre(s), q = centre(Math.min(1, s + 0.002)), o = centre(Math.max(0, s - 0.002));
                const T = norm3(q[0] - o[0], q[1] - o[1], q[2] - o[2]);
                // outwards from the ring's middle, square to the body: its back
                let Nn = [p[0], p[1], 0];
                const d = Nn[0] * T[0] + Nn[1] * T[1];
                Nn = norm3(Nn[0] - T[0] * d, Nn[1] - T[1] * d, -T[2] * d);
                const B = [T[1] * Nn[2] - T[2] * Nn[1], T[2] * Nn[0] - T[0] * Nn[2], T[0] * Nn[1] - T[1] * Nn[0]];
                if (i === 0) headF = { p, T, N: Nn, B };
                if (s < 0.008) continue;  // the head is built on its own
                const r = radius(s);
                const around = Math.max(10, Math.round(26 * Math.min(1, r / 0.1)));
                for (let j = 0; j < around; j++) {
                    const a = (j / around) * TAU, ca = Math.cos(a), sa = Math.sin(a);
                    const nx = Nn[0] * ca + B[0] * sa, ny = Nn[1] * ca + B[1] * sa, nz = Nn[2] * ca + B[2] * sa;
                    const x = p[0] + nx * r, y = p[1] + ny * r, z = p[2] + nz * r;
                    let col, gloss = 1;
                    if (ca < -0.45) {
                        // the belly: cream scutes across it
                        const line = ((s * 150) % 1) < 0.14;
                        col = line ? [120, 105, 70] : [228, 210, 150];
                        gloss = 0.5;
                    } else {
                        // diamond scales: on a grid turned 45 degrees, domed in the middle, dark between
                        const u = s * 190, v = (a / TAU) * 26;
                        const fp = (u + v) % 1, fq = (((u - v) % 1) + 1) % 1;
                        const e = Math.min(fp, 1 - fp, fq, 1 - fq);
                        const zig = Math.abs(((s * 46) % 1) - 0.5) * 2;
                        const stripe = ca > 0.55 && Math.abs(sa - (zig - 0.5) * 0.7) < 0.2;
                        const base = stripe ? [236, 192, 62] : mix([12, 72, 44], [34, 168, 92], clamp01(ca * 0.8 + 0.4));
                        const dome = 0.6 + 0.8 * e;
                        col = e < 0.07 ? [6, 26, 16] : [base[0] * dome, base[1] * dome, base[2] * dome];
                        gloss = e < 0.07 ? 0.2 : 0.6 + e * 1.6;
                    }
                    push(x, y, z, nx, ny, nz, col[0], col[1], col[2], 0, 0, 0, gloss, s);
                }
            }

            // ---- the head: skull, jaw, eyes, nostrils, fangs, tongue ----
            if (headF) {
                const { p: hp, T: ht, N: hn, B: hb } = headF;
                const F = [-ht[0], -ht[1], -ht[2]];  // forwards, towards the tail
                const base = [hp[0] - F[0] * 0.04, hp[1] - F[1] * 0.04, hp[2] - F[2] * 0.04];
                const P = (f, sd, up) => [base[0] + F[0] * f + hb[0] * sd + hn[0] * up, base[1] + F[1] * f + hb[1] * sd + hn[1] * up, base[2] + F[2] * f + hb[2] * sd + hn[2] * up];
                const D = (f, sd, up) => [F[0] * f + hb[0] * sd + hn[0] * up, F[1] * f + hb[1] * sd + hn[1] * up, F[2] * f + hb[2] * sd + hn[2] * up];
                const LEN = 0.4, hinge = 0.07;
                const width = (f) => 0.04 + 0.15 * Math.pow(Math.max(0, 1 - (Math.abs(f - 0.11) / 0.25) ** 2.2), 0.5);
                const tall = (f) => 0.03 + 0.1 * Math.pow(Math.max(0, 1 - (Math.abs(f - 0.1) / 0.26) ** 2.5), 0.5);
                const ja = jaw, cj = Math.cos(ja), sj = Math.sin(ja);
                const NF = 44, NA = 30;
                for (let i = 0; i <= NF; i++) {
                    const f = (i / NF) * LEN;
                    const w = width(f), h = tall(f);
                    for (let j = 0; j <= NA; j++) {
                        const a = (j / NA) * Math.PI;  // a half round: the top of the skull, then the jaw
                        const ca = Math.cos(a), sa = Math.sin(a);
                        // the skull: plates on top, scaled at the sides
                        const plate = ((f * 34) % 1) < 0.1 || Math.abs(ca) < 0.06;
                        const sc = sa > 0.75 ? (plate ? [150, 120, 30] : [60, 200, 110]) : [34, 150, 84];
                        const [x, y, z] = P(f, ca * w, sa * h);
                        const [nx, ny, nz] = D(0, ca / w, sa / h);
                        push(x, y, z, nx, ny, nz, sc[0], sc[1], sc[2], 0, 0, 0, 1.2, -1);
                        // the jaw: the same shape underneath, narrower, turned down at the hinge
                        const jw = w * 0.88, jh = h * 0.6;
                        const lf = f - hinge, lu = -sa * jh;
                        const jf = hinge + lf * cj + lu * sj, ju = -lf * sj + lu * cj;
                        const [jx, jy, jz] = P(jf, ca * jw, ju);
                        const [nnx, nny, nnz] = D(-(-sa / jh) * sj * 0, ca / jw, (-sa / jh) * cj);
                        const belly = sa > 0.6;
                        push(jx, jy, jz, nnx, nny, nnz, belly ? 220 : 26, belly ? 200 : 110, belly ? 140 : 66, 0, 0, 0, 0.9, -1);
                    }
                }
                // inside the mouth, when it's open: dark red, and the fangs
                if (jaw > 0.12) {
                    for (let i = 0; i <= 20; i++) {
                        const f = hinge + (i / 20) * (LEN - hinge - 0.02);
                        for (let k = 0; k <= 8; k++) {
                            const v = k / 8, w = width(f) * 0.7 * (v * 2 - 1);
                            const lf = f - hinge, ju = -lf * sj;
                            const [x, y, z] = P(f * (1 - 0.02) + 0 * v, w, ju * 0.9);
                            push(x, y, z, hn[0], hn[1], hn[2], 120, 14, 24, 40, 0, 6, 0.3, -1);
                        }
                    }
                    for (const sd of [-1, 1]) {
                        for (let k = 0; k <= 10; k++) {
                            const u = k / 10;
                            const [x, y, z] = P(LEN - 0.05 + 0.01 * u, sd * 0.035, -0.012 - 0.06 * u * Math.min(1, jaw * 2));
                            push(x, y, z, F[0], F[1], F[2], 250, 248, 238, 30, 30, 30, 1.5, -1);
                        }
                    }
                }
                // eyes: gold, glossy, with a black slit
                for (const sd of [-1, 1]) {
                    const ec = P(0.24, sd * width(0.24) * 0.8, tall(0.24) * 0.6);
                    for (let k = 0; k < 110; k++) {
                        const u = hash(k * 3 + 11) * 2 - 1, w = hash(k * 3 + 12) * TAU, q = Math.sqrt(1 - u * u);
                        const dl = [q * Math.cos(w), q * Math.sin(w), u];
                        const dir = D(dl[0], dl[1] * sd, dl[2]);
                        const out = dl[1] > 0.3;
                        const slit = out && Math.abs(dl[0]) < 0.16;
                        const col = slit ? [8, 4, 0] : out ? [236, 196, 30] : [26, 110, 66];
                        push(ec[0] + dir[0] * 0.032, ec[1] + dir[1] * 0.032, ec[2] + dir[2] * 0.032, dir[0], dir[1], dir[2], col[0], col[1], col[2], slit ? 0 : out ? 190 : 0, slit ? 0 : out ? 150 : 0, 0, 2.2, -1);
                    }
                    // a nostril
                    const ns = P(LEN - 0.035, sd * 0.03, tall(LEN - 0.035) * 0.85);
                    push(ns[0], ns[1], ns[2], hn[0], hn[1], hn[2], 4, 10, 6, 0, 0, 0, 0, -1);
                }
                // the tongue: out and back, forked, flicking up and down
                if (tongue > 0.02) {
                    const len = 0.24 * tongue;
                    for (let k = 0; k <= 30; k++) {
                        const u = k / 30, f = LEN - 0.02 + len * u, wag = 0.03 * Math.sin(time * 40 + u * 6) * u;
                        if (u < 0.75) {
                            const [x, y, z] = P(f, 0, -0.01 + wag);
                            push(x, y, z, hn[0], hn[1], hn[2], 230, 30, 60, 60, 0, 10, 1, -1);
                        } else {
                            for (const sd of [-1, 1]) {
                                const [x, y, z] = P(f, sd * (u - 0.75) * 0.25, -0.01 + wag);
                                push(x, y, z, hn[0], hn[1], hn[2], 230, 30, 60, 60, 0, 10, 1, -1);
                            }
                        }
                    }
                }
            }

            // ---- the shadow map: every point of it, dropped along the light onto the floor ----
            shadow.fill(0);
            for (let i = 0; i < n; i += 2) {
                const o = i * 16, y = buf[o + 1];
                const k = (y - FLOOR) / SUN[1];
                const fx = buf[o] - SUN[0] * k, fz = buf[o + 2] - SUN[2] * k;
                const cx = Math.floor(((fx + SHE) / (2 * SHE)) * SH), cz = Math.floor(((fz + SHE) / (2 * SHE)) * SH);
                if (cx >= 0 && cx < SH && cz >= 0 && cz < SH) shadow[cz * SH + cx] = 1;
            }

            const unit = Math.min(g.cols / 3.1, (g.rows * g.aspect) / 4.2);
            const cam = camera({ yaw: 0.3 * Math.sin(time * 0.12) + g.spin, tilt: -0.36, dist: 7, unit, cx: g.cols / 2, cy: g.rows * 0.4 });

            // ---- the floor: a pool of light under it, with the shadow in it, and a dotted grid ----
            for (let i = 0; i < floor.length; i += 6) {
                const fx = floor[i], fz = floor[i + 1], grid = floor[i + 2], pool = floor[i + 3], cx = floor[i + 4], cz = floor[i + 5];
                // soft: how much of the 3 x 3 cells round here are in shadow
                let sh = 0;
                for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) sh += shadow[Math.min(SH - 1, Math.max(0, cz + dz)) * SH + Math.min(SH - 1, Math.max(0, cx + dx))];
                const lit = pool * (1 - (sh / 9) * 0.9);
                if (!grid && lit < 0.05) continue;
                if (!grid && floorDither[i / 6] > 0.04 + 0.3 * lit) continue;
                cam.p(fx, FLOOR, fz);
                const k = grid ? 0.18 + 0.82 * lit : lit * 0.8;
                const ch = grid ? (lit > 0.45 ? '+' : '.') : lit > 0.6 ? ':' : '.';
                g.put(cam.x, cam.y, cam.z * 0.999, ch, 40 * k + 10, 120 * k + 14, 130 * k + 20);
            }

            // ---- the snake, then its reflection in the floor, faint ----
            for (let pass = 0; pass < 2; pass++) {
                const mirror = pass === 1;
                for (let i = 0; i < n; i += mirror ? 2 : 1) {
                    const o = i * 16;
                    let x = buf[o], y = buf[o + 1], z = buf[o + 2];
                    let nx = buf[o + 3], ny = buf[o + 4], nz = buf[o + 5];
                    if (mirror) {
                        y = 2 * FLOOR - y; ny = -ny;
                        if (x * x + z * z > 5.5) continue;
                    }
                    cam.p(x, y, z);
                    const px = cam.x | 0, py = cam.y | 0;
                    if (px < 0 || px >= g.cols || py < 0 || py >= g.rows) continue;
                    if (cam.z <= g.zbuf[py * g.cols + px]) continue;
                    cam.n(nx, ny, nz);
                    const nl = Math.hypot(cam.nx, cam.ny, cam.nz) || 1;
                    L(cam.nx / nl, cam.ny / nl, cam.nz / nl);
                    const s = buf[o + 13], gloss = buf[o + 12];
                    // the outline shimmers, teal to violet, moving along it
                    const irid = mix([40, 230, 200], [170, 90, 255], 0.5 + 0.5 * Math.sin(s * 18 + time * 1.5));
                    const depth = clamp01((1 / cam.z - 7 + 1.6) / 3.2);
                    const fog = 1 - 0.4 * depth;
                    const k = (0.25 + 0.95 * L.lum) * fog;
                    const spec = L.spec * gloss * 0.9;
                    const rim = L.rim * 0.55 * fog;
                    let r = buf[o + 6] * k + 255 * spec + irid[0] * rim + buf[o + 9];
                    let gg = buf[o + 7] * k + 250 * spec + irid[1] * rim + buf[o + 10];
                    let b = buf[o + 8] * k + 235 * spec + irid[2] * rim + buf[o + 11];
                    if (mirror) { const f = 0.3 * (1 - (x * x + z * z) / 5.5); r *= f; gg *= f; b *= f; }
                    const bright = Math.min(1, Math.max(r, gg, b) / 255);
                    const ch = mirror ? (bright > 0.12 ? ':' : '.') : RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round((0.1 + 0.5 * L.lum + 0.4 * bright) * (RAMP.length - 1))))];
                    g.put(px, py, mirror ? cam.z * 0.998 : cam.z, ch, Math.min(255, r), Math.min(255, gg), Math.min(255, b), mirror ? -1 : L.lum);
                }
            }

            // sparks where it's still coiling into shape
            if (coil < 1) {
                const tip = centre(coil);
                for (let k = 0; k < 40; k++) {
                    const a = hash(k + Math.floor(time * 20) * 40) * TAU, r = hash(k * 7 + 1) * 0.3;
                    place(tip[0] + Math.cos(a) * r, tip[1] + Math.sin(a) * r, tip[2] + (hash(k * 5) - 0.5) * 0.3, false);
                    cam.p(X, Y, Z);
                    g.put(cam.x, cam.y, cam.z, k % 3 ? '.' : '*', 120, 255, 200);
                }
            }
            return g.reduce ? 'still' : state;
        },
    };
}
