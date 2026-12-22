// The player: Apple's 30-second previews in a shuffled order, and what the music is doing right now.

const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
export const coverUrl = (t, px, type = 'webp') => (t?.art ? t.art.replace(/\/\d+x\d+bb\.\w+$/, `/${px}x${px}bb.${type}`) : '');

export function makePlayer(audio, tracks, { album = '', onTrack, onState, onFail }) {
    const history = [], shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    let queue = shuffle(tracks), want = false, misses = 0, ctx, gain = null, analyser = null, bins = null;
    let vol = Math.min(100, Math.max(0, parseInt(store.get('stole:vol') ?? '70', 10) || 0));
    const overHttp = location.protocol.startsWith('http');

    function graph() {
        if (ctx !== undefined) return;
        ctx = null;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try {
            ctx = new AC();
            if (navigator.audioSession) navigator.audioSession.type = 'playback';  // or iOS mutes it with the ring switch
            if (!overHttp) return;  // from a file the browser would give Web Audio silence
            const src = ctx.createMediaElementSource(audio);
            gain = ctx.createGain();
            src.connect(gain).connect(ctx.destination);
            analyser = ctx.createAnalyser();  // before the volume, so the page moves however quiet it is
            analyser.fftSize = 2048;
            analyser.smoothingTimeConstant = 0.55;
            src.connect(analyser);
            bins = new Uint8Array(analyser.frequencyBinCount);
            volume();
        } catch { gain = null; }
    }
    function volume() {
        const v = (vol / 100) ** 2;
        if (gain) { audio.volume = 1; gain.gain.setTargetAtTime(v, ctx.currentTime, 0.04); } else audio.volume = v;
    }
    volume();
    async function start() {
        graph();
        if (ctx?.state === 'suspended') ctx.resume();
        try { await audio.play(); } catch (e) { if (e.name === 'NotAllowedError') want = false; }
    }
    const me = {
        current: null,
        after: null,   // says which one comes next, if it isn't the shuffled playlist's turn
        get playing() { return !audio.paused; },
        get volume() { return vol; },
        set volume(v) { vol = Math.min(100, Math.max(0, Math.round(v))); volume(); store.set('stole:vol', String(vol)); },
        get length() { return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 30; },
        get time() { return audio.currentTime || 0; },
        seek(f) { try { audio.currentTime = Math.min(0.995, Math.max(0, f)) * me.length; } catch { /* nothing loaded yet */ } },
        load(t, go) {
            me.current = t;
            want = go;
            if (overHttp) audio.crossOrigin = 'anonymous';
            audio.src = t.file || t.preview;
            onTrack(t);
            if (go) start();
            if ('mediaSession' in navigator && 'MediaMetadata' in window) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album, artwork: t.art ? [{ src: coverUrl(t, 512, 'jpg'), sizes: '512x512', type: 'image/jpeg' }] : [] });
        },
        toggle() { if (audio.paused) { want = true; start(); } else { want = false; audio.pause(); } },
        play(t, after = null) {
            me.after = after;
            if (t === me.current) { if (audio.paused) me.toggle(); return; }
            if (me.current) history.push(me.current);
            queue = queue.filter((q) => q !== t);
            me.load(t, true);
        },
        next(go = want) {
            const own = me.after?.();
            if (me.current) history.push(me.current);
            if (own) { me.load(own, go); return; }
            me.after = null;
            if (!queue.length) queue = shuffle(tracks.filter((t) => t !== me.current));
            me.load(queue.shift(), go);
        },
        prev() {
            if (audio.currentTime > 3 || !history.length) { me.seek(0); return; }
            if (!me.after) queue.unshift(me.current);
            me.load(history.pop(), want);
        },
        // the loudness from `from` to `to` hertz, 0 to 1
        level(from, to) {
            if (!bins || audio.paused) return 0;
            const step = ctx.sampleRate / analyser.fftSize, a = Math.max(1, Math.round(from / step)), b = Math.max(a + 1, Math.round(to / step));
            let sum = 0;
            for (let i = a; i < b; i++) sum += bins[i];
            return sum / (b - a) / 255;
        },
        listen() { if (bins && !audio.paused) analyser.getByteFrequencyData(bins); },
    };
    audio.addEventListener('playing', () => { misses = 0; });
    for (const e of ['play', 'playing', 'pause']) audio.addEventListener(e, () => { onState(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing'; });
    audio.addEventListener('ended', () => me.next(true));
    audio.addEventListener('error', async () => {
        const t = me.current;
        if (!t || !audio.error) return;
        // preview links expire now and then; Apple's lookup has fresh ones
        if (!t.file && !t.refreshed) {
            t.refreshed = true;
            try {
                const res = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(t.id)}&country=de&entity=song`), fresh = (await res.json()).results?.find((r) => r.previewUrl)?.previewUrl;
                if (fresh && me.current === t) { t.preview = fresh; me.load(t, want); return; }
            } catch { /* then the next one */ }
        }
        if (me.current !== t) return;
        if (++misses > 4) { want = false; onState(); onFail('Playback isn’t working right now'); return; }
        if (want) { onFail(`${t.title} isn’t available, skipped`); me.next(want); }
    });
    if ('mediaSession' in navigator) for (const [a, fn] of [['play', () => { want = true; start(); }], ['pause', () => { want = false; audio.pause(); }], ['nexttrack', () => me.next(true)], ['previoustrack', () => me.prev()]]) { try { navigator.mediaSession.setActionHandler(a, fn); } catch { /* not supported */ } }
    return me;
}
