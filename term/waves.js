// ./viz --waves: the spectrum over time as a range of ridges going back into the distance: the
// newest at the front, bright, the older ones behind it, smaller and fainter, each hiding what's
// behind it.

import { reader, rgba } from './audio.js';

export function create() {
    const a = reader();
    const BANDS = 120, ROWS = 46, RATE = 22;
    const bands = new Float32Array(BANDS);
    const hist = Array.from({ length: ROWS }, () => new Float32Array(BANDS));
    let head = 0, acc = 0;
    const xs = new Float32Array(BANDS), ys = new Float32Array(BANDS);

    return {
        vector: true,
        draw(ctx, w, h, g) {
            a.update(g);
            a.bands(bands, 30, 9);
            acc += g.reduce ? 1 / RATE : g.dt;
            while (acc >= 1 / RATE) {
                acc -= 1 / RATE;
                head = (head + 1) % ROWS;
                // a little smoothing across neighbours, so the ridges are soft
                const row = hist[head];
                for (let i = 0; i < BANDS; i++) row[i] = (bands[Math.max(0, i - 1)] + 2 * bands[i] + bands[Math.min(BANDS - 1, i + 1)]) / 4;
            }
            // the newest row follows the music every frame, between pushes
            const front = hist[head];
            for (let i = 0; i < BANDS; i++) front[i] = Math.max(front[i] * 0.9, bands[i]);

            const horizon = h * 0.2, near = h * 0.92;
            const sway = 0.03 * Math.sin(g.now * 0.2) + g.spin * 0.05;
            // from the back to the front, each one rubbing out what it hides
            for (let r = ROWS - 1; r >= 0; r--) {
                const row = hist[(head - r + ROWS) % ROWS];
                const z = r / (ROWS - 1);
                const s = 1 / (1 + z * 2.4);
                const base = horizon + (near - horizon) * ((s - 1 / 3.4) / (1 - 1 / 3.4));
                const half = w * 0.47 * (0.45 + 0.55 * s), cx = w / 2 + sway * w * z;
                const amp = h * 0.34 * s;
                for (let i = 0; i < BANDS; i++) {
                    xs[i] = cx + (i / (BANDS - 1) - 0.5) * 2 * half;
                    const v = row[i];
                    ys[i] = base - v * amp * (0.6 + 0.4 * Math.sin((i / BANDS) * Math.PI));
                }
                ctx.beginPath();
                ctx.moveTo(xs[0], base);
                for (let i = 0; i < BANDS; i++) ctx.lineTo(xs[i], ys[i]);
                ctx.lineTo(xs[BANDS - 1], base);
                ctx.lineTo(xs[BANDS - 1], base + 3);
                ctx.lineTo(xs[0], base + 3);
                ctx.closePath();
                ctx.globalCompositeOperation = 'destination-out';
                ctx.fillStyle = '#000';
                ctx.fill();
                ctx.globalCompositeOperation = 'source-over';
                // the ridge line
                ctx.beginPath();
                for (let i = 0; i < BANDS; i++) { if (i) ctx.lineTo(xs[i], ys[i]); else ctx.moveTo(xs[i], ys[i]); }
                const fade = (1 - z) ** 1.2;
                const col = a.colour(0.25 + 0.75 * (1 - z));
                ctx.strokeStyle = rgba(col, 0.12 + 0.88 * fade);
                ctx.lineWidth = r === 0 ? 2.2 : 0.8 + 1.0 * fade;
                ctx.stroke();
            }
            // a sheen under the front ridge
            const fr = hist[head];
            const grad = ctx.createLinearGradient(0, near - h * 0.34, 0, near);
            grad.addColorStop(0, rgba(a.colour(1), 0.14));
            grad.addColorStop(1, rgba(a.colour(0.4), 0));
            ctx.beginPath();
            ctx.moveTo(xs[0], near);
            for (let i = 0; i < BANDS; i++) ctx.lineTo(w / 2 + (i / (BANDS - 1) - 0.5) * 2 * w * 0.47, near - fr[i] * h * 0.34 * (0.6 + 0.4 * Math.sin((i / BANDS) * Math.PI)));
            ctx.lineTo(w / 2 + w * 0.47, near);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            g.glow = 0.95 - 0.4 * a.loud;
            return g.reduce ? 'still' : a.playing ? 'listening' : 'waiting for a song…';
        },
    };
}
