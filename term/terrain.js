// ./viz --terrain: the music as a landscape: a wireframe plain seen from above, rising in
// spikes where the sound is, spreading out over it in rings.
//
// Every frame the spectrum is pushed into a history. A point of the grid takes its height from
// that history: the further it is from the middle, the older the sound it shows (so rings travel
// outwards), and its direction round the middle picks the frequency (bass in the very middle).
// Each point has a spikiness of its own, so peaks come up sharp. The middle itself wanders slowly
// over the plain, and a rolling swell crosses it now and then, so no two minutes look alike.
//
// On a kick, a handful of points round the peak are flung up and spring back, and on the harder
// ones a few lines break loose from the top and fly outwards, fading as they go. Some kicks raise
// a second, smaller peak somewhere else on the plain, which lives a few seconds and sinks again.
//
// The plain is a timeline: what sounded a moment ago is further out. A hit or a drop sends a ring
// out from the middle that stays to be seen for a few seconds, fading as it goes.
//
// Colour: the low ground is dark, a dim shade of the cover's main colour, so the eye goes where
// something is happening; the higher a line, the brighter and further along the cover's palette
// it is. How far along depends on the song: in its loud parts the peaks reach the palette's far
// end, in its quiet ones they stay nearer its first colour. When the sound changes character the
// colours move (see audio.js), and every ring of the plain keeps the colour of its own moment: a
// drop shows as a new colour in the middle, spreading out over the old one.

import { reader, rgba } from './audio.js';

export function create() {
    const a = reader();
    const NX = 56, NZ = 44, BANDS = 48, HIST = 130, RATE = 45;  // grid, bands, history rows, rows a second
    const PER = 22, SPEED = RATE / PER;  // history rows per unit out from the middle; so, units a second
    const rowShift = new Float32Array(HIST), rowHue = new Float32Array(HIST);  // the colours of each moment
    const hist = Array.from({ length: HIST }, () => new Float32Array(BANDS));
    let head = 0, acc = 0;
    const bands = new Float32Array(BANDS);
    const n = NX * NZ;
    const spike = new Float32Array(n);
    for (let i = 0; i < n; i++) { const r = Math.sin(i * 12.9898 + 4.1) * 43758.5453; spike[i] = 0.5 + 1.0 * (r - Math.floor(r)); }
    const sx = new Float32Array(n), sy = new Float32Array(n), hz = new Float32Array(n), dz = new Float32Array(n);
    const age = new Uint8Array(n);  // which moment each point shows: its batch of colour
    const wx = new Float32Array(n), wz = new Float32Array(n);   // where each point is on the plain (turned)
    const kick = new Float32Array(n), kickV = new Float32Array(n);  // points flung up on a beat
    const X0 = -2.6, X1 = 2.6, Z0 = 0.3, Z1 = 6.4;
    const HB = 10, DB = 4, AB = 4;  // colour batches: by height, by distance, by moment
    const AGES = [0.4, 0.95, 1.7];  // seconds: where one moment's batch ends and the next begins
    const shards = [];       // lines broken loose
    const echoes = [];       // smaller peaks rising elsewhere on the plain for a while
    const rings = [];        // hits and drops, travelling out
    let energy = 0, lastBeat = 0, swellAt = -99, echoAt = 0;

    return {
        vector: true,
        draw(ctx, w, h, g) {
            a.update(g);
            a.bands(bands, 30, 8);
            const dt = g.reduce ? 0 : Math.min(0.05, g.dt);
            acc += g.reduce ? 1 / RATE : dt;
            while (acc >= 1 / RATE) { acc -= 1 / RATE; head = (head + 1) % HIST; hist[head].set(bands); rowShift[head] = a.shift; rowHue[head] = a.hue; }
            const t = g.now;

            // the song's part, slowly: how loud it is over the last few seconds, and how bright
            energy += (a.loud - energy) * (1 - Math.exp(-dt / 3));

            // the middle wanders; a swell rolls across every so often
            const CX = 0.6 * Math.sin(t * 0.071), CZ = 2.85 + 0.35 * Math.sin(t * 0.047 + 1);
            if (t - swellAt > 9 + 6 * Math.sin(t * 0.13)) swellAt = t;
            const swell = (t - swellAt) * 1.4 - 1;  // its front's place along the plain

            // a kick: some points round the peak flung up
            const beat = a.beat > 0.92 && t - lastBeat > 0.2;
            // a ring for a hit, or a stronger one for a drop into another sound
            if (!g.reduce && ((beat && a.bass > 0.3) || (a.turn > 0.97 && (!rings.length || t - rings[rings.length - 1].born > 0.15)))) {
                rings.push({ born: t, s: a.turn > 0.97 ? 0.85 : 0.35 + a.bass * 0.5 });
                if (rings.length > 8) rings.shift();
            }
            while (rings.length && t - rings[0].born > 3.2) rings.shift();
            if (beat && !g.reduce) {
                lastBeat = t;
                const count = 6 + Math.floor(a.bass * 14);
                for (let c = 0; c < count; c++) {
                    const ang = Math.random() * Math.PI * 2, r = 0.25 + Math.random() * 1.4;
                    const ix = Math.round(((CX + Math.cos(ang) * r - X0) / (X1 - X0)) * (NX - 1));
                    const iz = Math.round(((CZ + Math.sin(ang) * r - Z0) / (Z1 - Z0)) * (NZ - 1));
                    if (ix < 0 || ix >= NX || iz < 0 || iz >= NZ) continue;
                    kickV[iz * NX + ix] += 2.5 + Math.random() * 3 * a.bass;
                }
                // now and then a second peak comes up somewhere else, lives a few seconds, sinks
                if (t - echoAt > 3 && echoes.length < 2 && Math.random() < 0.35) {
                    echoAt = t;
                    const ang = Math.random() * Math.PI * 2, r = 1.3 + Math.random() * 1.1;
                    echoes.push({ x: CX + Math.cos(ang) * r * 1.2, z: Math.max(Z0 + 1.2, Math.min(Z1 - 0.6, CZ + Math.sin(ang) * r)), born: t, life: 3.5 + Math.random() * 4, size: 0.35 + Math.random() * 0.3, band: Math.floor(Math.random() * BANDS * 0.6) });
                }
            }
            for (let e = echoes.length - 1; e >= 0; e--) {
                const q = echoes[e], age = (t - q.born) / q.life;
                if (age >= 1) { echoes.splice(e, 1); continue; }
                q.amp = Math.sin(Math.PI * age) ** 0.7;  // up, held, down
                q.x += Math.sin(t * 0.5 + q.born) * 0.08 * dt;  // drifting a little
            }

            // the camera: above the near edge, looking down at the middle, swaying a little
            const yaw = 0.22 * Math.sin(t * 0.06) + g.spin * 0.5, cyw = Math.cos(yaw), syw = Math.sin(yaw);
            const pitch = 0.4, cp = Math.cos(pitch), spp = Math.sin(pitch);
            const ey = 1.25 + a.beat * 0.025, ez = -0.55;
            const F = Math.max(w, h * 1.3) * 0.72, hx = w / 2, hy = Math.max(h * 0.4, F * 0.36 + 10);
            const project = (x, y, z) => {
                const px = x, py = y - ey, pz = z - ez;
                const camZ = py * -spp + pz * cp, camY = py * cp + pz * spp;
                const k = F / Math.max(0.05, camZ);
                return [hx + px * k, hy - camY * k, camZ];
            };

            for (let iz = 0; iz < NZ; iz++) {
                for (let ix = 0; ix < NX; ix++) {
                    const i = iz * NX + ix;
                    const x = X0 + ((X1 - X0) * ix) / (NX - 1), z = Z0 + ((Z1 - Z0) * iz) / (NZ - 1);
                    const dx = x - CX, dzc = z - CZ, d = Math.hypot(dx, dzc);
                    // older sound further out; the direction round the middle picks the band
                    const back = Math.min(HIST - 1, Math.floor(d * PER));
                    const row = hist[(head - back + HIST) % HIST];
                    const sec = back / RATE;
                    age[i] = sec < AGES[0] ? 0 : sec < AGES[1] ? 1 : sec < AGES[2] ? 2 : 3;
                    const ang = Math.abs(Math.atan2(dzc, dx)) / Math.PI;
                    const bin = Math.min(BANDS - 1, Math.floor(ang * BANDS * 0.62 + d * 4.5));
                    let y = row[bin] * 0.62 * Math.exp(-d * 0.52) * spike[i];
                    y += a.bass * 0.75 * Math.exp(-((d / 0.45) ** 2)) * spike[i];  // the kick, right in the middle
                    // the highs make the far ground shiver
                    y += a.high * 0.06 * Math.sin(i * 1.7 + t * 23) * Math.min(1, d / 2.2) * spike[i];
                    // the rings of the hits, still there a few seconds on, fading
                    for (const r of rings) {
                        const ra = t - r.born, off = d - ra * SPEED;
                        if (off > -0.6 && off < 0.6) y += r.s * 0.34 * Math.exp(-ra / 1.4) * Math.exp(-(off * off) / 0.05) * (0.55 + 0.45 * spike[i]);
                    }
                    // the smaller peaks elsewhere, each moving with its own band
                    for (const q of echoes) {
                        const ex = x - q.x, ez = z - q.z, e2 = (ex * ex + ez * ez) / (q.size * q.size);
                        if (e2 < 9) y += q.amp * (0.25 + 0.9 * (hist[head][q.band + Math.min(8, Math.floor(e2 * 3))] || 0)) * 0.7 * Math.exp(-e2) * spike[i];
                    }
                    // the rolling swell
                    const sw = z - Z0 - swell * (Z1 - Z0);
                    y += 0.16 * (0.4 + energy) * Math.exp(-(sw * sw) / 0.12) * (0.6 + 0.4 * Math.sin(x * 3 + t));
                    // the points flung up by a kick, springing back
                    kickV[i] += (-90 * kick[i] - 9 * kickV[i]) * dt;
                    kick[i] += kickV[i] * dt;
                    y += Math.max(-0.1, kick[i]) * 0.5;
                    y = 0.85 * Math.tanh(y / 0.85);  // the peaks never reach up past the horizon
                    y += 0.03 * Math.sin(x * 2.7 + t * 0.9) * Math.sin(z * 2.1 - t * 0.6);  // the ground's own swell
                    hz[i] = y;
                    // turn round the middle, then into the camera
                    const rx = CX + dx * cyw - dzc * syw, rz = CZ + dx * syw + dzc * cyw;
                    wx[i] = rx; wz[i] = rz;
                    const [px, py, pz] = project(rx, y, rz);
                    sx[i] = px; sy[i] = py; dz[i] = pz;
                }
            }

            // the hardest kicks: lines break loose from the top and fly outwards
            if (beat && a.bass > 0.38 && !g.reduce) {
                const tops = [];
                for (let i = 0; i < n; i += 2) if (hz[i] > 0.36) tops.push(i);
                for (let c = 0; c < Math.min(3 + Math.floor(a.bass * 6), tops.length); c++) {
                    const i = tops[Math.floor(Math.random() * tops.length)];
                    const ox = wx[i] - CX, oz = wz[i] - CZ, m = Math.hypot(ox, oz) || 1;
                    const sp = 1.6 + Math.random() * 2.2;
                    shards.push({ x: wx[i], y: hz[i], z: wz[i], vx: (ox / m) * sp, vy: 0.8 + Math.random() * 1.2, vz: (oz / m) * sp, len: 0.25 + Math.random() * 0.4, age: 0, life: 0.8 + Math.random() * 0.7 });
                }
            }

            // where the song is now: how far along the palette the peaks may go
            const reach = Math.min(1, 0.55 + energy * 0.7);
            const place = (k) => 0.04 + k * (reach - 0.04);
            const tint = (k) => a.colour(place(k));
            // each moment's colours, as they were then (the middle of its stretch of the history)
            const then = [0.15, 0.65, 1.3, 2.3].map((sec) => { const r = (head - Math.round(sec * RATE) + HIST) % HIST; return [rowShift[r], rowHue[r]]; });

            // the lines, in batches by height, by distance and by moment
            const paths = Array.from({ length: HB * DB * AB }, () => new Path2D());
            const seg = (i, j) => {
                const hh = (hz[i] + hz[j]) * 0.5, dd = (dz[i] + dz[j]) * 0.5;
                const hb = Math.min(HB - 1, Math.max(0, Math.floor(hh * 2.4 * HB)));
                const db = Math.min(DB - 1, Math.max(0, Math.floor(((dd - 0.6) / 6.2) * DB)));
                const p = paths[(hb * DB + db) * AB + Math.min(age[i], age[j])];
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
                // low ground: a dim, greyed shade of the main colour; the higher, the brighter and truer
                const lum = 0.26 + 0.8 * k ** 1.1, sat = 0.55 + 0.45 * k;
                for (let ab = 0; ab < AB; ab++) {
                    const c = a.colourAt(place(k), then[ab][0], then[ab][1]);
                    const grey = (c[0] + c[1] + c[2]) / 3;
                    const col = [(grey + (c[0] - grey) * sat) * lum, (grey + (c[1] - grey) * sat) * lum, (grey + (c[2] - grey) * sat) * lum];
                    for (let db = 0; db < DB; db++) {
                        const fade = (1 - db / DB) ** 1.3;
                        ctx.strokeStyle = rgba(col, (0.5 + 0.5 * k) * (0.3 + 0.7 * fade));
                        ctx.lineWidth = 0.7 + k * 1.0 + (DB - db) * 0.12;
                        ctx.stroke(paths[(hb * DB + db) * AB + ab]);
                    }
                }
            }

            // the loose lines: each a short stroke along its flight, brightest colour, fading
            for (let s = shards.length - 1; s >= 0; s--) {
                const p = shards[s];
                p.age += dt;
                if (p.age > p.life) { shards.splice(s, 1); continue; }
                p.vy -= 2.2 * dt;
                p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
                const m = Math.hypot(p.vx, p.vy, p.vz) || 1;
                const [x1, y1] = project(p.x, p.y, p.z);
                const [x2, y2] = project(p.x - (p.vx / m) * p.len, p.y - (p.vy / m) * p.len, p.z - (p.vz / m) * p.len);
                ctx.strokeStyle = rgba(tint(1), (1 - p.age / p.life) ** 0.7);
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
            }

            // a haze at the horizon, dark
            const hzY = sy[(NZ - 1) * NX + (NX >> 1)];
            const grad = ctx.createLinearGradient(0, hzY - h * 0.08, 0, hzY + h * 0.05);
            const c = tint(0.3);
            grad.addColorStop(0, rgba(c, 0)); grad.addColorStop(0.6, rgba(c, 0.03 + a.mid * 0.04)); grad.addColorStop(1, rgba(c, 0));
            ctx.fillStyle = grad;
            ctx.fillRect(0, hzY - h * 0.08, w, h * 0.13);

            g.glow = 0.95 - 0.4 * a.loud;
            return g.reduce ? 'still' : a.playing ? 'listening' : 'waiting for a song…';
        },
    };
}
