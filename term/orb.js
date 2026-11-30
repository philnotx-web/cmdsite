// ./viz --orb: a wireframe globe that the music pushes out of shape: its middle swells with the
// bass, its caps bristle with the highs, every point spiking by its own amount. A glow pulses in
// its core and a ring of dots circles it, faster when the highs are loud.

import { reader, rgba } from './audio.js';

export function create() {
    const a = reader();
    const LAT = 30, LON = 64, B = 64;
    const bands = new Float32Array(B);
    const n = (LAT + 1) * LON;
    const spike = new Float32Array(n);
    for (let i = 0; i < n; i++) { const r = Math.sin(i * 78.233 + 1.7) * 43758.5453; spike[i] = 0.45 + 1.1 * (r - Math.floor(r)); }
    const sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n), dv = new Float32Array(n);
    const HB = 7;
    let spin = 0, orbit = 0;

    return {
        vector: true,
        draw(ctx, w, h, g) {
            a.update(g);
            a.bands(bands, 30, 8);
            const dt = g.reduce ? 0 : g.dt, t = g.now;
            spin += dt * (0.25 + a.mid * 0.5);
            orbit += dt * (0.4 + a.high * 2.2);
            const yaw = spin + g.spin, pitch = 0.42 + 0.12 * Math.sin(t * 0.27);
            const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
            const S = Math.min(w, h), R = S * 0.26 * (1 + 0.06 * a.beat), cx = w / 2, cy = h / 2, D = 3.4;

            // the glow in its core
            const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.4);
            core.addColorStop(0, rgba(a.colour(0.7), 0.25 + 0.35 * a.bass));
            core.addColorStop(1, rgba(a.colour(0.3), 0));
            ctx.fillStyle = core;
            ctx.fillRect(cx - R * 1.5, cy - R * 1.5, R * 3, R * 3);

            for (let i = 0; i <= LAT; i++) {
                const th = (i / LAT) * Math.PI, st = Math.sin(th), ct = Math.cos(th);
                // the equator is the bass, the poles the highs
                const bin = Math.min(B - 1, Math.floor(Math.abs(ct) * (B - 1)));
                for (let j = 0; j < LON; j++) {
                    const k = i * LON + j, ph = (j / LON) * Math.PI * 2;
                    const v = bands[(bin + (j % 3)) % B] * spike[k] * (0.3 + 0.7 * st);  // calmer at the poles, where the lines meet
                    const r = 1 + 0.38 * v + 0.1 * a.bass * st + 0.025 * Math.sin(ph * 3 + t * 2);
                    dv[k] = v;
                    let x = st * Math.cos(ph) * r, y = ct * r, z = st * Math.sin(ph) * r;
                    [x, z] = [x * cyw + z * syw, -x * syw + z * cyw];
                    [y, z] = [y * cp - z * sp, y * sp + z * cp];
                    const q = D / (D + z);
                    sx[k] = cx + x * R * q;
                    sy[k] = cy - y * R * q;
                    sz[k] = z;
                }
            }
            // its lines, by how far out they're pushed, and whether they're on the near side
            const paths = Array.from({ length: HB * 2 }, () => new Path2D());
            const seg = (p, q) => {
                const vv = (dv[p] + dv[q]) * 0.5, back = sz[p] + sz[q] > 0 ? 1 : 0;
                const hb = Math.max(0, Math.min(HB - 1, Math.floor(vv * HB * 0.9)));
                const path = paths[hb * 2 + back];
                path.moveTo(sx[p], sy[p]); path.lineTo(sx[q], sy[q]);
            };
            for (let i = 0; i <= LAT; i++) {
                for (let j = 0; j < LON; j++) {
                    const k = i * LON + j;
                    seg(k, i * LON + ((j + 1) % LON));
                    if (i < LAT) seg(k, k + LON);
                }
            }
            for (let hb = 0; hb < HB; hb++) {
                const c = a.colour(0.15 + 0.85 * (hb / (HB - 1)));
                for (const back of [1, 0]) {
                    ctx.strokeStyle = rgba(c, back ? 0.18 : 0.45 + 0.5 * (hb / (HB - 1)));
                    ctx.lineWidth = back ? 0.6 : 0.8 + hb * 0.18;
                    ctx.stroke(paths[hb * 2 + back]);
                }
            }
            // a ring of dots, circling it on a tilt
            for (let d = 0; d < 140; d++) {
                const ang = (d / 140) * Math.PI * 2 + orbit;
                let x = Math.cos(ang) * 1.7, y = 0, z = Math.sin(ang) * 1.7;
                [y, z] = [y * Math.cos(1.2) - z * Math.sin(1.2), y * Math.sin(1.2) + z * Math.cos(1.2)];
                [x, y] = [x * Math.cos(0.3) - y * Math.sin(0.3), x * Math.sin(0.3) + y * Math.cos(0.3)];
                const q = D / (D + z);
                const lit = 0.25 + 0.75 * bands[Math.floor((d / 140) * B)];
                ctx.fillStyle = rgba(a.colour(0.6 + 0.4 * lit), (z > 0 ? 0.25 : 0.8) * lit);
                ctx.beginPath(); ctx.arc(cx + x * R * q, cy - y * R * q, (z > 0 ? 0.9 : 1.6) * q * (1 + lit), 0, Math.PI * 2); ctx.fill();
            }

            g.glow = 0.95 - 0.4 * a.loud;
            return g.reduce ? 'still' : a.playing ? 'listening' : 'waiting for a song…';
        },
    };
}
