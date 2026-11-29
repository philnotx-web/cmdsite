// ./dragon --fire: a fire dragon in flight, in glowing ASCII.
//
// A wyvern built from points each frame: a body swept along a spline (an elliptic tube from snout
// to tail, scaled in red with cracks of glowing lava between the scales and gold plates under the
// belly), a head with brow ridges, horns, eyes and a jaw that drops open, spikes down its back, a
// spade at the tail tip, two wings (bones and translucent membranes that glow where the light comes
// through) and hind legs tucked under. The wings beat with a wave running out to their tips, the
// tail sways, and every few seconds it rears back and breathes fire: a stream of puffs that cool
// from white through yellow and orange to red and smoke, lighting up its own head as they go.

import { camera, clamp01, ease, easeOut, lighting, norm3 } from './engine.js';

const TAU = Math.PI * 2;
const RAMP = '.:-=+*#%@';
const L = lighting([-0.45, 0.7, -0.55], 28);

// the timeline: it wakes from embers, then flies, breathing fire now and then
const WAKE = 1.8, CYCLE = 7.5, INHALE = 0.8, BREATHE = 2.2;

// the spine, from the snout to the tip of the tail (x forward, y up, z to its right)
const SPINE = [
    [1.32, 0.46, 0], [1.1, 0.56, 0], [0.86, 0.58, 0], [0.66, 0.44, 0], [0.46, 0.27, 0], [0.15, 0.16, 0],
    [-0.2, 0.1, 0], [-0.48, 0.1, 0], [-0.85, 0.12, 0], [-1.22, 0.18, 0], [-1.56, 0.28, 0], [-1.86, 0.4, 0],
];
// how thick it is along the spine (as fractions of its length)
const RADIUS = [[0, 0.045], [0.04, 0.09], [0.09, 0.12], [0.18, 0.085], [0.27, 0.09], [0.36, 0.14], [0.45, 0.21],
    [0.55, 0.2], [0.64, 0.15], [0.73, 0.1], [0.82, 0.07], [0.91, 0.045], [1, 0.012]];
const radiusAt = (s) => {
    for (let i = 1; i < RADIUS.length; i++) {
        const [a, ra] = RADIUS[i - 1], [b, rb] = RADIUS[i];
        if (s <= b) { const k = (s - a) / (b - a); return ra + (rb - ra) * (k * k * (3 - 2 * k)); }
    }
    return 0.012;
};
// the wing, in its own frame at the shoulder: x forward, y up, o outward from the body
const WING = { E: [-0.15, 0.25, 0.55], W: [0.25, 0.4, 1.05], F: [[0.05, 0.3, 1.95], [-0.4, 0.18, 1.8], [-0.78, 0.1, 1.45], [-0.98, 0.05, 0.95]], H: [-0.8, -0.02, 0.1] };

const hash = (i) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
const cr = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);

export function create({ rng }) {
    const R = rng(1414);
    const NS = 300;  // samples down the spine
    const sp = new Float32Array(NS * 3), tg = new Float32Array(NS * 3), nm = new Float32Array(NS * 3), bn = new Float32Array(NS * 3);
    const fire = [], embers = [];
    let breathed = -1;

    return {
        frame(g) {
            const t = g.reduce ? 3.4 : g.t;
            const time = g.reduce ? 3.4 : g.now;
            g.stars = 0.35;

            // ---- where in its round it is ----
            const wake = g.reduce ? 1 : clamp01(t / WAKE);
            const c = t < WAKE ? -1 : (t - WAKE) % CYCLE;
            const cycleNo = t < WAKE ? -1 : Math.floor((t - WAKE) / CYCLE);
            const inhale = c >= 2.5 && c < 2.5 + INHALE ? ease((c - 2.5) / INHALE) : 0;
            const bk = c - 2.5 - INHALE;
            const breath = bk >= 0 && bk < BREATHE ? Math.min(1, bk / 0.15, (BREATHE - bk) / 0.3) : 0;
            const glowUp = Math.max(inhale * 0.6, breath);  // the cracks glow brighter as it fills with fire
            const jaw = 0.08 + 0.5 * breath + 0.1 * inhale * (1 - breath);
            const state = wake < 1 ? 'awakening' : breath > 0 ? 'breathing fire' : inhale > 0 ? 'inhaling' : 'flying';

            // ---- the wingbeat, and the body bobbing with it ----
            const phi = time * TAU * 0.85;
            const bob = -0.06 * Math.sin(phi);  // it rises as the wings come down

            // ---- the spine for this frame: the neck rears back to inhale and thrusts out to breathe ----
            const ctrl = SPINE.map((p, i) => {
                let [x, y, z] = p;
                if (i <= 3) {
                    const w = 1 - i / 4;
                    x += w * (-0.14 * inhale + 0.1 * breath);
                    y += w * (0.1 * inhale - 0.07 * breath) + w * 0.03 * Math.sin(time * 1.3);
                    z += w * (0.16 * breath * Math.sin(time * 2.1) + 0.04 * Math.sin(time * 0.9));
                }
                if (i >= 7) {
                    const k = (i - 6) / 5;
                    z += k * k * 0.32 * Math.sin(time * 1.7 - i * 0.9);
                    y += k * 0.08 * Math.sin(time * 1.3 - i * 0.7);
                }
                return [x, y + bob * (i >= 4 && i <= 7 ? 1 : 0.6), z];
            });
            const nC = ctrl.length;
            for (let i = 0; i < NS; i++) {
                const f = (i / (NS - 1)) * (nC - 1), k = Math.min(nC - 2, Math.floor(f)), u = f - k;
                const p0 = ctrl[Math.max(0, k - 1)], p1 = ctrl[k], p2 = ctrl[k + 1], p3 = ctrl[Math.min(nC - 1, k + 2)];
                for (let j = 0; j < 3; j++) sp[i * 3 + j] = cr(p0[j], p1[j], p2[j], p3[j], u);
            }
            for (let i = 0; i < NS; i++) {
                const a = Math.max(0, i - 1), b = Math.min(NS - 1, i + 1);
                const [tx, ty, tz] = norm3(sp[b * 3] - sp[a * 3], sp[b * 3 + 1] - sp[a * 3 + 1], sp[b * 3 + 2] - sp[a * 3 + 2]);
                const [bx, by, bz] = norm3(ty * 0 - tz * 1, tz * 0 - tx * 0, tx * 1 - ty * 0);  // across: tangent x up
                tg.set([tx, ty, tz], i * 3); bn.set([bx, by, bz], i * 3);
                nm.set([by * tz - bz * ty, bz * tx - bx * tz, bx * ty - by * tx], i * 3);  // its own up
            }
            const at = (s) => Math.min(NS - 1, Math.max(0, Math.round(s * (NS - 1))));

            // ---- the pose in the world: heading, bank, pitch with the wingbeat, drifting along ----
            const yawW = 0.3 * Math.sin(time * 0.21), roll = -0.12 * Math.sin(time * 0.21 + 0.5), pitch = 0.05 * Math.cos(phi) + 0.06 * inhale - 0.05 * breath;
            const cyw = Math.cos(yawW), syw = Math.sin(yawW), crl = Math.cos(roll), srl = Math.sin(roll), cp = Math.cos(pitch), spc = Math.sin(pitch);
            const wx = 0.15 * Math.sin(time * 0.3), wy = 0.05 * Math.sin(time * 0.43), wz = 0.4 * Math.sin(time * 0.15);
            let X = 0, Y = 0, Z = 0;
            const pose = (x, y, z, isDir) => {
                if (!isDir) { x += 0.15; y -= 0.32; }
                [x, y] = [x * cp - y * spc, x * spc + y * cp];      // pitch, round its side axis
                [y, z] = [y * crl - z * srl, y * srl + z * crl];    // bank, round its length
                [x, z] = [x * cyw + z * syw, -x * syw + z * cyw];   // heading
                X = x + (isDir ? 0 : wx); Y = y + (isDir ? 0 : wy); Z = z + (isDir ? 0 : wz);
            };

            // seen from in front and a little to one side, and a little from below: it comes at you
            const unit = Math.min(g.cols / 4.3, (g.rows * g.aspect) / 3.2);
            const cam = camera({ roll: 0, yaw: 0.8 + 0.18 * Math.sin(time * 0.11) + g.spin, tilt: 0.12, dist: 7, unit, cx: g.cols * 0.48, cy: g.rows * 0.56 });

            // where its mouth is, and the light the fire throws on it
            const m0 = at(0.004);
            const mouth = [sp[m0 * 3] + 0.03, sp[m0 * 3 + 1] - 0.05, sp[m0 * 3 + 2]];
            const fireLight = breath * 1.1 + inhale * 0.25;

            // ---- one point of the dragon: lit, coloured, glowing where it should ----
            let idx = 0;
            const paint = (x, y, z, nx, ny, nz, r, gg, b, er = 0, eg = 0, eb = 0, mat = 0) => {
                const i = idx++;
                // waking: each point comes in as an ember, from below and out to the sides, tail last
                let fly = 0;
                if (wake < 1) {
                    const k = (wake - hash(i) * 0.35 - (0.5 - x / 4) * 0.35) / 0.3;
                    if (k <= 0) return;
                    fly = 1 - easeOut(k);
                    if (fly > 0.35 && hash(i + 7) > 0.2) return;
                    const a = hash(i + 3) * TAU, rr = 1 + hash(i + 5) * 2.5;
                    x += Math.cos(a) * rr * fly; y += -1.5 * fly + Math.sin(a) * 0.6 * fly; z += Math.sin(a) * rr * fly;
                }
                // the fire's light: warm, falling off with distance from the mouth
                const fd = Math.hypot(x - mouth[0] - 0.3, y - mouth[1], z - mouth[2]);
                const fl = fireLight * Math.max(0, 1 - fd / 1.1) ** 2;
                pose(x, y, z, false);
                cam.p(X, Y, Z);
                const px = cam.x | 0, py = cam.y | 0;
                if (px < 0 || px >= g.cols || py < 0 || py >= g.rows || cam.z <= g.zbuf[py * g.cols + px]) return;
                if (fly > 0.04) {
                    const h = 1 - fly * 0.6;
                    g.put(px, py, cam.z, fly > 0.5 ? '.' : fly > 0.2 ? '+' : '*', 255, 90 + 140 * h * h, 30 * h, -1);
                    return;
                }
                pose(nx, ny, nz, true);
                cam.n(X, Y, Z);
                const nl = Math.hypot(cam.nx, cam.ny, cam.nz) || 1;
                L(cam.nx / nl, cam.ny / nl, cam.nz / nl);
                const depth = clamp01((1 / cam.z - 7 + 2.2) / 4.4);
                const fog = 1 - 0.5 * depth;
                let lum = L.lum;
                // membranes (mat 1) glow where the light comes through them
                const through = mat === 1 ? L.back * 0.9 : 0;
                const k = (0.22 + 0.9 * lum) * fog;
                const sp_ = mat === 1 ? L.spec * 0.15 : L.spec * 0.55;
                let R_ = r * k + 255 * sp_ + er + 255 * fl + 255 * through * 0.9 + L.rim * 70 * fog;
                let G_ = gg * k + 225 * sp_ + eg + 140 * fl + 105 * through + L.rim * 22 * fog;
                let B_ = b * k + 170 * sp_ + eb + 40 * fl + 30 * through;
                const bright = Math.max(R_, G_, B_) / 255;
                const ch = RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round((0.12 + 0.55 * lum + 0.35 * Math.min(1, bright)) * (RAMP.length - 1))))];
                g.put(px, py, cam.z, ch, Math.min(255, R_), Math.min(255, G_), Math.min(255, B_), lum);
            };

            // ---- the body: an elliptic tube down the spine ----
            const crackGlow = 0.45 + 0.75 * glowUp;
            const AROUND = 30;
            const jawFrom = 0.105;  // where the jaw hangs from: the head's underside in front of it is the jaw's
            for (let i = 0; i < NS; i++) {
                const s = i / (NS - 1);
                const r = radiusAt(s);
                const head = s < 0.11;
                const ry = r * (head ? 0.72 : 0.92), rz = r * (head ? 0.95 : 1);
                const n = Math.max(8, Math.round(AROUND * Math.min(1, r / 0.12 + 0.35)));
                const o = i * 3;
                for (let j = 0; j < n; j++) {
                    const a = (j / n) * TAU;
                    const ca = Math.cos(a), sa = Math.sin(a);
                    if (head && s < jawFrom - 0.01 && ca < -0.35 && jaw > 0.12) continue;  // the open mouth
                    // brow ridges over the eyes
                    const brow = head && s > 0.035 && s < 0.085 && ca > 0.2 && ca < 0.75 ? 1 + 0.25 * Math.sin(((s - 0.035) / 0.05) * Math.PI) : 1;
                    const ny_ = ca * ry * brow, nz_ = sa * rz * brow;
                    const x = sp[o] + nm[o] * ny_ + bn[o] * nz_, y = sp[o + 1] + nm[o + 1] * ny_ + bn[o + 1] * nz_, z = sp[o + 2] + nm[o + 2] * ny_ + bn[o + 2] * nz_;
                    const nx = nm[o] * ca / ry + bn[o] * sa / rz, nyy = nm[o + 1] * ca / ry + bn[o + 1] * sa / rz, nzz = nm[o + 2] * ca / ry + bn[o + 2] * sa / rz;
                    if (ca < -0.55 && !head) {
                        // the belly: gold plates, one after another
                        const band = ((s * 70) % 1) < 0.16 ? 0.45 : 1;
                        paint(x, y, z, nx, nyy, nzz, 225 * band, 140 * band, 40 * band);
                        continue;
                    }
                    // scales, staggered, with lava glowing in the cracks between them
                    const q = s * 85, rr = (a / TAU) * 22, fx = (q + 0.5 * Math.floor(rr)) % 1, fy = rr % 1;
                    const edge = Math.min(fx, 1 - fx, fy * 1.6, (1 - fy) * 1.6);
                    const wave = 0.6 + 0.4 * Math.sin(s * 24 - time * 3.2);
                    const crack = edge < 0.1 && !head ? crackGlow * wave : 0;
                    paint(x, y, z, nx, nyy, nzz, 120 + 110 * (1 - edge), 14, 8, 250 * crack, 120 * crack, 20 * crack);
                }
            }

            // ---- the head: nostrils, eyes, horns, the jaw, teeth, and the mouth when it's open ----
            const side = (s, a, out) => {
                const o = at(s) * 3, r = radiusAt(s);
                const ca = Math.cos(a), sa = Math.sin(a);
                return [sp[o] + nm[o] * ca * r * 0.72 * out + bn[o] * sa * r * 0.95 * out, sp[o + 1] + nm[o + 1] * ca * r * 0.72 * out + bn[o + 1] * sa * r * 0.95 * out, sp[o + 2] + nm[o + 2] * ca * r * 0.72 * out + bn[o + 2] * sa * r * 0.95 * out, o];
            };
            for (const sgn of [-1, 1]) {
                // the eye: a glowing ball with a slit
                const [ex, ey, ez, eo] = side(0.058, sgn * 1.05, 1.02);
                for (let k = 0; k < 70; k++) {
                    const u = hash(k * 3 + 1) * 2 - 1, w = hash(k * 3 + 2) * TAU, q = Math.sqrt(1 - u * u);
                    const dx = q * Math.cos(w), dy = u, dz = q * Math.sin(w);
                    const slit = Math.abs(dx) < 0.22 && dz * sgn > 0.2;
                    paint(ex + dx * 0.024, ey + dy * 0.024, ez + dz * 0.024, dx, dy, dz, slit ? 20 : 255, slit ? 0 : 220, slit ? 0 : 80, slit ? 0 : 160, slit ? 0 : 120, 0);
                }
                // horns: back, out and up from the skull, curling, from bone to black at the tips
                const [hx, hy, hz, ho] = side(0.092, sgn * 0.55, 0.95);
                const back = [-tg[ho] * -1, -tg[ho + 1] * -1, -tg[ho + 2] * -1];
                for (let k = 0; k <= 34; k++) {
                    const u = k / 34, len = 0.42;
                    const cx = hx + (back[0] * 0.9 + nm[ho] * (0.55 - 0.5 * u)) * len * u + bn[ho] * sgn * 0.2 * len * u;
                    const cy = hy + (back[1] * 0.9 + nm[ho + 1] * (0.55 - 0.5 * u)) * len * u + bn[ho + 1] * sgn * 0.2 * len * u;
                    const cz = hz + (back[2] * 0.9 + nm[ho + 2] * (0.55 - 0.5 * u)) * len * u + bn[ho + 2] * sgn * 0.2 * len * u;
                    const r = 0.03 * (1 - u) + 0.003;
                    for (let j = 0; j < 8; j++) {
                        const a = (j / 8) * TAU, ca = Math.cos(a), sa = Math.sin(a);
                        const nx = nm[ho] * ca + bn[ho] * sa, ny = nm[ho + 1] * ca + bn[ho + 1] * sa, nz = nm[ho + 2] * ca + bn[ho + 2] * sa;
                        const tone = 1 - u * 0.75;
                        paint(cx + nx * r, cy + ny * r, cz + nz * r, nx, ny, nz, 230 * tone, 205 * tone, 165 * tone);
                    }
                }
                // a smaller spike back from each cheek
                const [qx, qy, qz, qo] = side(0.075, sgn * 1.65, 0.98);
                for (let k = 0; k <= 14; k++) {
                    const u = k / 14, r = 0.016 * (1 - u) + 0.002;
                    const cx = qx + tg[qo] * 0.16 * u + bn[qo] * sgn * 0.05 * u, cy = qy + tg[qo + 1] * 0.16 * u - 0.03 * u, cz = qz + tg[qo + 2] * 0.16 * u + bn[qo + 2] * sgn * 0.05 * u;
                    for (let j = 0; j < 6; j++) {
                        const a = (j / 6) * TAU, nx = nm[qo] * Math.cos(a) + bn[qo] * Math.sin(a), ny = nm[qo + 1] * Math.cos(a) + bn[qo + 1] * Math.sin(a), nz = nm[qo + 2] * Math.cos(a) + bn[qo + 2] * Math.sin(a);
                        paint(cx + nx * r, cy + ny * r, cz + nz * r, nx, ny, nz, 210, 180, 140);
                    }
                }
                // a nostril: a dark pit near the tip of the snout, smoking a little
                const [nx0, ny0, nz0] = side(0.012, sgn * 0.6, 1.0);
                paint(nx0, ny0, nz0, 0, 1, 0, 30, 4, 2);
            }

            // the jaw: hinged under the skull, dropping open
            const h = at(jawFrom) * 3, tip = at(0.004) * 3;
            const hinge = [sp[h] - nm[h] * 0.06, sp[h + 1] - nm[h + 1] * 0.06, sp[h + 2] - nm[h + 2] * 0.06];
            const axis = [bn[h], bn[h + 1], bn[h + 2]];
            const turn = (p, ang) => {  // round the hinge's side axis
                const v = [p[0] - hinge[0], p[1] - hinge[1], p[2] - hinge[2]];
                const cA = Math.cos(ang), sA = Math.sin(ang), d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
                const cx = axis[1] * v[2] - axis[2] * v[1], cy = axis[2] * v[0] - axis[0] * v[2], cz = axis[0] * v[1] - axis[1] * v[0];
                return [hinge[0] + v[0] * cA + cx * sA + axis[0] * d * (1 - cA), hinge[1] + v[1] * cA + cy * sA + axis[1] * d * (1 - cA), hinge[2] + v[2] * cA + cz * sA + axis[2] * d * (1 - cA)];
            };
            const jawTip = [sp[tip] - nm[tip] * 0.035 + tg[tip] * 0.02, sp[tip + 1] - nm[tip + 1] * 0.035, sp[tip + 2] - nm[tip + 2] * 0.035];
            const open = -jaw;
            const JA = 26;
            for (let k = 0; k <= JA; k++) {
                const u = k / JA;
                const c0 = [hinge[0] + (jawTip[0] - hinge[0]) * u, hinge[1] + (jawTip[1] - hinge[1]) * u, hinge[2] + (jawTip[2] - hinge[2]) * u];
                const r = 0.045 * (1 - u) + 0.02;
                for (let j = 0; j < 12; j++) {
                    const a = (j / 12) * TAU, ca = Math.cos(a), sa = Math.sin(a);
                    const nx = nm[h] * ca + bn[h] * sa, ny = nm[h + 1] * ca + bn[h + 1] * sa, nz = nm[h + 2] * ca + bn[h + 2] * sa;
                    const p = turn([c0[0] + nx * r * 0.55, c0[1] + ny * r * 0.55, c0[2] + nz * r], open);
                    const n = turn([hinge[0] + nx, hinge[1] + ny, hinge[2] + nz], open);
                    paint(p[0], p[1], p[2], n[0] - hinge[0], n[1] - hinge[1], n[2] - hinge[2], ca > 0.3 ? 120 : 200, ca > 0.3 ? 14 : 120, ca > 0.3 ? 8 : 36);
                }
                // teeth: down from the upper jaw, up from the lower, white
                if (k % 3 === 0 && u > 0.1) {
                    const up = [sp[at(0.004 + u * 0.1) * 3] - nm[h] * 0.05, sp[at(0.004 + u * 0.1) * 3 + 1] - nm[h + 1] * 0.05, sp[at(0.004 + u * 0.1) * 3 + 2] - nm[h + 2] * 0.05];
                    for (let d = 0; d < 4; d++) {
                        paint(up[0], up[1] - d * 0.008, up[2], 0, -1, 0, 245, 240, 225);
                        const lo = turn([c0[0], c0[1] + 0.018 + d * 0.008, c0[2]], open);
                        paint(lo[0], lo[1], lo[2], 0, 1, 0, 245, 240, 225);
                    }
                }
            }
            // inside the mouth: dark, then glowing as the fire comes up
            if (jaw > 0.12) {
                for (let k = 0; k <= 18; k++) {
                    const u = k / 18, so = at(0.006 + u * 0.095) * 3;
                    const top = [sp[so] - nm[so] * 0.04, sp[so + 1] - nm[so + 1] * 0.04, sp[so + 2] - nm[so + 2] * 0.04];
                    const bot = turn([hinge[0] + (jawTip[0] - hinge[0]) * (1 - u), hinge[1] + (jawTip[1] - hinge[1]) * (1 - u) + 0.02, hinge[2] + (jawTip[2] - hinge[2]) * (1 - u)], open);
                    for (let v = 0; v <= 6; v++) {
                        const f = v / 6, w = (hash(k * 7 + v) - 0.5) * 0.05;
                        paint(top[0] + (bot[0] - top[0]) * f, top[1] + (bot[1] - top[1]) * f, top[2] + (bot[2] - top[2]) * f + w, -1, 0, 0, 90, 4, 2, 255 * breath, 200 * breath, 70 * breath);
                    }
                }
            }

            // ---- spikes down its back, biggest over the shoulders, and the spade at the tail tip ----
            for (let s = 0.12; s < 0.97; s += 0.028) {
                const o = at(s) * 3, r = radiusAt(s);
                const hgt = (0.03 + 0.12 * Math.exp(-(((s - 0.4) / 0.22) ** 2))) * (s > 0.75 ? 0.6 : 1);
                const base = [sp[o] + nm[o] * r * 0.9, sp[o + 1] + nm[o + 1] * r * 0.9, sp[o + 2] + nm[o + 2] * r * 0.9];
                for (let u = 0; u <= 1.001; u += 0.12) {
                    const w = 0.045 * (1 - u);
                    for (let v = -1; v <= 1.001; v += 0.5) {
                        const x = base[0] + nm[o] * hgt * u + tg[o] * (hgt * 0.55 * u + w * v), y = base[1] + nm[o + 1] * hgt * u + tg[o + 1] * (hgt * 0.55 * u + w * v), z = base[2] + nm[o + 2] * hgt * u + tg[o + 2] * (hgt * 0.55 * u + w * v);
                        const tone = 1 - 0.7 * u;
                        paint(x, y, z, bn[o], bn[o + 1], bn[o + 2], 200 * tone + 30, 70 * tone + 20, 40 * tone + 10, crack(u) * glowUp, 0, 0);
                    }
                }
            }
            function crack(u) { return u < 0.2 ? 120 : 0; }
            {
                const o = at(0.995) * 3;
                for (let u = -1; u <= 1.001; u += 0.08) {
                    for (let v = -1; v <= 1.001; v += 0.1) {
                        if (Math.abs(u) + Math.abs(v) > 1) continue;
                        const x = sp[o] + tg[o] * (u + 1) * 0.12 + bn[o] * v * 0.11, y = sp[o + 1] + tg[o + 1] * (u + 1) * 0.12 + bn[o + 1] * v * 0.11, z = sp[o + 2] + tg[o + 2] * (u + 1) * 0.12 + bn[o + 2] * v * 0.11;
                        paint(x, y, z, nm[o], nm[o + 1], nm[o + 2], 170, 30, 14, 0, 0, 0, 1);
                    }
                }
            }

            // ---- wings: bones and membranes, beating with a wave out to their tips ----
            const shoulder = at(0.39) * 3;
            for (const sgn of [-1, 1]) {
                const S = [sp[shoulder], sp[shoulder + 1] + 0.1, sp[shoulder + 2] + sgn * 0.11];
                // fold the fingers in a little on the upstroke, spread them on the down
                const fold = 0.22 * Math.max(0, Math.cos(phi));
                const flap = (dist) => 0.85 * Math.sin(phi - 0.55 * dist) + 0.12;
                const wingPoint = (x, y, o) => {
                    const dist = Math.hypot(x, o);
                    const th = flap(dist), cth = Math.cos(th), sth = Math.sin(th);
                    const fx = x * (1 - fold * Math.min(1, dist / 1.5)) - fold * 0.3 * Math.min(1, o / 1.6);
                    const yy = y * cth + o * (1 - fold * 0.3) * sth, oo = -y * sth + o * (1 - fold * 0.3) * cth;
                    return [S[0] + fx, S[1] + yy, S[2] + sgn * oo, th];
                };
                const P = (q) => wingPoint(q[0], q[1], q[2]);
                const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
                const membrane = (A, B, C, nu, nv, edgeScallop) => {
                    // the triangle fan between bone A->B and bone A->C, billowing, its outer edge scalloped
                    const p0 = P(A), p1 = P(B), p2 = P(C);
                    const n = norm3(...cross(sub(p1, p0), sub(p2, p0)));
                    for (let iu = 1; iu <= nu; iu++) {
                        for (let iv = 0; iv <= nv; iv++) {
                            const v = iv / nv, umax = 1 - edgeScallop * Math.sin(Math.PI * v);
                            const u = (iu / nu) * umax;
                            const q = lerp3(A, lerp3(B, C, v), u);
                            q[1] -= 0.06 * Math.sin(Math.PI * v) * u;  // billowing
                            const p = P(q);
                            paint(p[0], p[1], p[2], n[0], n[1], n[2], 150, 28, 14, 0, 0, 0, 1);
                        }
                    }
                };
                const { E, W, F, H } = WING;
                // between the fingers
                for (let k = 0; k < 3; k++) membrane(W, F[k], F[k + 1], 24, 16, 0.16);
                // the inner sail: from the arm to the body, between the last finger and the hip
                {
                    const p0 = P([0, 0, 0]), p1 = P(W), p2 = P(H);
                    const n = norm3(...cross(sub(p1, p0), sub(p2, p0)));
                    for (let iu = 0; iu <= 30; iu++) {
                        const u = iu / 30;
                        const arm = u < 0.33 ? lerp3([0, 0, 0], E, u / 0.33) : u < 0.66 ? lerp3(E, W, (u - 0.33) / 0.33) : lerp3(W, F[3], (u - 0.66) / 0.34);
                        const body = lerp3([0, 0, 0], H, u);
                        for (let iv = 1; iv <= 14; iv++) {
                            const v = (iv / 14) * (1 - 0.1 * Math.sin(Math.PI * u));
                            const q = lerp3(body, arm, v);
                            q[1] -= 0.05 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u);
                            const p = P(q);
                            paint(p[0], p[1], p[2], n[0], n[1], n[2], 150, 28, 14, 0, 0, 0, 1);
                        }
                    }
                }
                // bones: the arm, and four fingers from the wrist, darker, with a claw at the wrist
                const bone = (A, B, r0, r1) => {
                    for (let k = 0; k <= 26; k++) {
                        const u = k / 26, q = lerp3(A, B, u);
                        q[1] += 0.04 * Math.sin(Math.PI * u);  // a slight bow
                        const p = P(q), r = r0 + (r1 - r0) * u;
                        for (let j = 0; j < 7; j++) {
                            const a = (j / 7) * TAU, ny = Math.cos(a), nz = Math.sin(a);
                            paint(p[0], p[1] + ny * r, p[2] + nz * r, 0, ny, nz, 95, 16, 10);
                        }
                    }
                };
                bone([0, 0, 0], E, 0.045, 0.03);
                bone(E, W, 0.032, 0.022);
                for (const f of F) bone(W, f, 0.02, 0.005);
                const claw = P([W[0] + 0.13, W[1] + 0.06, W[2] + 0.02]), wp = P(W);
                for (let k = 0; k <= 8; k++) { const u = k / 8; paint(wp[0] + (claw[0] - wp[0]) * u, wp[1] + (claw[1] - wp[1]) * u, wp[2] + (claw[2] - wp[2]) * u, 0, 1, 0, 235, 225, 200); }
            }

            // ---- hind legs, tucked back under it in flight, with claws ----
            const hip = at(0.63) * 3;
            for (const sgn of [-1, 1]) {
                const Hp = [sp[hip] + 0.02, sp[hip + 1] - 0.06, sp[hip + 2] + sgn * 0.13];
                const knee = [Hp[0] + 0.1, Hp[1] - 0.2, Hp[2] + sgn * 0.05];
                const ankle = [knee[0] - 0.28 - 0.03 * Math.sin(phi), knee[1] - 0.08, knee[2]];
                const seg = (A, B, r0, r1, col) => {
                    for (let k = 0; k <= 16; k++) {
                        const u = k / 16, q = [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u], r = r0 + (r1 - r0) * u;
                        for (let j = 0; j < 10; j++) {
                            const a = (j / 10) * TAU, ny = Math.cos(a), nz = Math.sin(a);
                            paint(q[0], q[1] + ny * r, q[2] + nz * r, 0, ny, nz, col[0], col[1], col[2]);
                        }
                    }
                };
                seg(Hp, knee, 0.08, 0.05, [150, 20, 10]);
                seg(knee, ankle, 0.05, 0.035, [140, 18, 10]);
                for (const d of [-1, 0, 1]) {
                    const toe = [ankle[0] - 0.12, ankle[1] - 0.05, ankle[2] + d * 0.05];
                    seg(ankle, toe, 0.025, 0.006, [235, 220, 190]);
                }
            }

            // ---- fire: puffs from the mouth, cooling as they billow out ----
            const dt = g.reduce ? 0 : g.dt;
            if (breath > 0 && cycleNo !== breathed) breathed = cycleNo;
            const ho = at(0.01) * 3;
            pose(mouth[0], mouth[1], mouth[2], false);
            const M = [X, Y, Z];
            pose(-tg[ho] - nm[ho] * 0.35, -tg[ho + 1] - nm[ho + 1] * 0.35, -tg[ho + 2] - nm[ho + 2] * 0.35, true);
            const D = norm3(X, Y, Z);
            if (breath > 0.05) {
                const count = Math.floor(dt * 260 * breath + R());
                for (let k = 0; k < count && fire.length < 420; k++) {
                    const a = R() * TAU, sp_ = 0.14 * Math.sqrt(R());
                    const ux = norm3(D[1], -D[0], 0.0001);
                    const vx = norm3(...cross(D, ux));
                    const dir = norm3(D[0] + (ux[0] * Math.cos(a) + vx[0] * Math.sin(a)) * sp_, D[1] + (ux[1] * Math.cos(a) + vx[1] * Math.sin(a)) * sp_, D[2] + (ux[2] * Math.cos(a) + vx[2] * Math.sin(a)) * sp_);
                    const v = 3 + R() * 1.2;
                    fire.push({ x: M[0], y: M[1], z: M[2], vx: dir[0] * v, vy: dir[1] * v, vz: dir[2] * v, age: 0, life: 0.75 + R() * 0.5, seed: R() * 10 });
                }
            }
            // ambient embers, drifting up past it
            if (!g.reduce && R() < dt * 14 && embers.length < 90) embers.push({ x: (R() - 0.5) * 6, y: -2.4, z: (R() - 0.5) * 3, vy: 0.4 + R() * 0.5, age: 0, life: 4 + R() * 3, seed: R() * 10 });
            for (let k = fire.length - 1; k >= 0; k--) {
                const p = fire[k];
                p.age += dt;
                if (p.age >= p.life) { fire.splice(k, 1); continue; }
                const drag = Math.exp(-dt * 1.4);
                p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag + 1.6 * dt;  // it slows and rises
                p.vx += Math.sin(p.seed + p.age * 9) * 0.9 * dt; p.vz += Math.cos(p.seed * 1.3 + p.age * 8) * 0.9 * dt;
                p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
            }
            for (let k = embers.length - 1; k >= 0; k--) {
                const p = embers[k];
                p.age += dt;
                if (p.age >= p.life) { embers.splice(k, 1); continue; }
                p.y += p.vy * dt; p.x += Math.sin(p.seed + p.age * 1.7) * 0.15 * dt;
            }
            for (const p of fire) {
                const heat = 1 - p.age / p.life;
                cam.p(p.x, p.y, p.z);
                const rad = Math.min(5, (0.035 + (1 - heat) * 0.22) * unit * 7 * cam.z);  // it billows as it goes
                const [r, gg, b] = heat > 0.82 ? [255, 250, 215] : heat > 0.62 ? [255, 215, 80] : heat > 0.42 ? [255, 135, 25] : heat > 0.22 ? [225, 45, 12] : [90, 72, 70];
                const rr = Math.max(0.6, rad), ry = rr / g.aspect;
                for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
                    for (let dx = -Math.ceil(rr); dx <= Math.ceil(rr); dx++) {
                        const d = Math.hypot(dx / rr, dy / Math.max(0.5, ry));
                        if (d > 1) continue;
                        if (heat < 0.22 && hash(dx * 7 + dy * 13 + p.seed) > 0.45) continue;  // smoke is thin
                        const core = 1 - d;
                        const ch = heat < 0.22 ? (core > 0.5 ? ':' : '.') : core > 0.66 ? '@' : core > 0.45 ? '#' : core > 0.25 ? '*' : '+';
                        const f = 0.65 + 0.35 * core;
                        g.put(cam.x + dx, cam.y + dy, cam.z + core * 0.01, ch, r * f, gg * f, b * f);
                    }
                }
            }
            for (const p of embers) {
                cam.p(p.x, p.y, p.z);
                const tw = 0.5 + 0.5 * Math.sin(p.seed + p.age * 6);
                const fade = Math.min(1, p.age, (p.life - p.age) / 1.5);
                g.put(cam.x, cam.y, cam.z, tw > 0.7 ? '*' : '.', 255 * fade, (90 + 100 * tw) * fade, 20 * fade);
            }

            g.edges(0.045);
            g.glow = 1 + 0.35 * breath;
            return g.reduce ? 'still' : state;
        },
    };
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
