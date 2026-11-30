// ./viz --terrain: the music as a landscape: a wireframe plain seen from above, rising in
// spikes from the middle, the sound spreading out over it in rings.
//
// Every frame the spectrum is pushed into a history. A point of the grid takes its height from
// that history: the further it is from the middle, the older the sound it shows (so rings travel
// outwards), and its direction round the middle picks the frequency (bass in the very middle).
// Each point has a fixed spikiness of its own, so peaks come up sharp. The lines are drawn in
// batches by height and distance: low ground in the cover's deep colour, the peaks in its bright
// one, fading towards the horizon.

import { reader, rgba } from './audio.js';

export function create() {
    const a = reader();
    const NX = 56, NZ = 44, BANDS = 48, HIST = 90, RATE = 45;  // grid, bands, history rows, rows a second
    const hist = Array.from({ length: HIST }, () => new Float32Array(BANDS));
    let head = 0, acc = 0;
    const bands = new Float32Array(BANDS);
    const spike = new Float32Array(NX * NZ);
    for (let i = 0; i < spike.length; i++) { const r = Math.sin(i * 12.9898 + 4.1) * 43758.5453; spike[i] = 0.5 + 1.0 * (r - Math.floor(r)); }
    const sx = new Float32Array(NX * NZ), sy = new Float32Array(NX * NZ), hz = new Float32Array(NX * NZ), dz = new Float32Array(NX * NZ);
    const X0 = -2.6, X1 = 2.6, Z0 = 0.3, Z1 = 6.4, CX = 0, CZ = 2.5;
    const HB = 8, DB = 4;  // colour buckets: by height and by distance

    return {
        vector: true,
        draw(ctx, w, h, g) {
            a.update(g);
            a.bands(bands, 30, 8);
            // push the spectrum into the history at a steady rate
            acc += g.reduce ? 1 / RATE : g.dt;
            while (acc >= 1 / RATE) { acc -= 1 / RATE; head = (head + 1) % HIST; hist[head].set(bands); }
            const t = g.now;

            // the camera: above the near edge, looking down at the middle, swaying a little
            const yaw = 0.22 * Math.sin(t * 0.06) + g.spin * 0.5, cyw = Math.cos(yaw), syw = Math.sin(yaw);
            const pitch = 0.4, cp = Math.cos(pitch), spp = Math.sin(pitch);
            const ey = 1.25 + a.beat * 0.025, ez = -0.55;
            const F = Math.max(w, h * 1.3) * 0.72, hx = w / 2, hy = h * 0.34;

            for (let iz = 0; iz < NZ; iz++) {
                for (let ix = 0; ix < NX; ix++) {
                    const i = iz * NX + ix;
                    let x = X0 + ((X1 - X0) * ix) / (NX - 1), z = Z0 + ((Z1 - Z0) * iz) / (NZ - 1);
                    const dx = x - CX, dzc = z - CZ, d = Math.hypot(dx, dzc);
                    // older sound further out; the direction round the middle picks the band
                    const row = hist[(head - Math.min(HIST - 1, Math.floor(d * 16)) + HIST) % HIST];
                    const ang = Math.abs(Math.atan2(dzc, dx)) / Math.PI;  // 0..1, the same both sides
                    const bin = Math.min(BANDS - 1, Math.floor(ang * BANDS * 0.62 + d * 4.5));
                    let y = row[bin] * 0.62 * Math.exp(-d * 0.62) * spike[i];
                    y += a.bass * 0.75 * Math.exp(-((d / 0.45) ** 2)) * spike[i];  // the kick, right in the middle
                    y = 0.8 * Math.tanh(y / 0.8);  // the peaks never reach up past the horizon
                    y += 0.03 * Math.sin(x * 2.7 + t * 0.9) * Math.sin(z * 2.1 - t * 0.6);  // the ground's own swell
                    hz[i] = y;
                    // turn round the middle, then into the camera
                    const rx = CX + dx * cyw - dzc * syw, rz = CZ + dx * syw + dzc * cyw;
                    const px = rx, py = y - ey, pz = rz - ez;
                    const camZ = py * -spp + pz * cp, camY = py * cp + pz * spp;
                    const k = F / Math.max(0.05, camZ);
                    sx[i] = hx + px * k;
                    sy[i] = hy - camY * k;
                    dz[i] = camZ;
                }
            }

            // the lines, in batches by height and by distance
            const paths = Array.from({ length: HB * DB }, () => new Path2D());
            const seg = (i, j) => {
                const hh = (hz[i] + hz[j]) * 0.5, dd = (dz[i] + dz[j]) * 0.5;
                const hb = Math.min(HB - 1, Math.max(0, Math.floor(hh * 2.2 * HB)));
                const db = Math.min(DB - 1, Math.max(0, Math.floor(((dd - 0.6) / 6.2) * DB)));
                const p = paths[hb * DB + db];
                p.moveTo(sx[i], sy[i]);
                p.lineTo(sx[j], sy[j]);
            };
            for (let iz = 0; iz < NZ; iz++) {
                for (let ix = 0; ix < NX; ix++) {
                    const i = iz * NX + ix;
                    if (ix < NX - 1) seg(i, i + 1);
                    if (iz < NZ - 1) seg(i, i + NX);
                    if (ix < NX - 1 && iz < NZ - 1) seg(i, i + NX + 1);  // the diagonals: a mesh of triangles
                }
            }
            ctx.lineCap = 'butt';
            for (let hb = 0; hb < HB; hb++) {
                const k = hb / (HB - 1);
                const col = a.colour(0.15 + k * 0.85);
                for (let db = 0; db < DB; db++) {
                    const fade = (1 - db / DB) ** 1.3;
                    ctx.strokeStyle = rgba([col[0] * (0.75 + k * 0.4), col[1] * (0.75 + k * 0.4), col[2] * (0.75 + k * 0.4)], (0.32 + 0.6 * k) * (0.25 + 0.75 * fade));
                    ctx.lineWidth = 0.7 + k * 0.9 + (DB - db) * 0.12;
                    ctx.stroke(paths[hb * DB + db]);
                }
            }
            // a haze at the horizon
            const hzY = sy[(NZ - 1) * NX + (NX >> 1)];
            const grad = ctx.createLinearGradient(0, hzY - h * 0.08, 0, hzY + h * 0.05);
            const c = a.colour(0.2);
            grad.addColorStop(0, rgba(c, 0)); grad.addColorStop(0.6, rgba(c, 0.07 + a.mid * 0.08)); grad.addColorStop(1, rgba(c, 0));
            ctx.fillStyle = grad;
            ctx.fillRect(0, hzY - h * 0.08, w, h * 0.13);

            g.glow = 0.95 - 0.4 * a.loud;
            return g.reduce ? 'still' : a.playing ? 'listening' : 'waiting for a song…';
        },
    };
}
