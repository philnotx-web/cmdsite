// What the music is doing right now, for the smooth visualizers.
//
//   const a = reader();
//   a.update(g);            // once a frame: reads the analyser that term.setAudio was given
//                           // (g.audio.quick > 1: rises that much faster, for sound that comes late)
//   a.bands(levels);        // fills a Float32Array with that many bands, bass first, 0..1, eased
//   a.bass, a.mid, a.high   // energy in each range, 0..1
//   a.loud                  // all of it together, 0..1
//   a.beat                  // jumps to 1 on a kick, then dies away
//   a.wave                  // the waveform, -1..1, 512 points
//   a.live                  // 1 while playing, easing to 0 when stopped
//   a.palette               // { low, mid, high } colours, easing to the cover's
//   a.shift, a.hue          // where the colours stand now: moved along the palette, turned a little
//   a.turn                  // jumps to 1 when the sound changes character, then dies away
//   a.colour(k)             // a colour along the palette (0..1), with shift and hue
//
// The colours follow the sound's character, not its loudness. Its spectrum is taken as a shape
// (each band's share of the whole), once quickly and once slowly. When the quick one breaks away
// from the slow one (a drop into another sound, a new instrument) the colours jump a step along the
// palette, brighter sound further, darker sound back. When the sound only slides slowly, the
// colours slide with it. Either way they find their way home over a quarter of a minute.
//
// With nothing playing everything breathes gently, so a visualizer never lies dead.

const DEFAULT = { low: [124, 77, 255], mid: [176, 92, 255], high: [64, 224, 255], w: [1 / 3, 1 / 3, 1 / 3] };  // violet to cyan

export function reader(defaults = DEFAULT) {
    let freq = null, time = null, hz = 23.4, bassAvg = 0, lastBeat = 0, now = 0, dt = 0.016, quick = 1;
    const SH = 16, shape = new Float32Array(SH), fast = new Float32Array(SH), slow = new Float32Array(SH);
    let novAvg = 0.08, lastTurn = -9, centHome = 0.5, jump = 0, warm = 0;
    const wave = new Float32Array(512);
    const pal = { low: [...defaults.low], mid: [...defaults.mid], high: [...defaults.high], w: [...(defaults.w || [1 / 3, 1 / 3, 1 / 3])] };
    const raw = (lo, hi) => {  // the loudest bin between two frequencies, 0..1
        if (!freq) return 0;
        let m = 0;
        for (let b = Math.max(1, Math.floor(lo / hz)); b <= Math.min(freq.length - 1, Math.ceil(hi / hz)); b++) m = Math.max(m, freq[b]);
        return m / 255;
    };
    const avg = (lo, hi) => {
        if (!freq) return 0;
        let s = 0, n = 0;
        for (let b = Math.max(1, Math.floor(lo / hz)); b <= Math.min(freq.length - 1, Math.ceil(hi / hz)); b++) { s += freq[b]; n++; }
        return n ? s / n / 255 : 0;
    };
    const ease = (from, to, up, down) => from + (to - from) * (1 - Math.exp(-dt * (to > from ? up : down)));

    const a = {
        live: 0, playing: false, bass: 0, mid: 0, high: 0, loud: 0, beat: 0, wave, palette: pal, shift: 0, hue: 0, turn: 0, novelty: 0,
        update(g) {
            const au = g.audio || {}, an = au.analyser;
            dt = g.reduce ? 1 : Math.min(0.05, g.dt || 0.016);
            now = g.now;
            // live sound from elsewhere (the Mac, through the helper) arrives a little late already:
            // there the rises are quicker, so the picture doesn't trail the ear further
            quick = au.quick || 1;
            a.playing = !!(au.playing && an);
            a.live = ease(a.live, a.playing ? 1 : 0, 4, 2.5);
            if (an) {
                if (!freq || freq.length !== an.frequencyBinCount) { freq = new Uint8Array(an.frequencyBinCount); time = new Uint8Array(an.fftSize); }
                an.getByteFrequencyData(freq);
                an.getByteTimeDomainData(time);
                hz = (an.context?.sampleRate || 48000) / 2 / freq.length;
            }
            const L = a.live;
            const idle = (k) => Math.max(0, 0.12 + 0.08 * Math.sin(now * (1.1 + k) + k * 3)) * (1 - L);
            a.bass = ease(a.bass, avg(35, 140) * L + idle(0), 22 * quick, 7);
            a.mid = ease(a.mid, avg(250, 2000) * L + idle(1), 18 * quick, 6);
            a.high = ease(a.high, avg(3000, 12000) * 1.6 * L + idle(2) * 0.6, 18 * quick, 6);
            a.loud = Math.min(1, (a.bass + a.mid + a.high) / 2.2);
            // a kick: the bass jumping well over its own recent average
            bassAvg += (a.bass - bassAvg) * (1 - Math.exp(-dt * 1.6));
            if (a.playing && a.bass - bassAvg > 0.12 && now - lastBeat > 0.22) { a.beat = 1; lastBeat = now; }
            a.beat *= Math.exp(-dt * 5);
            // the sound's character: its shape, quick and slow, and how far apart they are
            let aim = 0;
            if (a.playing && freq) {
                const f0 = Math.log(60), f1 = Math.log(12000);
                let sum = 0;
                for (let i = 0; i < SH; i++) { shape[i] = avg(Math.exp(f0 + ((f1 - f0) * i) / SH), Math.exp(f0 + ((f1 - f0) * (i + 1)) / SH)) + 1e-3; sum += shape[i]; }
                if (!warm) {  // a fresh start: the shape so far is just this one
                    let c = 0;
                    for (let i = 0; i < SH; i++) { fast[i] = slow[i] = shape[i] / sum; c += (slow[i] * i) / (SH - 1); }
                    centHome = c; novAvg = 0.15;
                }
                const kf = 1 - Math.exp(-dt / 0.12), ks = 1 - Math.exp(-dt / 2.5);
                let nov = 0, cf = 0, cs = 0;
                for (let i = 0; i < SH; i++) {
                    const v = shape[i] / sum;
                    fast[i] += (v - fast[i]) * kf; slow[i] += (v - slow[i]) * ks;
                    nov += Math.abs(fast[i] - slow[i]);
                    cf += (fast[i] * i) / (SH - 1); cs += (slow[i] * i) / (SH - 1);
                }
                warm = Math.min(1, warm + dt / 1.5 + 1e-6);  // the slow shape needs a moment to mean anything
                a.novelty = nov;
                if (warm >= 1 && a.loud > 0.1 && nov > novAvg * 1.7 + 0.1 && now - lastTurn > 1.2) {
                    lastTurn = now; a.turn = 1;
                    const step = 0.2 + Math.min(0.15, nov - novAvg);
                    jump += (cf >= cs ? 1 : -1) * step;
                    if (Math.abs(jump) > 0.45) jump -= Math.sign(jump) * 2 * step;  // at the end of the way, back the other way
                }
                novAvg += (nov - novAvg) * (1 - Math.exp(-dt / 5));
                centHome += (cs - centHome) * (1 - Math.exp(-dt / 20));
                aim = jump + Math.max(-0.25, Math.min(0.25, (cs - centHome) * 4));  // jumps, and slow slides
            } else warm = 0;
            jump *= Math.exp(-dt / 15);
            a.turn *= Math.exp(-dt * 1.5);
            a.shift = ease(a.shift, Math.max(-0.55, Math.min(0.55, aim)), 3, 3);
            a.hue = a.shift * 0.3;  // radians: at most about ten degrees
            // the waveform, or a slow swell when there's no sound
            for (let i = 0; i < 512; i++) {
                const v = time && L > 0.01 ? (time[Math.floor((i / 512) * time.length * 0.5)] - 128) / 128 : 0;
                wave[i] = v * L + (1 - L) * 0.25 * Math.sin(now * 1.6 + i * 0.045) * Math.sin(now * 0.7 + i * 0.011);
            }
            // the colours drift to the cover's
            const want = au.palette || defaults;
            for (const k of ['low', 'mid', 'high']) for (let j = 0; j < 3; j++) pal[k][j] = ease(pal[k][j], want[k][j], 3, 3);
            const ww = want.w || [1 / 3, 1 / 3, 1 / 3];
            for (let j = 0; j < 3; j++) pal.w[j] = ease(pal.w[j], ww[j], 3, 3);
        },
        // n bands, log-spaced from 40 Hz to 15 kHz, rising fast and falling slowly
        bands(out, up = 28, down = 7) {
            const n = out.length, f0 = Math.log(40), f1 = Math.log(15000), L = a.live;
            for (let i = 0; i < n; i++) {
                const lo = Math.exp(f0 + ((f1 - f0) * i) / n), hi = Math.exp(f0 + ((f1 - f0) * (i + 1)) / n);
                let v = raw(lo, hi);
                v = Math.max(0, (v - 0.1) / 0.9) ** 1.4 * (0.82 + 0.36 * (i / n));  // a little lift for the highs
                const idle = (0.1 + 0.07 * Math.sin(now * 1.4 - i * 0.3) + 0.04 * Math.sin(now * 2.7 + i * 0.8)) * (1 - L);
                out[i] = ease(out[i], Math.max(0, Math.min(1, v * L + idle)), up * quick, down);
            }
            return out;
        },
        // a colour along the palette, k from 0 to 1, as numbers: each colour takes as much of the
        // way as it has of the cover, blending into the next around where they meet
        colour(k) { return a.colourAt(k, a.shift, a.hue); },
        // the same, with a shift and turn of its own (one remembered from a moment ago)
        colourAt(k, shift, hue) {
            k += shift;
            k = k < 0 ? -k : k > 1 ? 2 - k : k;  // bounced back at the ends, so a shift always shows
            return turn(weighted(pal, k), hue);
        },
    };
    return a;
}

export function weighted(pal, k) {
    k = Math.max(0, Math.min(1, k));
    const [w0, w1] = pal.w || [1 / 3, 1 / 3, 1 / 3];
    const c0 = w0 / 2, c1 = w0 + w1 / 2, c2 = w0 + w1 + (1 - w0 - w1) / 2;  // where each is purest
    const [x, y, t] = k <= c0 ? [pal.low, pal.low, 0] : k <= c1 ? [pal.low, pal.mid, (k - c0) / (c1 - c0)] : k <= c2 ? [pal.mid, pal.high, (k - c1) / (c2 - c1)] : [pal.high, pal.high, 0];
    const e = t * t * (3 - 2 * t);
    return [x[0] + (y[0] - x[0]) * e, x[1] + (y[1] - x[1]) * e, x[2] + (y[2] - x[2]) * e];
}

// a colour turned round the colour wheel by a small angle (radians), keeping its brightness
export function turn(c, ang) {
    if (!ang) return c;
    const co = Math.cos(ang), si = Math.sin(ang), [r, g, b] = c;
    const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
    return [
        cl(r * (0.299 + 0.701 * co + 0.168 * si) + g * (0.587 - 0.587 * co + 0.33 * si) + b * (0.114 - 0.114 * co - 0.497 * si)),
        cl(r * (0.299 - 0.299 * co - 0.328 * si) + g * (0.587 + 0.413 * co + 0.035 * si) + b * (0.114 - 0.114 * co + 0.292 * si)),
        cl(r * (0.299 - 0.3 * co + 1.25 * si) + g * (0.587 - 0.588 * co - 1.05 * si) + b * (0.114 + 0.886 * co - 0.203 * si)),
    ];
}

export const rgba = (c, alpha = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha.toFixed(3)})`;
