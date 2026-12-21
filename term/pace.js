// Keeps something drawn on the graphics card smooth: when frames keep coming late, draw fewer pixels.
// `frame(ms)` takes the time since the last frame and says true when `q` (1 down to `min`: how sharp)
// has changed. If two steps down don't make it any faster, the pixels aren't what's slow (a phone
// saving its battery shows 30 frames a second whatever one does): back to sharp, and left alone.

export function pacer(min = 0.4) {
    let n = 0, sum = 0, late = 0, steps = 0, was = 0, settled = false;
    const it = {
        q: 1,
        restart() { n = sum = late = 0; },
        frame(ms) {
            if (settled || ms > 200) return false;  // a tab coming back, a debugger: not the card's doing
            n++; sum += ms; if (ms > 24) late++;
            if (n < 50) return false;
            const mean = sum / n, bad = late / n > 0.45;
            it.restart();
            if (!bad) return false;
            if (!steps) was = mean;
            if (steps === 2 && mean > was * 0.9) { it.q = 1; settled = true; return true; }
            if (it.q <= min) { settled = true; return false; }
            steps++;
            it.q = Math.max(min, it.q * 0.8);
            return true;
        },
    };
    return it;
}
