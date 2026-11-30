// ./viz --live: the song that's playing, as a glowing ASCII spectrum and waveform.
//
// It reads the player's AnalyserNode (given with term.setAudio): bars for the frequencies, on a log
// scale from the bass up, with caps that fall back slowly, a dim reflection under them, and the
// waveform along the bottom. The bass makes the glow pulse. With nothing playing, the bars breathe
// low and it asks for a song. Its colours come from the cover of what's playing (setAudio's
// palette), easing from one song's to the next.
//
// Options: header: false leaves out the title and progress (when the page shows them itself).

import { clamp01 } from './engine.js';
import { weighted } from './audio.js';

const DEFAULT = { low: [40, 214, 255], mid: [255, 70, 210], high: [255, 138, 36], w: [1 / 3, 1 / 3, 1 / 3] };  // cyan, magenta, orange

const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

export function create(env, options = {}) {
    const header = options.header !== false;
    let freq = null, wave = null, levels = [], peaks = [], peakVel = [], live = 0, bassAvg = 0, pulse = 0;
    const pal = { low: [...DEFAULT.low], mid: [...DEFAULT.mid], high: [...DEFAULT.high], w: [...DEFAULT.w] };
    const heat = (k) => weighted(pal, k);

    return {
        frame(g) {
            const { cols, rows, t, dt } = g;
            const a = g.audio || {};
            // the colours drift to the cover's, over about half a second
            const want = a.palette || DEFAULT;
            for (const k of ['low', 'mid', 'high']) for (let j = 0; j < 3; j++) pal[k][j] += (want[k][j] - pal[k][j]) * Math.min(1, g.reduce ? 1 : dt * 3);
            for (let j = 0; j < 3; j++) pal.w[j] += ((want.w || DEFAULT.w)[j] - pal.w[j]) * Math.min(1, g.reduce ? 1 : dt * 3);
            const an = a.analyser;
            const playing = !!(a.playing && an);
            // fade between live and idle, so a pause lets the bars sink rather than vanish
            live += ((playing ? 1 : 0) - live) * Math.min(1, dt * 4);

            // ---- the layout: a header, the bars with their reflection, the waveform ----
            const x0 = 3, width = cols - 6;
            const bw = width >= 200 ? 3 : width >= 60 ? 2 : 1, gap = 1;
            const nBars = Math.max(8, Math.floor((width + gap) / (bw + gap)));
            const left = Math.floor((cols - (nBars * (bw + gap) - gap)) / 2);
            const top = header ? 7 : 2, base = Math.floor(rows * (header ? 0.66 : 0.7)), barH = base - top;
            const reflH = Math.floor(barH * 0.22);
            const waveY = Math.floor((base + reflH + rows - 1) / 2) + 1, waveA = Math.max(2, Math.floor((rows - 1 - base - reflH) / 2) - 1);
            if (levels.length !== nBars) { levels = new Array(nBars).fill(0); peaks = new Array(nBars).fill(0); peakVel = new Array(nBars).fill(0); }

            // ---- what to draw: the analyser's bins, grouped into bars on a log scale ----
            let bass = 0;
            if (an) {
                if (!freq || freq.length !== an.frequencyBinCount) { freq = new Uint8Array(an.frequencyBinCount); wave = new Uint8Array(an.fftSize); }
                an.getByteFrequencyData(freq);
                an.getByteTimeDomainData(wave);
                const hz = (an.context?.sampleRate || 48000) / 2 / freq.length;
                const f0 = Math.log(40), f1 = Math.log(15000);
                for (let i = 0; i < nBars; i++) {
                    const lo = Math.max(1, Math.floor(Math.exp(f0 + ((f1 - f0) * i) / nBars) / hz));
                    const hi = Math.max(lo + 1, Math.floor(Math.exp(f0 + ((f1 - f0) * (i + 1)) / nBars) / hz));
                    let s = 0;
                    for (let b = lo; b < hi && b < freq.length; b++) s = Math.max(s, freq[b]);
                    const v = clamp01((s / 255 - 0.12) / 0.88) ** 1.35 * (0.85 + 0.3 * (i / nBars));  // a little lift for the highs
                    levels[i] += ((playing ? v : 0) - levels[i]) * Math.min(1, dt * (v > levels[i] ? 30 : 9));
                }
                for (let b = 1; b < Math.min(freq.length, Math.ceil(150 / hz)); b++) bass = Math.max(bass, freq[b] / 255);
            }
            // idle: they breathe low, a slow wave running through them
            for (let i = 0; i < nBars; i++) {
                const idle = 0.08 + 0.05 * Math.sin(t * 1.6 - i * 0.35) + 0.02 * Math.sin(t * 3.1 + i * 0.9);
                if (!playing) levels[i] += (idle * (1 - live) - levels[i]) * Math.min(1, dt * 6);
            }
            // the bass makes the glow pulse: how far it is above its own average
            bassAvg += (bass - bassAvg) * Math.min(1, dt * 1.5);
            pulse = Math.max(pulse * Math.exp(-dt * 6), playing ? clamp01((bass - bassAvg) * 4) : 0);
            // the louder and fuller it is, the less glow: the screen must never burn out to white
            let fill = 0;
            for (let i = 0; i < nBars; i++) fill += levels[i];
            fill /= nBars;
            g.glow = Math.max(0.45, 0.95 + pulse * 0.08 - fill * 0.75);

            // ---- header: what's playing, and how far in ----
            const tr = a.track;
            const started = !!(tr && a.audio && (playing || a.audio.currentTime > 0));
            const dim = [120, 132, 150], bright = [236, 240, 248];
            if (!header) {
                // the page says what's playing
            } else if (started) {
                g.text(x0, 1, playing ? 'now playing' : 'paused', ...dim);
                const line = `${tr.title} - ${tr.artist}`;
                const shown = line.length > cols - x0 * 2 ? `${line.slice(0, cols - x0 * 2 - 3)}...` : line;
                g.text(x0, 2, shown, ...bright);
                const cur = a.audio.currentTime || 0, dur = Number.isFinite(a.audio.duration) && a.audio.duration > 0 ? a.audio.duration : 30;
                const times = ` ${fmt(cur)} / ${fmt(dur)}`;
                const barW = Math.max(6, cols - x0 * 2 - times.length - 2);
                const done = Math.round(clamp01(cur / dur) * barW);
                g.text(x0, 4, '[', ...dim);
                for (let i = 0; i < barW; i++) {
                    const c = i < done ? heat(i / barW) : dim;
                    g.set(x0 + 1 + i, 4, i < done ? (i === done - 1 ? '>' : '=') : '-', ...(i < done ? c : [60, 66, 80]));
                }
                g.text(x0 + 1 + barW, 4, `]${times}`, ...dim);
            } else {
                g.text(x0, 1, 'nothing playing', ...dim);
                g.text(x0, 2, 'pick a song from the playlist', ...bright);
                if (Math.floor(t * 2) % 2 === 0) g.set(x0 + 29, 2, '_', ...bright);
            }

            // ---- the bars, their caps and their reflection ----
            for (let i = 0; i < nBars; i++) {
                const h = levels[i] * barH;
                // caps: pushed up by the bar, then they fall, faster and faster
                if (h >= peaks[i]) { peaks[i] = h; peakVel[i] = 0; }
                else { peakVel[i] += dt * barH * 1.6; peaks[i] = Math.max(h, peaks[i] - peakVel[i] * dt); }
                const full = Math.floor(h);
                const x = left + i * (bw + gap);
                for (let r = 0; r < full; r++) {
                    const k = r / barH;  // colour by height: cyan at the bottom, magenta, orange at the top
                    const c = heat(k);
                    const ch = r === full - 1 ? '=' : k > 0.66 ? '#' : k > 0.33 ? '+' : ':';
                    for (let w = 0; w < bw; w++) g.set(x + w, base - 1 - r, ch, ...c);
                }
                if (h - full > 0.5) for (let w = 0; w < bw; w++) g.set(x + w, base - 1 - full, '.', ...heat(full / barH));
                const pr = Math.floor(peaks[i]);
                if (peaks[i] > 0.6 && pr > full) for (let w = 0; w < bw; w++) g.set(x + w, base - 1 - pr, '-', 230, 236, 248);
                // the reflection: the bottom of the bar, upside down and fading
                const rh = Math.min(reflH, Math.floor(h * 0.4));
                for (let r = 0; r < rh; r++) {
                    const c = heat(r / barH), f = 0.32 * (1 - r / reflH);
                    for (let w = 0; w < bw; w++) g.set(x + w, base + 1 + r, r < rh * 0.5 ? ':' : '.', c[0] * f, c[1] * f, c[2] * f);
                }
            }
            for (let x = left; x < left + nBars * (bw + gap) - gap; x++) g.set(x, base, '_', 70, 78, 96);

            // ---- the waveform: the sound itself, across the bottom ----
            if (waveY + waveA < rows) {
                let prev = null;
                for (let x = x0; x < cols - x0; x++) {
                    let v = 0;
                    if (wave && live > 0.01) v = ((wave[Math.floor(((x - x0) / (cols - 2 * x0)) * wave.length * 0.5)] - 128) / 128) * live;
                    v += (1 - live) * 0.18 * Math.sin(t * 2 + x * 0.22);
                    const y = waveY - Math.round(clamp01(Math.abs(v) * 1.6) * waveA * Math.sign(v));
                    const c = heat(clamp01(0.5 + v));
                    const f = 0.55 + 0.45 * live;
                    g.set(x, y, prev === null || prev === y ? '-' : prev > y ? '/' : '\\', c[0] * f, c[1] * f, c[2] * f);
                    // join steps, so it reads as one line
                    if (prev !== null) for (let yy = Math.min(prev, y) + 1; yy < Math.max(prev, y); yy++) g.set(x, yy, '|', c[0] * f * 0.8, c[1] * f * 0.8, c[2] * f * 0.8);
                    prev = y;
                }
            }
            return g.reduce ? 'still' : playing ? 'listening' : started ? 'paused' : 'waiting';
        },
    };
}
