// ./viz --ring: the spectrum round a circle, the cover turning in the middle like a record, the
// waveform as a trembling ring inside, and sparks thrown off on every kick.

import { reader, rgba } from './audio.js';

export function create() {
    const a = reader();
    const N = 96;
    const bands = new Float32Array(N), caps = new Float32Array(N);
    const sparks = [];
    let img = null, imgUrl = '', turn = 0;

    return {
        vector: true,
        draw(ctx, w, h, g) {
            a.update(g);
            a.bands(bands, 32, 7);
            const dt = g.reduce ? 0 : g.dt, t = g.now;
            const S = Math.min(w, h), cx = w / 2, cy = h / 2;
            const R = S * 0.19 * (1 + 0.07 * a.bass + 0.05 * a.beat);
            turn += dt * (0.25 + a.mid * 0.6);
            const rot = turn * 0.15 + g.spin;

            // a soft light behind it
            const halo = ctx.createRadialGradient(cx, cy, R * 0.5, cx, cy, R * 3.2);
            halo.addColorStop(0, rgba(a.colour(0.5), 0.16 + 0.22 * a.bass));
            halo.addColorStop(1, rgba(a.colour(0.5), 0));
            ctx.fillStyle = halo;
            ctx.fillRect(0, 0, w, h);

            // the cover, round, turning
            const art = g.audio?.track?.art?.replace(/\/\d+x\d+bb\.\w+$/, '/300x300bb.webp') || '';
            if (art !== imgUrl) {
                imgUrl = art; img = null;
                if (art) { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { if (imgUrl === art) img = im; }; im.src = art; }
            }
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(turn);
            ctx.beginPath(); ctx.arc(0, 0, R * 0.8, 0, Math.PI * 2); ctx.closePath();
            ctx.save(); ctx.clip();
            if (img) { ctx.globalAlpha = 0.9; ctx.drawImage(img, -R * 0.8, -R * 0.8, R * 1.6, R * 1.6); ctx.globalAlpha = 1; }
            else { ctx.fillStyle = rgba(a.colour(0.2), 0.35); ctx.fill(); }
            // the grooves
            ctx.strokeStyle = 'rgba(0,0,0,.18)';
            for (let r = R * 0.3; r < R * 0.8; r += R * 0.045) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.lineWidth = 0.6; ctx.stroke(); }
            ctx.restore();
            ctx.beginPath(); ctx.arc(0, 0, R * 0.06, 0, Math.PI * 2); ctx.fillStyle = 'rgba(8,9,12,.9)'; ctx.fill();
            ctx.restore();

            // the waveform, as a ring that trembles
            ctx.beginPath();
            for (let j = 0; j <= 256; j++) {
                const ang = (j / 256) * Math.PI * 2 + rot;
                const v = a.wave[(j * 2) % 512];
                const r = R * 0.9 + v * R * 0.16;
                const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r;
                if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
            }
            ctx.strokeStyle = rgba(a.colour(0.85), 0.85);
            ctx.lineWidth = 1.6;
            ctx.stroke();

            // the spectrum: bars out from the circle, the same on both sides, bass at the top
            const bw = Math.max(1.5, ((Math.PI * R) / N) * 0.62);
            ctx.lineCap = 'round';
            ctx.lineWidth = bw;
            for (let i = 0; i < N; i++) {
                const v = bands[i];
                caps[i] = Math.max(v, caps[i] - dt * 0.35);
                const len = S * (0.012 + v * 0.3);
                const col = a.colour(0.15 + 0.6 * v + 0.25 * (i / N));
                for (const side of [1, -1]) {
                    const ang = -Math.PI / 2 + side * ((i + 0.5) / N) * Math.PI + rot * 0.2;
                    const ca = Math.cos(ang), sa = Math.sin(ang), r0 = R * 1.04;
                    ctx.strokeStyle = rgba(col, 0.55 + 0.45 * v);
                    ctx.beginPath();
                    ctx.moveTo(cx + ca * r0, cy + sa * r0);
                    ctx.lineTo(cx + ca * (r0 + len), cy + sa * (r0 + len));
                    ctx.stroke();
                    // a cap that falls back slowly
                    const rc = r0 + S * (0.012 + caps[i] * 0.3) + bw * 1.4;
                    ctx.fillStyle = rgba(a.colour(1), 0.5 + 0.5 * caps[i]);
                    ctx.beginPath(); ctx.arc(cx + ca * rc, cy + sa * rc, bw * 0.42, 0, Math.PI * 2); ctx.fill();
                    // sparks off the loud ones on a kick
                    if (a.beat > 0.9 && v > 0.55 && Math.random() < 0.25 && sparks.length < 220) {
                        const sp = S * (0.25 + Math.random() * 0.35);
                        sparks.push({ x: cx + ca * (r0 + len), y: cy + sa * (r0 + len), vx: ca * sp, vy: sa * sp, life: 0.6 + Math.random() * 0.6, age: 0, k: v });
                    }
                }
            }
            // the sparks, flying out and fading
            for (let k = sparks.length - 1; k >= 0; k--) {
                const p = sparks[k];
                p.age += dt;
                if (p.age > p.life) { sparks.splice(k, 1); continue; }
                const f = 1 - p.age / p.life;
                p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.exp(-dt * 1.5); p.vy *= Math.exp(-dt * 1.5);
                ctx.fillStyle = rgba(a.colour(0.6 + 0.4 * p.k), f);
                ctx.beginPath(); ctx.arc(p.x, p.y, 1 + 1.6 * f, 0, Math.PI * 2); ctx.fill();
            }
            // a faint dotted orbit, turning the other way
            ctx.setLineDash([2, 9]);
            ctx.strokeStyle = rgba(a.colour(0.4), 0.28);
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(cx, cy, R * 2.25 + a.high * S * 0.03, -turn * 0.5, -turn * 0.5 + Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);

            g.glow = 0.95 - 0.4 * a.loud;
            return g.reduce ? 'still' : a.playing ? 'listening' : 'waiting for a song…';
        },
    };
}
