// ./viz --bars: the classic: rounded bars for the spectrum, rising from a line through the middle,
// a softer copy of them hanging below it like a reflection, caps that fall back slowly, and the
// waveform running along the line.

import { reader, rgba } from './audio.js';

export function create() {
    const a = reader();
    const N = 72;
    const bands = new Float32Array(N), caps = new Float32Array(N), capV = new Float32Array(N);

    return {
        vector: true,
        draw(ctx, w, h, g) {
            a.update(g);
            a.bands(bands, 34, 8);
            const dt = g.reduce ? 0 : g.dt;
            const mid = h * 0.6, top = h * 0.5, pad = w * 0.04;
            const step = (w - pad * 2) / N, bw = Math.max(2, step * 0.62);
            ctx.lineCap = 'round';
            for (let i = 0; i < N; i++) {
                const v = bands[i], x = pad + step * (i + 0.5);
                const hh = 4 + v * top;
                // caps: pushed up, then falling faster and faster
                if (hh >= caps[i]) { caps[i] = hh; capV[i] = 0; } else { capV[i] += dt * top * 1.8; caps[i] = Math.max(hh, caps[i] - capV[i] * dt); }
                const grad = ctx.createLinearGradient(0, mid, 0, mid - top);
                grad.addColorStop(0, rgba(a.colour(0), 0.95));
                grad.addColorStop(0.55, rgba(a.colour(0.55), 0.95));
                grad.addColorStop(1, rgba(a.colour(1), 1));
                ctx.strokeStyle = grad;
                ctx.lineWidth = bw;
                ctx.beginPath(); ctx.moveTo(x, mid - bw / 2); ctx.lineTo(x, mid - hh + bw / 2); ctx.stroke();
                // the reflection, below, softer and shorter
                const rg = ctx.createLinearGradient(0, mid, 0, mid + hh * 0.5);
                rg.addColorStop(0, rgba(a.colour(0.2), 0.35));
                rg.addColorStop(1, rgba(a.colour(0.2), 0));
                ctx.strokeStyle = rg;
                ctx.beginPath(); ctx.moveTo(x, mid + bw / 2 + 3); ctx.lineTo(x, mid + hh * 0.5); ctx.stroke();
                ctx.fillStyle = rgba(a.colour(1), 0.9);
                ctx.beginPath(); ctx.arc(x, mid - caps[i] - bw * 0.9, bw * 0.38, 0, Math.PI * 2); ctx.fill();
            }
            // the waveform along the line
            ctx.beginPath();
            for (let j = 0; j <= 256; j++) {
                const x = pad + ((w - pad * 2) * j) / 256, y = mid + 1 + a.wave[j * 2] * h * 0.05;
                if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y);
            }
            ctx.strokeStyle = rgba(a.colour(0.8), 0.55);
            ctx.lineWidth = 1.2;
            ctx.stroke();

            g.glow = 0.95 - 0.4 * a.loud;
            return g.reduce ? 'still' : a.playing ? 'listening' : 'waiting for a song…';
        },
    };
}
