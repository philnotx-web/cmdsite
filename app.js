(() => {
    'use strict';

    const CONFIG = {
        timeZone: 'Europe/Berlin',
        discordId: '832332232982528000',
        // Discord doesn't tell anyone else whether an account has Nitro (not even Lanyard), so it's said here
        discordNitro: true,
        // what plays on the Mac and what was played come from the stole.cc Helper, through
        // Lanyard (Last.fm's API wants Pro now, even for the recent tracks)
    };

    // playlist.js provides the tracks; without it there's just the one local song
    const PLAYLIST = window.STOLE_PLAYLIST?.tracks?.length ? window.STOLE_PLAYLIST : {
        name: 'stole.cc', url: '',
        tracks: [{ id: 'local', title: 'Play Em Like Atari', artist: 'Vanish Boys', file: 'music.mp3' }],
    };

    // ---- helpers ------------------------------------------------------------------

    const $ = (s, el = document) => el.querySelector(s);
    const $$ = (s, el = document) => [...el.querySelectorAll(s)];
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const root = document.documentElement;
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const overHttp = location.protocol.startsWith('http');
    const testing = !overHttp || /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname);
    const store = {
        get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
        set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    };
    const fmtTime = (s) => {
        s = Math.max(0, Math.floor(s || 0));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    const fmtLong = (s) => {
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        return h ? `${h} h ${m} min` : `${m} min`;
    };
    const el = (tag, cls, text) => {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    };
    // Apple's artwork URLs take any size and format: …/512x512bb.jpg → …/300x300bb.webp (less than half the bytes)
    const coverUrl = (t, px, type = 'webp') => (t?.art ? t.art.replace(/\/\d+x\d+bb\.\w+$/, `/${px}x${px}bb.${type}`) : '');

    const toastEl = $('#toast');
    let toastTimer = 0;
    function toast(text) {
        toastEl.textContent = text;
        toastEl.classList.add('on');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('on'), 1800);
    }

    // sections below the first screen fade up once, as they scroll into view
    if ('IntersectionObserver' in window && !reduceMotion.matches) {
        const io = new IntersectionObserver((entries) => entries.forEach((e) => {
            if (!e.isIntersecting) return;
            e.target.classList.add('in');
            io.unobserve(e.target);
        }), { rootMargin: '0px 0px -12% 0px' });
        $$('.reveal').forEach((el) => io.observe(el));
    } else {
        $$('.reveal').forEach((el) => el.classList.add('in'));
    }

    // ---- theme ---------------------------------------------------------------------

    const THEMES = ['light', 'dark', 'sky', 'aurora', 'chrome', 'holo', 'cyber'];
    const systemDark = matchMedia('(prefers-color-scheme: dark)');
    const themeColor = $('meta[name="theme-color"]');
    let turntable = null;
    let miniEq = null;  // the little equalizer at the top left
    let wordmark = null;  // stole.cc as solid letters, over the flat ones
    let backdrop = null;  // the moving backdrop of the aurora, chrome and holo themes (bg.js)
    let world = null;     // and the 3D one of the cyber theme (cyber.js)

    function applyTheme(t, save) {
        root.dataset.theme = t;
        if (save) store.set('stole:theme', t);
        $$('.theme-pick').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.pick === t)));
        themeColor.content = getComputedStyle(root).getPropertyValue('--bg').trim();
        turntable?.setTheme(readTurntableColors());
        wordmark?.setTheme(readWordmarkColors());
        miniEq?.theme();
        backdrop?.theme(t);
        world?.theme(t);
    }
    function readTurntableColors() {
        const cs = getComputedStyle(root);
        const v = (n) => cs.getPropertyValue(n).trim();
        return {
            body: v('--tt-body'), mat: v('--tt-mat'), trim: v('--tt-trim'), accent: v('--accent'), arm: v('--tt-arm'),
            ink: v('--ink-3'), inkStrong: v('--ink-2'), metal: parseFloat(v('--tt-metal')), rough: parseFloat(v('--tt-rough')),
            dark: cs.colorScheme === 'dark' || cs.getPropertyValue('color-scheme').trim() === 'dark',
        };
    }
    function readWordmarkColors() {
        const cs = getComputedStyle(root);
        const v = (n) => cs.getPropertyValue(n).trim();
        return {
            ink: v('--wm-ink') || v('--ink'), dot: v('--wm-dot'), tld: v('--wm-tld'), side: v('--wm-side'),
            metal: parseFloat(v('--wm-metal')), rough: parseFloat(v('--wm-rough')), film: parseFloat(v('--wm-film')), thick: parseFloat(v('--wm-thick')),
            lit: parseFloat(v('--wm-lit')), sideLit: parseFloat(v('--wm-side-lit')), dark: cs.colorScheme === 'dark',
        };
    }
    // a new theme opens as a circle from where it was picked (or the middle, from the keyboard)
    function switchTheme(t, from) {
        if (t === root.dataset.theme) return;
        if (!document.startViewTransition || reduceMotion.matches) { applyTheme(t, true); return; }
        const x = from ? from.left + from.width / 2 : innerWidth / 2;
        const y = from ? from.top + from.height / 2 : innerHeight / 2;
        root.style.setProperty('--vt-x', `${x}px`);
        root.style.setProperty('--vt-y', `${y}px`);
        root.style.setProperty('--vt-r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
        document.startViewTransition(() => applyTheme(t, true));
    }
    const cycleTheme = () => switchTheme(THEMES[(THEMES.indexOf(root.dataset.theme) + 1) % THEMES.length]);
    $$('.theme-pick').forEach((b) => b.addEventListener('click', () => switchTheme(b.dataset.pick, b.getBoundingClientRect())));
    systemDark.addEventListener('change', () => {
        if (!THEMES.includes(store.get('stole:theme'))) applyTheme(systemDark.matches ? 'dark' : 'light', false);
    });
    applyTheme(root.dataset.theme || 'light', false);

    // ---- clock ---------------------------------------------------------------------

    const clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: CONFIG.timeZone, hour: '2-digit', minute: '2-digit' });
    function tickClock() { $('#clock').textContent = clockFmt.format(new Date()); }
    tickClock();
    setInterval(tickClock, 10000);

    // ---- contact -------------------------------------------------------------------

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            const ta = el('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;opacity:0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            ta.remove();
            return ok;
        }
    }
    $$('[data-copy]').forEach((btn) => btn.addEventListener('click', async () => {
        const ok = await copyText(btn.dataset.copy);
        toast(ok ? `Copied ${btn.dataset.copyName || btn.dataset.copy}` : 'Couldn’t copy');
        if (!ok) return;
        btn.textContent = 'Copied';
        btn.classList.add('is-done');
        setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('is-done'); }, 1400);
    }));

    // ---- audio ---------------------------------------------------------------------

    const audio = $('#audio');
    const deck = $('.deck');
    const player = $('.player');
    const playBtn = $('#playBtn');
    const seek = $('#seek');
    const volIn = $('#vol');
    const tCur = $('#tCur');
    const tDur = $('#tDur');

    let playing = false;  // what the element is doing
    let wantPlay = false; // what the listener asked for; survives track changes and load errors
    let seeking = false;

    let actx; // undefined = not tried yet, null = unavailable
    let gain = null;
    // what the terminal's visualizer reads; sink is the terminal, once it's there
    const termAudio = { analyser: null, audio, playing: false, track: null, sink: null };
    const syncTermAudio = (part) => { Object.assign(termAudio, part); termAudio.sink?.setAudio(part); miniEq?.wake(); };

    function ensureAudioGraph() {
        if (actx !== undefined) return;
        actx = null;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try {
            actx = new AC();
        } catch {
            actx = null;
            return;
        }
        // iOS mutes Web Audio with the ring switch unless the page says it plays media, like the music
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
        // from file:// the browser treats audio as cross-origin and Web Audio would output silence
        if (!overHttp) return;
        try {
            const src = actx.createMediaElementSource(audio);
            gain = actx.createGain();
            src.connect(gain).connect(actx.destination);
            applyVolume();
            // before the volume, so the visualizer shows the music however loud it's turned
            const analyser = actx.createAnalyser();
            analyser.fftSize = 2048;
            analyser.smoothingTimeConstant = 0.72;
            src.connect(analyser);
            syncTermAudio({ analyser });
        } catch {
            gain = null;
        }
    }

    // volume goes through a GainNode when available, because iOS ignores audio.volume
    let vol = clamp(parseInt(store.get('stole:vol') ?? '70', 10) || 0, 0, 100);
    volIn.value = vol;
    const paintRange = (input) => input.style.setProperty('--p', `${(input.value - input.min) / (input.max - input.min) * 100}%`);
    paintRange(volIn);
    function applyVolume() {
        const v = (vol / 100) ** 2;
        if (gain) { audio.volume = 1; gain.gain.setTargetAtTime(v, actx.currentTime, .04); }
        else audio.volume = v;
    }
    applyVolume();
    function setVol(v, from) {
        vol = clamp(Math.round(v), 0, 100);
        volIn.value = vol;
        paintRange(volIn);
        applyVolume();
        store.set('stole:vol', String(vol));
        if (from !== 'deck') turntable?.setVolume(vol / 100); // the fader on the deck follows
    }
    volIn.addEventListener('input', () => setVol(+volIn.value));

    async function play() {
        ensureAudioGraph();
        if (actx && actx.state === 'suspended') actx.resume();
        try { await audio.play(); }
        catch (err) { if (err.name === 'NotAllowedError') wantPlay = false; } // load failures arrive as 'error' events
    }

    function toggle() {
        if (audio.paused) { wantPlay = true; play(); }
        else { wantPlay = false; audio.pause(); }
    }

    function setPlaying(p) {
        playing = p;
        syncTermAudio({ playing: p });
        player.classList.toggle('is-playing', p);
        document.body.classList.toggle('is-playing-page', p);
        playBtn.setAttribute('aria-label', p ? 'Pause' : 'Play');
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = p ? 'playing' : 'paused';
        turntable?.setPlaying(p);
        wordmark?.setPlaying(p);
        flatRecord.classList.toggle('is-spinning', p && !turntable && !reduceMotion.matches);
    }

    function duration() {
        return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (current?.preview && !current.file ? 30 : (current?.ms || 0) / 1000);
    }

    function renderTime() {
        const d = duration();
        const t = audio.currentTime || 0;
        tCur.textContent = fmtTime(t);
        tDur.textContent = fmtTime(d);
        if (!seeking) {
            seek.value = d ? Math.round((t / d) * 1000) : 0;
            paintRange(seek);
        }
        turntable?.setProgress(d ? t / d : 0, d);
    }

    audio.addEventListener('play', () => setPlaying(true));
    audio.addEventListener('playing', () => { errorStreak = 0; setPlaying(true); });
    audio.addEventListener('pause', () => setPlaying(false));
    audio.addEventListener('timeupdate', renderTime);
    audio.addEventListener('loadedmetadata', () => { seek.disabled = false; renderTime(); });
    audio.addEventListener('ended', () => nextTrack(true));
    audio.addEventListener('error', onAudioError);

    seek.addEventListener('input', () => {
        seeking = true;
        paintRange(seek);
        tCur.textContent = fmtTime((seek.value / 1000) * duration());
    });
    seek.addEventListener('change', () => {
        const d = duration();
        if (d) audio.currentTime = (seek.value / 1000) * d;
        seeking = false;
        renderTime();
    });

    playBtn.addEventListener('click', toggle);
    $('#nextBtn').addEventListener('click', () => nextTrack());
    $('#prevBtn').addEventListener('click', prevTrack);

    // ---- playlist: random from the first song on ------------------------------------

    const tracks = PLAYLIST.tracks.map((t, i) => ({ ...t, no: i + 1 }));
    const history = [];
    let queue = [];
    let current = null;
    let errorStreak = 0;
    let wall = null;       // the wall of covers (set up with the playlist below)
    let liveSync = null;   // keeps the live strip's button in step with what plays (set up below)
    let liveFromLanyard = null;  // the helper's "what plays", read with the Discord status (set up below)
    let playedFromLanyard = null;  // the helper's "what was played", read the same way (set up below)

    function shuffle(list) {
        for (let i = list.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [list[i], list[j]] = [list[j], list[i]];
        }
        return list;
    }

    const npArt = $('#npArt');
    const flatRecord = $('#flatRecord');
    const flatLabel = $('#flatLabel');

    function renderTrackInfo() {
        const t = current;
        syncTermAudio({ track: t });
        // the visualizer takes its colours from the cover
        import('./term/palette.js')
            .then(({ coverPalette }) => coverPalette(coverUrl(t, 100), t.accent || t.fg))
            .then((palette) => { if (current === t) syncTermAudio({ palette }); })
            .catch(() => {});
        $('#npTitle').textContent = t.title;
        $('#npArtist').textContent = t.artist;
        const art = coverUrl(t, 160);
        if (art) npArt.src = art; else npArt.removeAttribute('src');
        if (art) flatLabel.src = coverUrl(t, 300);
        renderPlayedInfo();
        plRows.forEach((r) => r.classList.toggle('is-current', r._track === t));
        wall?.mark();
        liveSync?.();
        // the title and artist slide in fresh for each song
        const npText = $('.np-text');
        npText.classList.remove('is-new');
        void npText.offsetWidth;
        npText.classList.add('is-new');
        if ('mediaSession' in navigator && 'MediaMetadata' in window) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: t.title,
                artist: t.artist,
                album: PLAYLIST.name,
                artwork: t.art ? [{ src: coverUrl(t, 512, 'jpg'), sizes: '512x512', type: 'image/jpeg' }] : [],
            });
        }
    }

    function loadTrack(t, autoplay) {
        const first = current === null;
        const changed = current !== t;
        current = t;
        if (!queue.length) queue = shuffle(tracks.filter((x) => x !== t));
        wantPlay = autoplay;
        seek.disabled = true;
        seek.value = 0;
        paintRange(seek);
        if (overHttp) audio.crossOrigin = 'anonymous'; // Apple's preview CDN allows it, so the volume can go through Web Audio
        audio.src = t.file || t.preview;
        renderTrackInfo();
        renderTime();
        if (changed) turntable?.setTrack(t, !first);
        if (autoplay) play();
        turntable?.preload(queue[0]);
    }

    function nextTrack(autoplay = wantPlay) {
        if (current) history.push(current);
        if (!queue.length) queue = shuffle(tracks.filter((t) => t !== current));
        loadTrack(queue.shift(), autoplay);
    }

    function prevTrack() {
        if (audio.currentTime > 3 || !history.length) {
            audio.currentTime = 0;
            renderTime();
            return;
        }
        queue.unshift(current);
        loadTrack(history.pop(), wantPlay);
    }

    function playTrack(t) {
        if (t === current) {
            if (audio.paused) { wantPlay = true; play(); }
            return;
        }
        if (current) history.push(current);
        queue = queue.filter((q) => q !== t);
        loadTrack(t, true);
    }

    // preview links expire now and then; Apple's lookup API hands out fresh ones
    async function freshPreview(id) {
        try {
            const res = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&country=de&entity=song`);
            const data = await res.json();
            return data.results?.find((r) => r.previewUrl)?.previewUrl || null;
        } catch {
            return null;
        }
    }

    async function onAudioError() {
        const t = current;
        if (!t || !audio.error) return;
        if (!t.file && !t.refreshed) {
            t.refreshed = true;
            const fresh = await freshPreview(t.id);
            if (fresh && current === t) {
                t.preview = fresh;
                loadTrack(t, wantPlay);
                return;
            }
        }
        if (++errorStreak > 4) { wantPlay = false; setPlaying(false); toast('Playback isn’t working right now'); return; }
        toast(`${t.title} isn’t available · skipped`);
        nextTrack(wantPlay);
    }

    if ('mediaSession' in navigator) {
        const ms = navigator.mediaSession;
        const on = (a, fn) => { try { ms.setActionHandler(a, fn); } catch { /* not supported */ } };
        on('play', () => { wantPlay = true; play(); });
        on('pause', () => { wantPlay = false; audio.pause(); });
        on('nexttrack', () => nextTrack(true));
        on('previoustrack', prevTrack);
    }

    // ---- the playlist: a grid of covers, folded to a few rows until it's opened ----------

    const plList = $('#plList');
    const plWrap = $('#plWrap');
    const plMore = $('#plMore');
    const plRows = tracks.map((t, i) => {
        const li = el('li');
        li.style.setProperty('--i', String(i % 24));
        const card = el('button', 'song');
        card.type = 'button';
        card._track = t;
        const cover = el('span', 'song-cover');
        const art = el('img');
        art.alt = '';
        art.width = art.height = 300;
        art.loading = 'lazy';
        art.decoding = 'async';
        if (t.art) { art.src = coverUrl(t, 300); art.srcset = `${coverUrl(t, 300)} 1x, ${coverUrl(t, 600)} 2x`; }
        if (t.bg) cover.style.background = t.bg;
        cover.append(art, el('span', 'song-play'));
        const text = el('span', 'song-text');
        // the name a screen reader says is what's written: "Wrist Cry by Bladee"
        text.append(el('span', 'song-title', t.title), el('span', 'sr-only', ' by '), el('span', 'song-artist', t.artist));
        card.append(cover, text);
        card.addEventListener('click', () => playTrack(t));
        card.addEventListener('pointerenter', () => turntable?.preload(t), { passive: true });
        li.appendChild(card);
        plList.appendChild(li);
        return card;
    });

    const plEmpty = el('li', 'pl-empty', 'No songs match');
    plEmpty.hidden = true;
    plList.appendChild(plEmpty);

    $('#plName').textContent = PLAYLIST.name;
    $('#plMeta').textContent = `${tracks.length} songs · ${fmtLong(tracks.reduce((s, t) => s + (t.ms || 0), 0) / 1000)}`;
    const plOpen = $('#plOpen');
    if (PLAYLIST.url) plOpen.href = PLAYLIST.url; else plOpen.hidden = true;

    const crate = plWrap.closest('.crate');
    let columns = 0;
    function measureFold() {
        const first = plList.firstElementChild;
        if (!first || !first.offsetHeight) return;  // the grid is hidden (the wall is showing): keep the last measure
        const n = getComputedStyle(plList).gridTemplateColumns.split(' ').length;
        if (n !== columns) { columns = n; plRows.forEach((card, i) => card.parentElement.style.setProperty('--c', String((i % n) / n))); }
        const gap = parseFloat(getComputedStyle(plList).rowGap) || 0;
        // set on the whole section: the terminal beside the grid is as tall as the folded grid
        crate.style.setProperty('--fold', `${Math.round(first.offsetHeight * 2.6 + gap * 2)}px`);
    }
    if ('ResizeObserver' in window) new ResizeObserver(measureFold).observe(plList);
    measureFold();

    // under the mouse a cover leans towards the pointer, with the light sliding over it
    if (matchMedia('(hover: hover)').matches && !reduceMotion.matches) {
        let cover = null, box = null;
        plList.addEventListener('pointermove', (e) => {
            if (e.pointerType !== 'mouse') return;
            const song = e.target.closest('.song');
            if (!song) { cover = null; return; }
            // measured once per cover (the button, which doesn't lean), and again after scrolling
            if (cover !== song.firstElementChild) { cover = song.firstElementChild; box = song.getBoundingClientRect(); }
            const x = clamp((e.clientX - box.left) / box.width, 0, 1), y = clamp((e.clientY - box.top) / box.width, 0, 1);
            cover.style.setProperty('--ry', `${((x - .5) * 26).toFixed(1)}deg`);
            cover.style.setProperty('--rx', `${((.5 - y) * 22).toFixed(1)}deg`);
            cover.style.setProperty('--gx', `${(x * 100).toFixed(0)}%`);
            cover.style.setProperty('--gy', `${(y * 100).toFixed(0)}%`);
        }, { passive: true });
        addEventListener('scroll', () => { cover = null; }, { passive: true });
    }

    // opening and folding the grid: its height glides between the two
    function setOpen(open, animate = true) {
        const from = plWrap.getBoundingClientRect().height;
        plWrap.classList.toggle('is-open', open);
        plMore.textContent = open ? 'Show less' : `Show all ${tracks.length} songs`;
        plMore.setAttribute('aria-expanded', String(open));
        if (!animate || reduceMotion.matches || !plWrap.animate) return;
        const to = plWrap.getBoundingClientRect().height;
        plWrap.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 380, easing: 'cubic-bezier(.65, 0, .35, 1)' });
    }
    plMore.addEventListener('click', () => {
        const open = !plWrap.classList.contains('is-open');
        setOpen(open);
        if (!open) plWrap.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    });
    setOpen(false, false);

    // the filter looks through titles, artists and albums ("eversince" finds the whole album).
    // Case, accents, spaces and punctuation don't count, and with several words each has to be
    // found somewhere (in any order): "bladee ever" finds Bladee's songs on Eversince.
    const fold = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
    const haystack = new Map(plRows.map((card) => [card, fold(`${card._track.title} ${card._track.artist} ${card._track.album || ''}`)]));
    $('#plFilter').addEventListener('input', (e) => {
        const raw = e.target.value.trim();
        const whole = fold(raw), words = raw.split(/\s+/).map(fold).filter(Boolean);
        let shown = 0;
        plRows.forEach((card) => {
            const h = haystack.get(card);
            const hit = !whole || h.includes(whole) || (words.length > 1 && words.every((w) => h.includes(w)));
            card.parentElement.hidden = !hit;
            if (hit) shown++;
        });
        plEmpty.hidden = shown > 0;
        plWrap.classList.toggle('is-filtered', !!whole); // a search shows every match, folded or not
        plMore.hidden = !!whole;
    });

    // ---- the wall: the same songs as covers in 3D ---------------------------------------------
    // A row of covers in perspective, the one in the middle facing you: drag it, swipe it, use the
    // arrow keys or the slider; a click on a side cover brings it to the middle, a click on the
    // middle one plays it. It shows the songs the filter lets through, and marks the one playing.
    // Only the covers near the middle are on the page at once.

    wall = (() => {
        const box = $('#wall'), stage = $('#wallStage'), scrub = $('#wallScrub'), main = $('.crate-main');
        const info = $('.wall-info'), wTitle = $('#wallTitle'), wArtist = $('#wallArtist');
        const R = 8;
        let items = [], pos = 0, target = 0, raf = 0, last = 0, center = -1, drag = null, wheel = 0, on = false;
        const slots = Array.from({ length: R * 2 + 1 }, () => {
            const b = el('button', 'wall-item');
            b.type = 'button';
            b.tabIndex = -1;
            const img = el('img');
            img.alt = '';
            img.decoding = 'async';
            img.draggable = false;
            b.appendChild(img);
            stage.appendChild(b);
            b._i = -1;
            return b;
        });
        const coverPx = () => parseFloat(getComputedStyle(box).getPropertyValue('--cover')) || 260;
        function layout() {
            const base = Math.round(pos), cover = coverPx();
            const gap = cover * 0.66, side = cover * 0.26;
            slots.forEach((b, k) => {
                const i = base + k - R;
                if (i < 0 || i >= items.length) { b.style.visibility = 'hidden'; b._i = -1; return; }
                const t = items[i], d = i - pos, a = Math.abs(d), sgn = Math.sign(d);
                const big = a < 1.6;
                if (b._i !== i || b._big !== big) {
                    b._i = i; b._big = big;
                    b.firstChild.src = coverUrl(t, big ? 600 : 300);
                    b.setAttribute('aria-label', `${t.title} by ${t.artist}`);
                }
                const x = a < 1 ? d * gap : sgn * (gap + (a - 1) * side);
                const rot = -Math.max(-1, Math.min(1, d)) * 58;
                const z = -Math.min(a, 1) * 250 - Math.max(0, a - 1) * 46;
                b.style.visibility = '';
                b.style.transform = `translate3d(${x.toFixed(1)}px, 0, ${z.toFixed(1)}px) rotateY(${rot.toFixed(2)}deg)`;
                b.style.zIndex = String(1000 - Math.round(a * 10));
                b.style.opacity = a > R - 1.5 ? String(Math.max(0, (R - a) / 1.5).toFixed(2)) : '1';
                b.style.setProperty('--shade', (Math.min(1, a) * 0.4).toFixed(2));
                b.classList.toggle('is-center', a < 0.5);
                b.classList.toggle('is-current', t === current);
            });
            const ci = Math.max(0, Math.min(items.length - 1, Math.round(pos)));
            if (items[ci] && ci !== center) {
                center = ci;
                wTitle.textContent = items[ci].title;
                wArtist.textContent = items[ci].artist;
                info.classList.remove('is-new'); void info.offsetWidth; info.classList.add('is-new');
                scrub.value = String(ci);
                box.setAttribute('aria-activedescendant', '');
                box.setAttribute('aria-label', `Covers: ${items[ci].title} by ${items[ci].artist} (${ci + 1} of ${items.length}). Arrow keys move, Enter plays.`);
            }
            if (!items.length) { wTitle.textContent = 'No songs match'; wArtist.textContent = ''; }
        }
        function frame(ts) {
            raf = 0;
            const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016);
            last = ts;
            if (!drag) pos += (target - pos) * (1 - Math.exp(-dt * (reduceMotion.matches ? 80 : 9)));
            layout();
            if (drag || Math.abs(target - pos) > 0.002) raf = requestAnimationFrame(frame);
            else { pos = target; layout(); last = 0; }
        }
        const kick = () => { if (!raf && on) raf = requestAnimationFrame(frame); };
        const go = (i) => { target = Math.max(0, Math.min(items.length - 1, Math.round(i))); kick(); };
        function build() {
            items = plRows.filter((c) => !c.parentElement.hidden).map((c) => c._track);
            scrub.max = String(Math.max(0, items.length - 1));
            target = Math.max(0, Math.min(items.length - 1, target));
            pos = Math.max(0, Math.min(Math.max(0, items.length - 1), pos));
            center = -1;
            for (const b of slots) b._i = -1;
            layout();
        }
        // drag (with a fling) and click; the pointer is only captured once it really drags
        box.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || e.target === scrub) return;
            drag = { x: e.clientX, from: pos, v: 0, t: performance.now(), moved: false, id: e.pointerId, last: pos };
            kick();
        });
        box.addEventListener('pointermove', (e) => {
            if (!drag || e.pointerId !== drag.id) return;
            const dx = e.clientX - drag.x;
            if (!drag.moved && Math.abs(dx) > 5) { drag.moved = true; box.setPointerCapture(e.pointerId); box.classList.add('is-dragging'); }
            if (!drag.moved) return;
            const np = Math.max(-0.45, Math.min(items.length - 0.55, drag.from - dx / (coverPx() * 0.42)));
            const now = performance.now();
            drag.v = ((np - drag.last) / Math.max(1, now - drag.t)) * 1000;
            drag.t = now; drag.last = np;
            pos = np;
        });
        const end = (e) => {
            if (!drag || e.pointerId !== drag.id) return;
            const d = drag;
            drag = null;
            box.classList.remove('is-dragging');
            if (d.moved) { go(pos + Math.max(-6, Math.min(6, d.v * 0.16))); return; }
            const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.wall-item');
            if (!hit || hit._i < 0) { kick(); return; }
            if (Math.abs(hit._i - pos) < 0.5) playTrack(items[hit._i]); else go(hit._i);
        };
        box.addEventListener('pointerup', end);
        box.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) { drag = null; box.classList.remove('is-dragging'); go(pos); } });
        // a sideways swipe on a trackpad moves it; the page still scrolls up and down
        box.addEventListener('wheel', (e) => {
            if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
            e.preventDefault();
            wheel += e.deltaX;
            if (Math.abs(wheel) > 40) { go(target + Math.sign(wheel)); wheel = 0; }
        }, { passive: false });
        box.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(target + (e.key === 'ArrowRight' ? 1 : -1)); }
            else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); go(e.key === 'Home' ? 0 : items.length - 1); }
            else if (e.key === 'Enter' && items[Math.round(pos)]) { e.preventDefault(); playTrack(items[Math.round(pos)]); }
        });
        scrub.addEventListener('input', () => go(+scrub.value));
        addEventListener('resize', () => { if (on) layout(); });
        return {
            show(yes) {
                on = yes;
                box.hidden = !yes;
                main.classList.toggle('is-wall', yes);
                if (!yes) return;
                build();
                // start at the song that's on
                const at = items.indexOf(current);
                if (at >= 0) { target = at; pos = Math.max(0, at - 3); }
                kick();
            },
            refresh() { if (on) { build(); kick(); } },
            mark() {
                if (!on) return;
                layout();
                const at = items.indexOf(current);
                if (at >= 0 && Math.abs(at - target) > 0) go(at);
            },
        };
    })();
    $('#plFilter').addEventListener('input', () => wall.refresh());

    // grid or wall: the choice is kept
    function setView(v, save = true) {
        $$('.vp').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.view === v)));
        wall.show(v === 'wall');
        if (save) store.set('stole:view', v);
    }
    $$('.vp').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
    setView(store.get('stole:view') === 'wall' ? 'wall' : 'grid', false);

    // ---- the turntable ---------------------------------------------------------------
    // turntable.js is the 3D record player (three.js, bundled). Without WebGL, or if it fails
    // to load, the flat record stays and still plays and pauses on a tap.

    const ttHost = $('#tt');
    flatRecord.addEventListener('click', toggle);

    // the 3D deck is the heaviest file here (three.js): it loads once the page has shown itself, the
    // browser has a quiet moment and the deck is (nearly) on screen, so the words and the playlist come
    // first; the flat record stands in. On a phone, where it sits below the contacts, that's once the
    // page is scrolled towards it.
    const nearScreen = (el) => new Promise((ok) => {
        if (!('IntersectionObserver' in window)) { ok(); return; }
        const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { io.disconnect(); ok(); } }, { rootMargin: '240px 0px' });
        io.observe(el);
    });
    const deckModule = new Promise((ok) => (document.readyState === 'complete' ? ok() : addEventListener('load', ok, { once: true })))
        .then(() => nearScreen(ttHost))
        .then(() => new Promise((ok) => (window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 900 }) : setTimeout(ok, 200))))
        .then(() => import('./turntable.js'));

    // the little equalizer at the top left: the music while it plays, the name in characters when it doesn't
    // the backdrop is loaded only for a theme that has one, and kept once it is
    const wantBackdrop = (t) => {
        if (backdrop || !['aurora', 'chrome', 'holo'].includes(t)) return;
        backdrop = { theme() {}, scroll() {} };  // a stand-in until the module is here
        import('./bg.js').then(({ createBackdrop }) => {
            backdrop = createBackdrop({ audio: termAudio, reduceMotion });
            backdrop.theme(root.dataset.theme);
            backdrop.scroll(way.now);
        }).catch(() => { backdrop = null; });
    };
    const wantWorld = (t) => {
        if (world || t !== 'cyber') return;
        world = { theme() {}, scroll() {} };
        import('./cyber.js').then(({ createCyber }) => {
            world = createCyber({ audio: termAudio, reduceMotion });
            world.scroll(way.now);
            world.theme(root.dataset.theme);
        }).catch(() => { world = null; });
    };
    wantBackdrop(root.dataset.theme);
    wantWorld(root.dataset.theme);
    new MutationObserver(() => { wantBackdrop(root.dataset.theme); wantWorld(root.dataset.theme); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

    import('./mini-eq.js')
        .then(({ createMiniEq }) => { miniEq = createMiniEq($('#miniEq'), { reduceMotion, audio: termAudio }); })
        .catch(() => {});

    let markDeckUp;
    const deckUp = new Promise((ok) => { markDeckUp = ok; });
    deckModule
        .then(({ createTurntable }) => createTurntable(ttHost, {
            onToggle: toggle, colors: readTurntableColors(), reduceMotion, audio: termAudio,
            volume: vol / 100, onVolume: (v) => setVol(v * 100, 'deck'), onParts: (k, at) => showParts(k, at),
        }))
        .then((tt) => {
            turntable = tt;
            if (current) { tt.setTrack(current, false); renderPlayedInfo(); renderTime(); }
            tt.setPlaying(playing);
            flatRecord.classList.remove('is-spinning');
            // shown once the first record is on, cover and all (or after a moment, if the cover is slow)
            Promise.race([tt.ready, new Promise((ok) => setTimeout(ok, 1500))])
                .then(() => requestAnimationFrame(() => { ttHost.classList.add('is-3d'); markDeckUp(); }));
            setTimeout(() => way.on(moveDeck), 950); // once it has turned in
        })
        .catch((err) => {
            console.warn('3D turntable unavailable:', err);
            ttHost.classList.add('no-3d'); // the flat record
            $('.hero').classList.add('no-scene');
            flatRecord.classList.toggle('is-spinning', playing && !reduceMotion.matches);
        });

    // ---- the way down the page ------------------------------------------------------------------
    // Where the page is scrolled to, as the 3D things want it: dive goes 0 to 1 over the first part,
    // rise 0 to 1 over the last stretch. The places are measured when the layout changes, not while
    // scrolling, so a scroll never has to wait for the layout.

    const way = (() => {
        const now = { dive: 0, rise: 0, px: 0 };
        const listeners = new Set();
        let crateTop = 1, end = 1, vh = innerHeight, queued = false;
        function measure() {
            vh = innerHeight;
            crateTop = $('.crate').getBoundingClientRect().top + scrollY;
            end = Math.max(1, root.scrollHeight - vh);
            measureStage();
            update();
        }
        function update() {
            queued = false;
            const y = scrollY;
            now.px = y;
            now.dive = clamp(y / Math.max(1, crateTop - vh * .3), 0, 1);
            now.rise = clamp(1 - (end - y) / Math.min(vh * 1.25, end * .5), 0, 1);
            listeners.forEach((fn) => fn(now));
        }
        const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
        addEventListener('scroll', queue, { passive: true });
        addEventListener('resize', measure, { passive: true });
        if ('ResizeObserver' in window) new ResizeObserver(measure).observe(document.body);
        requestAnimationFrame(measure);
        return { now, on(fn) { listeners.add(fn); fn(now); } };
    })();
    // the wordmark, once the deck is up: the letters push out of the page and stand there solid
    // (not for whoever asked for less motion: they keep the flat ones)
    deckModule.then(async ({ createWordmark }) => {
        if (reduceMotion.matches) return;
        await Promise.race([deckUp, new Promise((ok) => setTimeout(ok, 3000))]);
        await document.fonts?.ready;
        wordmark = createWordmark($('.wordmark'), { colors: readWordmarkColors(), reduceMotion, audio: termAudio });
        await wordmark.show();
        wordmark.setPlaying(playing);
        let tall = 1;
        const size = () => { tall = $('.wordmark').offsetHeight * 2.4; };
        size();
        addEventListener('resize', size, { passive: true });
        way.on(({ px }) => wordmark.setAway(px / tall));
    }).catch((err) => { wordmark = null; console.warn('3D wordmark unavailable:', err); });

    // ---- the deck and the scrolling -------------------------------------------------------------
    // Beside the words (wide screens) it stays where it is while they scroll away, and comes apart
    // layer by layer: from the record down to the feet, each with its name, then back together before
    // the playlist comes. On phones it's in pieces as it comes up the screen, puts itself together on
    // the way to the middle, and turns a little as it leaves.

    const sceneQuery = matchMedia('(min-width: 961px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)');
    const narrowQuery = matchMedia('(max-width: 960px), (hover: none)');
    const ease = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
    const stage = { from: 0, to: 1, extra: 0, textEnd: 0, top: 0, h: 1 };
    function measureStage() {
        const y = scrollY, hero = $('.hero'), box = hero.getBoundingClientRect(), cs = getComputedStyle(hero);
        const h = player.offsetHeight;
        stage.from = box.top + y + parseFloat(cs.paddingTop) - 16;
        stage.to = Math.max(stage.from + 1, box.bottom + y - parseFloat(cs.paddingBottom) - h - 16);
        stage.h = ttHost.offsetHeight;
        stage.top = ttHost.getBoundingClientRect().top + y;
        const last = $('.hero-text').lastElementChild.getBoundingClientRect();
        stage.textEnd = last.bottom + y;
        // the room under the player: the canvas reaches down into it, and the player's card moves there
        const extra = sceneQuery.matches ? clamp(innerHeight - 32 - h, 0, 260) : 0;
        if (extra !== stage.extra) {
            stage.extra = extra;
            player.style.setProperty('--room', `${extra}px`);
            turntable?.refit();
        }
    }
    const partList = [
        ['record', 'Record', () => (current ? `${current.title}, ${current.artist}. The cover is pressed right into it.` : '')],
        ['mat', 'Slipmat', () => 'Felt, so the record can glide.'],
        ['platter', 'Platter', () => 'Turned aluminium at 33⅓ rpm. The dots on its rim are for checking the speed.'],
        ['body', 'Top plate', () => 'The screen shows the song, the fader is the volume.'],
        ['board', 'Motor', () => 'Twelve coils, no belt.'],
        ['base', 'Base', () => 'Four feet and the light.'],
    ];
    const partsBox = $('#ttParts');
    const parts = partList.map(([id, name, text]) => {
        const box = el('div', 'tt-part'), line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'), dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        const words = el('span', 'tt-part-text');
        box.append(el('b', '', name), words);
        dot.setAttribute('r', '3');
        return { id, box, words, text, line, dot, on: false };
    });
    {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        parts.forEach((p) => { svg.append(p.line, p.dot); });
        partsBox.append(svg, ...parts.map((p) => p.box));
    }
    // called by the deck after each picture while it's apart: where each layer is on its canvas
    function showParts(k, at) {
        const wide = sceneQuery.matches && k > .3;
        if (partsBox.hidden === wide) {
            partsBox.hidden = !wide;
            if (wide) parts.forEach((p) => { p.words.textContent = p.text(); });
        }
        if (!wide) return;
        const room = stage.h + stage.extra, left = -partsBox.offsetLeft - (ttHost.offsetLeft + player.offsetLeft - $('.hero-text').offsetLeft);
        const under = stage.textEnd - scrollY - ttHost.getBoundingClientRect().top; // where the words above end
        parts.forEach((p, i) => {
            const y = room * (.1 + .8 * (i / (parts.length - 1)));
            const on = k > .62 && y > under + 34;
            if (on !== p.on) { p.on = on; p.box.classList.toggle('on', on); p.line.classList.toggle('on', on); p.dot.classList.toggle('on', on); }
            p.box.style.transform = `translate(${left.toFixed(1)}px, ${y.toFixed(1)}px)`;
            const x0 = left + 290, { x, y: ay } = at[p.id];
            p.line.setAttribute('points', `${x0},${y.toFixed(1)} ${Math.max(x0 + 20, x - Math.abs(ay - y) - 24).toFixed(1)},${y.toFixed(1)} ${(x - 4).toFixed(1)},${ay.toFixed(1)}`);
            p.dot.setAttribute('cx', x.toFixed(1));
            p.dot.setAttribute('cy', ay.toFixed(1));
        });
    }
    function moveDeck({ px }) {
        if (!turntable) return;
        if (reduceMotion.matches) { turntable.setTurn(null); turntable.setExplode(0); return; }
        if (sceneQuery.matches) {
            const p = clamp((px - stage.from) / (stage.to - stage.from), 0, 1);
            const k = ease(.06, .5, p) * (1 - ease(.7, .97, p));
            turntable.setTurn(null);
            turntable.setExplode(k, -.5 * ease(.05, .42, p) + .95 * ease(.42, .8, p) - .45 * ease(.78, 1, p));
            player.style.setProperty('--drop', `${(stage.extra * ease(.04, .3, p) * (1 - ease(.8, .99, p))).toFixed(1)}px`);
            return;
        }
        player.style.setProperty('--drop', '0px');
        if (!narrowQuery.matches) { turntable.setTurn(null); turntable.setExplode(0); return; }
        const p = clamp((innerHeight - (stage.top - px)) / (innerHeight + stage.h), 0, 1);
        const k = 1 - ease(.16, .5, p);
        turntable.setTurn(-.4 + .8 * p, .13 - .21 * p);
        turntable.setExplode(k, -.35 * k);
    }

    measureStage();
    way.on((at) => { world?.scroll(at); backdrop?.scroll(at); });

    // ---- the terminal beside the playlist ------------------------------------------------------
    // When it first comes into view, ./helix types itself out and runs. A click on the screen (or
    // Enter / Space on it) stops what's running, types the next program's command and runs that:
    // a DNA helix, a fire lily, a visualizer of the song that's playing, the stole.cc mark in 3D.
    // The programs are in term/; each is loaded the first time it runs. The status line below says
    // what it's doing.

    let termEqualizer = null;  // the E key: the equalizer, full screen (set up below)
    let termFocus = null;      // the / key: the terminal's prompt (set up below)
    const term = $('#term');
    if (term) {
        const screen = $('#termScreen'), cmdEl = $('#termCmd'), intEl = $('#termInt');
        const termState = $('#termState'), termFps = $('#termFps'), termTitle = $('#termTitle'), fullBtn = $('#termFull');
        let engine = null, programs = [], index = 0, busy = false, booting = null, lastViz = 'terrain';
        const wait = (ms) => new Promise((done) => setTimeout(done, reduceMotion.matches ? 0 : ms));

        // type a command at the prompt: the CSS types it in steps, as fast as asked
        function type(cmd, ms) {
            cmdEl.textContent = cmd;
            cmdEl.style.setProperty('--n', cmd.length);
            cmdEl.style.setProperty('--type', `${ms}ms`);
            cmdEl.style.setProperty('--type-delay', '60ms');
            term.classList.remove('is-run', 'is-live');
            void cmdEl.offsetWidth;
            term.classList.add('is-run');
            termState.textContent = '';
            termFps.textContent = '';
        }
        async function start(i, typeMs, delay) {
            index = i;
            const p = programs[i];
            type(p.cmd, typeMs);
            if (p.viz) lastViz = p.name;
            markNav();
            await wait(delay);
            term.classList.add('is-live');
            await engine.run(p.name);
            engine.preload(programs[(i + 1) % programs.length].name);
        }
        // stop what's running (^C), type the other one's command, run it
        async function switchTo(i) {
            if (busy || !engine || i < 0) return;
            busy = true;
            engine.stop();
            intEl.hidden = false;  // ^C
            await wait(180);
            intEl.hidden = true;
            try { await start(i, 380, 520); }
            finally { busy = false; }
        }
        const next = () => switchTo((index + 1) % programs.length);

        // the first time: load the engine and run the first program (or the one asked for)
        const boot = async (first) => {
            term.classList.add('is-run');
            try {
                const [mod] = await Promise.all([import('./term/engine.js'), wait(first ? 0 : 1100)]);
                programs = mod.PROGRAMS;
                if (first) {
                    index = Math.max(0, programs.findIndex((p) => p.name === first));
                    if (index) { type(programs[index].cmd, 380); await wait(520); }
                }
                engine = mod.createTerm(screen, {
                    reduceMotion,
                    background: getComputedStyle(term).getPropertyValue('--t-bg').trim(),
                    onClick: () => next().catch(() => { termState.textContent = 'command not found'; }),
                    onStatus({ cols, rows }) {
                        // the status line stays quiet: no words for what it's doing, no frame rate
                        termTitle.textContent = `terminal — ${cols}×${rows}`;
                    },
                });
                engine.setAudio(termAudio);
                termAudio.sink = engine;
                term.classList.add('is-live');
                if (programs[index].viz) lastViz = programs[index].name;
                await engine.run(programs[index].name);
                engine.preload(programs[(index + 1) % programs.length].name);
            } catch {
                termState.textContent = 'command not found';
            }
        };
        // ---- the window's buttons: green makes it big, yellow small again, red slides it away ----
        const crateBody = term.closest('.crate-body'), backdrop = $('#termBackdrop'), reopen = $('#termOpen');
        const EASE = 'cubic-bezier(.22, 1, .36, 1)';
        let big = false;
        // FLIP: from where it was to where it is now, as a transform that runs back to nothing
        const flipFrom = (el, from, ms = 460) => {
            const to = el.getBoundingClientRect();
            if (!to.width || !to.height || reduceMotion.matches) return;
            el.animate([
                { transformOrigin: 'top left', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
                { transformOrigin: 'top left', transform: 'none' },
            ], { duration: ms, easing: EASE });
        };
        // the big window between the list of programs (left) and the player (right); on narrow
        // screens the list is a row along the top and the player a bar along the foot
        const nav = $('#termNav'), side = $('#sidePlayer');
        const px = (r) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        const placeBig = () => {
            const W = innerWidth, H = innerHeight;
            if (W >= 1040) {
                const navW = 176, sideW = Math.min(320, Math.max(270, W * 0.2)), gap = 16, pad = 24;
                const tw = Math.min(1200, W - pad * 2 - navW - sideW - gap * 2), th = Math.min(880, H - pad * 2);
                const left = (W - (navW + gap + tw + gap + sideW)) / 2, top = (H - th) / 2;
                Object.assign(nav.style, px({ left, top, width: navW, height: th }));
                Object.assign(term.style, px({ left: left + navW + gap, top, width: tw, height: th }));
                Object.assign(side.style, px({ left: left + navW + gap + tw + gap, top, width: sideW, height: th }));
                nav.classList.remove('is-row'); side.classList.remove('is-bar');
            } else {
                const pad = W < 560 ? 8 : 16, rowH = 46, barH = 112;
                Object.assign(nav.style, px({ left: pad, top: pad, width: W - pad * 2, height: rowH }));
                Object.assign(term.style, px({ left: pad, top: pad + rowH + 8, width: W - pad * 2, height: H - pad * 2 - rowH - barH - 16 }));
                Object.assign(side.style, px({ left: pad, top: H - pad - barH, width: W - pad * 2, height: barH }));
                nav.classList.add('is-row'); side.classList.add('is-bar');
            }
        };
        // the panels come in beside it, and go with it
        const showPanels = (on) => {
            for (const el of [nav, side]) {
                if (on) { el.hidden = false; requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on'))); }
                else { el.classList.remove('on'); setTimeout(() => { if (!big) el.hidden = true; }, 420); }
            }
            if (on) { buildNav(); markNav(); sidePlayer.start(); } else sidePlayer.stop();
        };
        let settle = 0;
        function zoom() {
            if (big) return;
            const from = term.getBoundingClientRect();
            big = true;
            placeBig();
            // the slot is sticky, so it's what has to be in front of the dimmed page
            term.parentElement.classList.add('is-front');
            term.classList.add('is-max');
            showPanels(true);
            root.classList.add('is-term-max');
            backdrop.hidden = false;
            requestAnimationFrame(() => backdrop.classList.add('on'));
            flipFrom(term, from);
            // once it's there, the page behind goes dark and then stops being drawn
            clearTimeout(settle);
            settle = setTimeout(() => {
                if (!big) return;
                root.classList.add('is-term-settled');
                settle = setTimeout(() => { if (big) root.classList.add('is-term-hidden'); }, 560);
            }, 420);
        }
        function unzoom(animate = true) {
            if (!big) return false;
            const from = term.getBoundingClientRect();
            big = false;
            clearTimeout(settle);
            root.classList.remove('is-term-hidden', 'is-term-settled');
            term.classList.remove('is-max');
            root.classList.remove('is-term-max');
            for (const k of ['left', 'top', 'width', 'height']) term.style[k] = '';
            showPanels(false);
            backdrop.classList.remove('on');
            setTimeout(() => { if (!big) { backdrop.hidden = true; term.parentElement.classList.remove('is-front'); } }, 470);
            if (animate) flipFrom(term, from);
            return true;
        }
        // the playlist's covers glide to where they are after the grid changes
        const glideCovers = (change) => {
            const items = $$('#plList > li').filter((li) => { const r = li.getBoundingClientRect(); return r.bottom > -200 && r.top < innerHeight + 200; });
            const before = new Map(items.map((li) => [li, li.getBoundingClientRect()]));
            change();
            if (reduceMotion.matches) return;
            for (const [li, a] of before) {
                const b = li.getBoundingClientRect();
                if (Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1) continue;
                li.animate([
                    { transformOrigin: 'top left', transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})` },
                    { transformOrigin: 'top left', transform: 'none' },
                ], { duration: 560, easing: EASE });
            }
        };
        async function closeTerm() {
            if (crateBody.classList.contains('is-term-closed') || term.classList.contains('is-away')) return;
            unzoom(false);
            term.classList.add('is-away');
            await wait(380);
            glideCovers(() => crateBody.classList.add('is-term-closed'));
            reopen.hidden = false;
            store.set('stole:term', 'closed');
        }
        function openTerm() {
            if (!crateBody.classList.contains('is-term-closed')) return;
            term.classList.add('is-away');
            glideCovers(() => crateBody.classList.remove('is-term-closed'));
            reopen.hidden = true;
            store.set('stole:term', 'open');
            // in from the right, once the grid has made room
            requestAnimationFrame(() => requestAnimationFrame(() => term.classList.remove('is-away')));
        }
        $('#termZoom').addEventListener('click', zoom);
        $('#termMin').addEventListener('click', () => {
            // small again; if it's already small, a little shrug
            if (!unzoom() && !reduceMotion.matches) term.animate([{ transform: 'scale(1)' }, { transform: 'scale(.97)' }, { transform: 'scale(1)' }], { duration: 260, easing: EASE });
        });
        $('#termClose').addEventListener('click', closeTerm);
        reopen.addEventListener('click', openTerm);
        $('.term-bar').addEventListener('dblclick', (e) => { if (!e.target.closest('button, a')) { if (big) unzoom(); else zoom(); } });
        backdrop.addEventListener('click', () => unzoom());
        addEventListener('keydown', (e) => { if (e.key === 'Escape' && big) unzoom(); });
        addEventListener('resize', () => { if (big) placeBig(); });
        if (store.get('stole:term') === 'closed') {
            crateBody.classList.add('is-term-closed');
            reopen.hidden = false;
        }

        // ---- the list of programs: grouped, with a bar showing which is on; a click goes there ----
        // the list's order: the art first, then the equalizers (the arrow keys follow it)
        let navOrder = [];
        function buildNav() {
            const list = $('#tnList');
            if (list.childElementCount || !programs.length) return;
            navOrder = [...programs.keys()].sort((a, b) => (programs[a].viz ? 1 : 0) - (programs[b].viz ? 1 : 0) || a - b);
            let group = '';
            navOrder.forEach((i) => {
                const p = programs[i];
                const g = p.viz ? 'equalizers' : 'art';
                if (g !== group) { group = g; const h = document.createElement('span'); h.className = 'tn-group'; h.textContent = g; list.appendChild(h); }
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'tn-item';
                b.dataset.i = i;
                b.textContent = p.viz ? (p.name === 'viz' ? 'ascii' : p.name) : p.cmd.replace(/^\.\//, '').split(' ')[0];
                b.addEventListener('click', () => switchTo(i).catch(() => {}));
                list.appendChild(b);
            });
        }
        function markNav() {
            const items = $$('#tnList .tn-item');
            if (!items.length) return;
            let on = null;
            for (const b of items) { const cur = +b.dataset.i === index; b.setAttribute('aria-current', String(cur)); if (cur) on = b; }
            const thumb = $('#tnThumb');
            if (on && !nav.classList.contains('is-row')) {
                thumb.style.top = `${on.offsetTop - $('#tnList').offsetTop}px`;
                thumb.style.height = `${on.offsetHeight}px`;
            }
            if (on && nav.classList.contains('is-row')) on.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
            const pal = termAudio.palette;
            if (pal) {
                const css = (c) => `rgb(${c.map(Math.round).join(',')})`;
                nav.style.setProperty('--tn-a', css(pal.low));
                nav.style.setProperty('--tn-b', css(pal.high));
            }
        }

        // ---- the player beside the big window: on the cover's colours, moving with the music ----
        const sidePlayer = (() => {
            const bg = $('#spBg'), bctx = bg.getContext('2d');
            const spSeek = $('#spSeek'), spVol = $('#spVol'), spText = $('.sp-text');
            let raf = 0, reader = null, last = 0, shown = null, seekingHere = false;
            import('./term/audio.js').then((m) => { reader = m.reader(); }).catch(() => {});
            $('#spPlay').addEventListener('click', toggle);
            $('#spPrev').addEventListener('click', () => prevTrack());
            $('#spNext').addEventListener('click', () => nextTrack());
            spSeek.addEventListener('input', () => { seekingHere = true; paintRange(spSeek); $('#spCur').textContent = fmtTime((spSeek.value / 1000) * duration()); });
            spSeek.addEventListener('change', () => { seekingHere = false; if (Number.isFinite(audio.duration)) audio.currentTime = (spSeek.value / 1000) * audio.duration; });
            spVol.addEventListener('input', () => {
                vol = +spVol.value;
                volIn.value = vol;
                paintRange(spVol); paintRange(volIn);
                applyVolume();
                store.set('stole:vol', String(vol));
            });
            function frame(t) {
                raf = 0;
                const now = t / 1000, dt = Math.min(0.05, last ? now - last : 0.016);
                last = now;
                // what's on
                if (current && shown !== current) {
                    shown = current;
                    $('#spTitle').textContent = current.title;
                    $('#spArtist').textContent = current.album ? `${current.artist} · ${current.album}` : current.artist;
                    const art = coverUrl(current, 600);
                    if (art) $('#spArt').src = art; else $('#spArt').removeAttribute('src');
                    spText.classList.remove('is-new'); void spText.offsetWidth; spText.classList.add('is-new');
                    markNav();
                }
                side.classList.toggle('is-playing', !audio.paused);
                $('#spPlay').setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
                const d = duration(), c = audio.currentTime || 0;
                if (!seekingHere) { spSeek.value = d ? Math.round((c / d) * 1000) : 0; paintRange(spSeek); $('#spCur').textContent = fmtTime(c); }
                $('#spDur').textContent = fmtTime(d);
                if (+spVol.value !== vol) { spVol.value = vol; paintRange(spVol); }
                // the background: three soft lights in the cover's colours, each as big as it is
                // there on the cover, drifting, and swelling with the bass, the mids and the highs
                const W = bg.width = Math.max(8, Math.round((side.clientWidth + 80) / 4)), H = bg.height = Math.max(8, Math.round((side.clientHeight + 80) / 4));
                if (reader) {
                    reader.update({ audio: termAudio, dt, now, reduce: reduceMotion.matches });
                    const pal = reader.palette, w = pal.w || [1 / 3, 1 / 3, 1 / 3];
                    const dark = pal.low.map((x) => x * 0.25);
                    bctx.fillStyle = `rgb(${dark.map(Math.round).join(',')})`;
                    bctx.fillRect(0, 0, W, H);
                    const S = Math.max(W, H), energy = [reader.bass, reader.mid, reader.high];
                    ['low', 'mid', 'high'].forEach((k, j) => {
                        const r = S * (0.3 + 0.75 * w[j]) * (1 + 0.35 * energy[j] + 0.15 * reader.beat);
                        const x = W * (0.5 + 0.36 * Math.sin(now * 0.17 * (j + 1) + j * 2.1)), y = H * (0.45 + 0.36 * Math.cos(now * 0.13 * (j + 1) + j));
                        const gr = bctx.createRadialGradient(x, y, 0, x, y, r);
                        const col = pal[k].map(Math.round).join(',');
                        gr.addColorStop(0, `rgba(${col},.95)`);
                        gr.addColorStop(1, `rgba(${col},0)`);
                        bctx.fillStyle = gr;
                        bctx.fillRect(0, 0, W, H);
                    });
                }
                if (big && !document.hidden) raf = requestAnimationFrame(frame);
            }
            return {
                start() { spVol.value = vol; paintRange(spVol); shown = null; if (!raf) { last = 0; raf = requestAnimationFrame(frame); } },
                stop() { if (raf) cancelAnimationFrame(raf); raf = 0; },
            };
        })();
        document.addEventListener('visibilitychange', () => { if (big && !document.hidden) sidePlayer.start(); });
        // in the big window, the arrow keys go up and down the list
        addEventListener('keydown', (e) => {
            if (!big || busy || !engine || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.target.tagName === 'INPUT') return;
            e.preventDefault();
            const at = navOrder.indexOf(index), n = navOrder.length;
            switchTo(navOrder[(at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n]).catch(() => {});
        });

        // ---- the expand icon: the big window too (never the browser's full screen) ----
        fullBtn.addEventListener('click', () => { if (big) unzoom(); else zoom(); });

        // ---- E: the equalizer in the big window; E again (while it's showing) the next kind of it ----
        termEqualizer = () => {
            if (crateBody.classList.contains('is-term-closed')) openTerm();
            const showing = big && programs[index]?.viz && engine && !busy;
            if (!big) zoom();
            (async () => {
                if (!engine) { await (booting ||= boot(lastViz)); if (programs[index]?.viz) return; }
                const vizes = programs.map((p, i) => (p.viz ? i : -1)).filter((i) => i >= 0);
                if (showing) await switchTo(vizes[(vizes.indexOf(index) + 1) % vizes.length]);
                else if (!programs[index]?.viz) await switchTo(programs.findIndex((p) => p.name === lastViz));
            })().catch(() => {});
        };

        // ---- a shell: type at the prompt below the screen ------------------------------------------
        // Click the bottom line (or press /) and type: help lists what it understands. Programs run
        // by name (./dragon, rain, terrain), songs play by a few words of their title, artist or
        // album, themes switch, and there are a few things just for fun. ↑ ↓ go through what was
        // typed before, Tab completes.
        const input = $('#termInput'), out = $('#termOut'), before = $('#termBefore'), after = $('#termAfter'), caret = $('#termCaret');
        const shellBorn = Date.now();
        let hist = [];
        try { hist = JSON.parse(store.get('stole:term:history') || '[]'); } catch { hist = []; }
        let histAt = hist.length, outTimer = 0;
        const THEME_NAMES = THEMES;
        const FILES = { 'about.txt': 1, 'contact.txt': 1, 'playlist.m3u': 1 };

        function showOut(keep) {
            out.classList.add('on');
            clearTimeout(outTimer);
            if (!keep) outTimer = setTimeout(() => { if (document.activeElement !== input) out.classList.remove('on'); }, 9000);
        }
        // a line of output: plain text, or parts with a colour each ([text, 'acc'|'dim'|'err'|'ok'|'pink'])
        function print(parts, cls = '') {
            const p = el('p', cls ? `to-${cls}` : '');
            for (const part of [].concat(parts)) {
                if (typeof part === 'string') p.appendChild(document.createTextNode(part));
                else if (part instanceof Node) p.appendChild(part);
                else { const s = el('span', part[1] ? `to-${part[1]}` : '', part[0]); p.appendChild(s); }
            }
            out.appendChild(p);
            while (out.childElementCount > 80) out.firstElementChild.remove();
            showOut(document.activeElement === input);
            return p;
        }
        const link = (text, href) => { const a = el('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
        const pause = (ms) => new Promise((r) => setTimeout(r, reduceMotion.matches ? 0 : ms));

        // what's typed, with a block caret where the cursor is
        function paint() {
            const v = input.value, at = input.selectionStart ?? v.length;
            before.textContent = v.slice(0, at);
            caret.textContent = v[at] || ' ';
            after.textContent = v.slice(at + 1);
            term.classList.toggle('is-typing', document.activeElement === input);
        }
        for (const ev of ['input', 'keyup', 'click', 'select', 'focus', 'blur']) input.addEventListener(ev, paint);
        input.addEventListener('focus', () => { if (out.childElementCount) showOut(true); });
        input.addEventListener('blur', () => { showOut(false); });
        // the prompt line takes the click; the screen above still switches programs
        $('.term-status').addEventListener('pointerdown', (e) => { if (e.target !== input) { e.preventDefault(); input.focus(); } });
        termFocus = () => {
            if (crateBody.classList.contains('is-term-closed')) openTerm();
            term.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
            input.focus({ preventScroll: true });
            booting ||= boot();
        };

        const progByName = (name) => {
            name = name.replace(/^\.\//, '').toLowerCase();
            const alias = { 'make-it-rain': 'rain', money: 'rain', stole: 'logo', '3d': 'logo', fire: 'dragon', snake: 'ouroboros', dna: 'helix', ascii: 'viz', eq: 'viz', equalizer: 'viz' };
            name = alias[name] || name;
            return programs.findIndex((p) => p.name === name);
        };
        async function runProgram(name) {
            if (!engine) await (booting ||= boot(name));
            const i = progByName(name);
            if (i < 0) return false;
            if (i !== index) await switchTo(i);
            return true;
        }
        function findSong(q) {
            const words = q.split(/\s+/).map(fold).filter(Boolean);
            if (!words.length) return null;
            const hits = tracks.filter((t) => { const h = haystack.get(plRows[t.no - 1]) || fold(`${t.title} ${t.artist} ${t.album || ''}`); return words.every((w) => h.includes(w)); });
            const whole = fold(q);
            hits.sort((a, b) => (fold(b.title).startsWith(whole) ? 2 : fold(b.title).includes(whole) ? 1 : 0) - (fold(a.title).startsWith(whole) ? 2 : fold(a.title).includes(whole) ? 1 : 0));
            return hits[0] || null;
        }
        const since = (ms) => { const m = Math.floor(ms / 60000); return m < 1 ? 'less than a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

        const HELP = [
            ['help', 'this list'], ['ls', 'what is here'], ['dragon · rain …', 'run a program'], ['viz <kind>', 'terrain, ring, waves …'],
            ['play <words>', 'play a song'], ['pause · next · prev', 'the player'], ['vol <0-100>', 'the volume'], ['np', 'what plays here'],
            ['listening', 'what Philipp hears now'], ['top', 'his most played lately'], ['last <song>', 'when he last played it'], ['theme <name>', 'switch the look'], ['cat <file>', 'read a file'],
            ['open <where>', 'telegram, email …'], ['neofetch', 'this machine'], ['keys', 'the keyboard shortcuts'], ['big · small · exit', 'the window'],
        ];
        const COMMANDS = {
            help() {
                print('commands:', 'dim');
                const w = Math.max(...HELP.map(([c]) => c.length)) + 2;
                for (const [c, d] of HELP) print([[c.padEnd(w), 'acc'], d]);
                print('↑↓ history · Tab completes · / comes here', 'dim');
            },
            ls() {
                const names = programs.length ? programs.filter((p) => !p.viz || p.name === 'viz').map((p) => p.cmd.split(' ')[0].replace('./', '')) : ['helix', 'lily', 'dragon', 'ouroboros', 'make-it-rain', 'viz', 'stole'];
                print([...names.map((n) => [`${n}*  `, 'ok']), ['viz/  ', 'acc'], 'about.txt  contact.txt  playlist.m3u']);
            },
            async run(args) { if (!args[0]) { print('run what? try: run dragon', 'dim'); return; } if (!(await runProgram(args[0]))) print(`run: ${args[0]}: no such program`, 'err'); },
            async viz(args) {
                const kinds = ['terrain', 'ring', 'waves', 'orb', 'bars'];
                const k = (args[0] || '').replace(/^--/, '');
                if (k && !kinds.includes(k) && k !== 'ascii') { print(`viz: ${k}? try ${kinds.join(', ')}, ascii`, 'err'); return; }
                await runProgram(k && k !== 'ascii' ? k : 'viz');
                print(['▶ ', ['viz', 'acc'], k ? ` --${k}` : ' --ascii', '  (E in the big window goes through them)'], 'dim');
            },
            cat(args) {
                const f = args[0];
                if (!f) { print('cat: which file? about.txt, contact.txt, playlist.m3u', 'dim'); return; }
                if (f === 'about.txt') print($('.about')?.textContent.trim() || 'stole.cc');
                else if (f === 'contact.txt') {
                    print([['telegram  ', 'dim'], link('@intodus', 'https://t.me/intodus')]);
                    print([['email     ', 'dim'], link('p@stole.cc', 'mailto:p@stole.cc')]);
                    print([['discord   ', 'dim'], link('profile', `https://discord.com/users/${CONFIG.discordId}`)]);
                } else if (f === 'playlist.m3u') {
                    print(['#EXTM3U · ', [PLAYLIST.name, 'acc'], ` · ${tracks.length} songs`], 'dim');
                    tracks.slice(0, 8).forEach((t) => print([[`${String(t.no).padStart(3)}  `, 'dim'], `${t.artist} – ${t.title}`]));
                    print(`… and ${tracks.length - 8} more. play <words> plays one`, 'dim');
                } else print(`cat: ${f}: no such file`, 'err');
            },
            play(args) {
                if (!args.length) { if (audio.paused) { toggle(); print('▶ playing', 'ok'); } else print('already playing · pause stops it', 'dim'); return; }
                const t = findSong(args.join(' '));
                if (!t) { print(`play: nothing in the playlist matches “${args.join(' ')}”`, 'err'); return; }
                playTrack(t);
                print([['▶ ', 'ok'], [t.title, ''], [` – ${t.artist}`, 'dim']]);
            },
            pause() { if (!audio.paused) { toggle(); print('❚❚ paused', 'dim'); } else print('nothing is playing', 'dim'); },
            resume() { COMMANDS.play([]); },
            next() { nextTrack(true); setTimeout(() => current && print([['▶▶ ', 'ok'], current.title, [` – ${current.artist}`, 'dim']]), 50); },
            prev() { prevTrack(); setTimeout(() => current && print([['◀◀ ', 'ok'], current.title, [` – ${current.artist}`, 'dim']]), 50); },
            shuffle() { const t = tracks[Math.floor(Math.random() * tracks.length)]; playTrack(t); print([['⤮ ', 'pink'], t.title, [` – ${t.artist}`, 'dim']]); },
            np() {
                if (!current) { print('nothing loaded', 'dim'); return; }
                const d = duration(), c = audio.currentTime || 0, w = 24, done = Math.round((d ? c / d : 0) * w);
                print([[audio.paused ? '❚❚ ' : '▶ ', audio.paused ? 'dim' : 'ok'], current.title, [` – ${current.artist}`, 'dim']]);
                print([['[', 'dim'], ['='.repeat(Math.max(0, done - 1)) + (done ? '>' : ''), 'acc'], ['-'.repeat(w - done), 'dim'], [`] ${fmtTime(c)} / ${fmtTime(d)}`, 'dim']]);
            },
            listening() {
                if (!liveSong) { print('not listening to anything right now', 'dim'); return; }
                print([[liveSong.now ? '● listening now: ' : 'just played: ', liveSong.now ? 'err' : 'dim'], liveSong.title, [` – ${liveSong.artist}`, 'dim']]);
                print('the Listen button above the player plays it here', 'dim');
            },
            keys() { openKeys(); },
            top() {
                // the artists of the most songs played in the last 30 days, from the helper's history
                const since = Date.now() - 30 * 86400e3, count = new Map();
                for (const x of playedSongs) {
                    if (x.at < since) break;
                    const name = (x.artist || '').split(/,|&|\s+(?:feat|ft)\.?\s/i)[0].trim();
                    if (name) count.set(name, (count.get(name) || 0) + 1);
                }
                const list = [...count].sort((a, b) => b[1] - a[1]).slice(0, 6);
                if (!list.length) { print('top: nothing played lately (the stole.cc Helper tells this page)', 'dim'); return; }
                print('most played artists, last 30 days', 'dim');
                const max = list[0][1];
                list.forEach(([name, n], i) => print([[`${i + 1}  `, 'dim'], name.padEnd(20).slice(0, 20), ['█'.repeat(Math.max(1, Math.round((n / max) * 18))), 'acc'], [` ${n}`, 'dim']]));
            },
            last(args) {
                const q = args.join(' ').trim();
                if (!q) { print('last <song or artist>: when it last played', 'dim'); return; }
                const words = fold(q).split(/\s+/);
                const hits = playedSongs.filter((x) => { const f = fold(`${x.title} ${x.artist} ${x.album}`); return words.every((w) => f.includes(w)); }).slice(0, 5);
                if (!hits.length) { print(`last: “${q}” hasn’t played lately`, 'dim'); return; }
                hits.forEach((x) => print([x.title, [` – ${x.artist}`, 'dim'], ['  ' + (songKey(x.title, x.artist) === nowPlayingKey ? 'playing now' : ago(x.at)), 'acc']]));
            },
            theme(args) {
                const t = (args[0] || '').toLowerCase();
                if (!t) { print(['themes: ', ...THEME_NAMES.map((n) => [`${n}${n === root.dataset.theme ? '*' : ''}  `, n === root.dataset.theme ? 'acc' : ''])]); return; }
                if (!THEME_NAMES.includes(t)) { print(`theme: ${t}? try ${THEME_NAMES.join(', ')}`, 'err'); return; }
                switchTheme(t, term.getBoundingClientRect());
                print(['theme → ', [t, 'acc']]);
            },
            themes() { COMMANDS.theme([]); },
            vol(args) {
                if (!args.length) { print(`volume ${vol}`, 'dim'); return; }
                const v = clamp(parseInt(args[0], 10), 0, 100);
                if (!Number.isFinite(v)) { print('vol: a number from 0 to 100', 'err'); return; }
                vol = v; volIn.value = v; paintRange(volIn); applyVolume(); store.set('stole:vol', String(v));
                print([['volume ', 'dim'], ['▮'.repeat(Math.round(v / 10)), 'acc'], ['▯'.repeat(10 - Math.round(v / 10)), 'dim'], ` ${v}`]);
            },
            open(args) {
                const where = { telegram: 'https://t.me/intodus', email: 'mailto:p@stole.cc', mail: 'mailto:p@stole.cc', discord: `https://discord.com/users/${CONFIG.discordId}`, music: PLAYLIST.url || 'https://music.apple.com' };
                const w = (args[0] || '').toLowerCase();
                if (!where[w]) { print(`open: ${w || '?'} · try ${Object.keys(where).join(', ')}`, w ? 'err' : 'dim'); return; }
                window.open(where[w], '_blank', 'noopener');
                print(['opening ', [w, 'acc'], ' …'], 'dim');
            },
            whoami() { print([['philipp', 'acc'], ' · germany · ', ['stole.cc', 'pink']]); },
            neofetch() {
                // a record
                const logo = ['   ▄▄███▄▄   ', ' ▄█▀▀   ▀▀█▄ ', '██  ▄▀▀▀▄  ██', '██  █ ● █  ██', '██  ▀▄▄▄▀  ██', ' ▀█▄▄   ▄▄█▀ ', '   ▀▀███▀▀   '];
                const cut = (x, n = 22) => (x.length > n ? `${x.slice(0, n - 1)}…` : x);
                const pal = termAudio.palette;
                const sw = pal ? ['low', 'mid', 'high'].map((k) => { const s = el('span', '', '███'); s.style.color = `rgb(${pal[k].map(Math.round).join(',')})`; return s; }) : [['███', 'acc'], ['███', 'pink'], ['███', 'ok']];
                const total = tracks.reduce((a, t) => a + (t.ms || 0), 0) / 1000;
                const lines = [
                    [['philipp', 'acc'], '@', ['stole.cc', 'pink']], [['-'.repeat(16), 'dim']],
                    [['os     ', 'acc'], 'stole.cc (web)'], [['host   ', 'acc'], `Frankfurt ${new Intl.DateTimeFormat('en-GB', { timeZone: CONFIG.timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date())}`],
                    [['shell  ', 'acc'], 'stole-sh 1.0'], [['theme  ', 'acc'], root.dataset.theme],
                    [['songs  ', 'acc'], `${tracks.length} · ${fmtLong(total)}`],
                    [['music  ', 'acc'], current ? cut(current.title) : '—'],
                    [['uptime ', 'acc'], since(Date.now() - shellBorn)],
                    sw,
                ];
                const n = Math.max(logo.length, lines.length);
                for (let i = 0; i < n; i++) print([[logo[i] || ' '.repeat(13), 'pink'], '  ', ...(lines[i] || [])]);
            },
            date() { print(new Intl.DateTimeFormat('en-GB', { timeZone: CONFIG.timeZone, dateStyle: 'full', timeStyle: 'medium' }).format(new Date()) + ' (Frankfurt)'); },
            uptime() { print(`up ${since(Date.now() - shellBorn)}, 1 user, load average: ${(0.2 + Math.random() * 0.4).toFixed(2)} ${(0.2 + Math.random() * 0.3).toFixed(2)} ${(0.2 + Math.random() * 0.2).toFixed(2)}`); },
            echo(args) { print(args.join(' ')); },
            clear() { out.replaceChildren(); out.classList.remove('on'); },
            history() { hist.slice(-20).forEach((h, i) => print([[`${String(hist.length - Math.min(20, hist.length) + i + 1).padStart(4)}  `, 'dim'], h])); },
            big() { zoom(); }, small() { unzoom(); },
            exit() { print('logout', 'dim'); setTimeout(closeTerm, 400); },
            pwd() { print('/home/stole'); },
            cd(args) { print(args[0] && args[0] !== '~' ? `cd: ${args[0]}: you're already where the music is` : '~', 'dim'); },
            sudo() { print('philipp is not in the sudoers file. This incident will be reported.', 'err'); },
            rm(args) {
                if (args.join(' ').includes('-rf')) {
                    term.classList.remove('is-glitch'); void term.offsetWidth; term.classList.add('is-glitch');
                    setTimeout(() => term.classList.remove('is-glitch'), 1200);
                    print('rm: deleting stole.cc … just kidding.', 'err');
                } else print('rm: nothing here wants to be removed', 'dim');
            },
            async ping() {
                for (let i = 0; i < 4; i++) { print(`64 bytes from stole.cc: icmp_seq=${i} ttl=64 time=${(0.2 + Math.random() * 0.6).toFixed(3)} ms`); await pause(420); }
                print('4 packets transmitted, 4 received, 0% packet loss', 'dim');
            },
            vim() { print('this terminal has no vim. you would never get out anyway.', 'dim'); },
            hello() { print('hi :) type help to see what I can do', 'ok'); },
        };
        Object.assign(COMMANDS, { hi: COMMANDS.hello, back: COMMANDS.prev, previous: COMMANDS.prev, skip: COMMANDS.next, stop: COMMANDS.pause, quit: COMMANDS.exit, max: COMMANDS.big, min: COMMANDS.small, nowplaying: COMMANDS.np, now: COMMANDS.np, volume: COMMANDS.vol, nano: COMMANDS.vim, emacs: COMMANDS.vim, contact: () => COMMANDS.cat(['contact.txt']), about: () => COMMANDS.cat(['about.txt']), '?': COMMANDS.help });

        async function exec(line) {
            print(line, 'cmd');
            const [cmd = '', ...args] = line.trim().split(/\s+/);
            const c = cmd.toLowerCase();
            try {
                if (COMMANDS[c]) await COMMANDS[c](args);
                else if (c.startsWith('./') || progByName(c) >= 0 || (!programs.length && ['helix', 'lily', 'dragon', 'ouroboros', 'rain', 'make-it-rain', 'viz', 'stole', 'logo', 'terrain', 'ring', 'waves', 'orb', 'bars'].includes(c.replace('./', '')))) {
                    if (!(await runProgram(c))) print(`zsh: no such file or directory: ${cmd}`, 'err');
                } else if (FILES[c]) print(`zsh: permission denied: ${cmd} · try cat ${cmd}`, 'err');
                else print(`zsh: command not found: ${cmd} · help lists what there is`, 'err');
            } catch {
                print(`${cmd}: something went wrong`, 'err');
            }
        }

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const line = input.value;
                input.value = '';
                paint();
                if (!line.trim()) { next().catch(() => {}); return; }  // as before: Enter on its own, the next program
                if (hist[hist.length - 1] !== line) { hist.push(line); hist = hist.slice(-50); store.set('stole:term:history', JSON.stringify(hist)); }
                histAt = hist.length;
                exec(line);
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                histAt = clamp(histAt + (e.key === 'ArrowUp' ? -1 : 1), 0, hist.length);
                input.value = hist[histAt] || '';
                requestAnimationFrame(() => { input.setSelectionRange(input.value.length, input.value.length); paint(); });
            } else if (e.key === 'Tab') {
                e.preventDefault();
                const v = input.value, parts = v.split(/\s+/);
                let options = [];
                if (parts.length <= 1) options = [...Object.keys(COMMANDS), ...programs.map((p) => p.name)].filter((c) => c.startsWith(v.toLowerCase()));
                else if (parts[0] === 'theme') options = THEME_NAMES.filter((t) => t.startsWith(parts[1] || '')).map((t) => `theme ${t}`);
                else if (parts[0] === 'cat') options = Object.keys(FILES).filter((f) => f.startsWith(parts[1] || '')).map((f) => `cat ${f}`);
                else if (parts[0] === 'run' || parts[0] === 'viz') options = programs.map((p) => p.name).filter((n) => n.startsWith(parts[1] || '')).map((n) => `${parts[0]} ${n}`);
                else if (parts[0] === 'play') { const t = findSong(parts.slice(1).join(' ')); if (t) options = [`play ${t.title}`]; }
                else if (parts[0] === 'open') options = ['telegram', 'email', 'discord', 'music'].filter((w) => w.startsWith(parts[1] || '')).map((w) => `open ${w}`);
                options = [...new Set(options)];
                if (options.length === 1) input.value = options[0] + (parts.length <= 1 ? ' ' : '');
                else if (options.length > 1) {
                    // as far as they all agree, then the choices
                    let common = options[0];
                    for (const o of options) while (!o.startsWith(common)) common = common.slice(0, -1);
                    if (common.length > v.length) input.value = common;
                    else print(options.join('   '), 'dim');
                }
                paint();
            } else if (e.key === 'Escape') {
                input.blur();
                out.classList.remove('on');
            } else if (e.key === 'c' && e.ctrlKey) {
                e.preventDefault();
                print(`${input.value}^C`, 'cmd');
                input.value = '';
                paint();
            } else if (e.key === 'l' && e.ctrlKey) {
                e.preventDefault();
                COMMANDS.clear();
            }
        });
        paint();

        screen.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;  // Space plays and pauses, here too
            e.preventDefault();
            next().catch(() => { termState.textContent = 'command not found'; });
        });
        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver(([e]) => {
                if (!e.isIntersecting) return;
                io.disconnect();
                booting ||= boot();
            }, { threshold: .35 });
            io.observe(term);
        } else {
            booting ||= boot();
        }
    }

    // ---- keyboard ----------------------------------------------------------------------

    // Space and K play and pause anywhere on the page, J and L go back and forward five seconds.
    // Only typing in a text field keeps its keys; and a button reached with the keyboard (Tab) still
    // takes Space for itself, while one that was just clicked with the mouse doesn't.
    const seekBy = (d) => {
        if (!Number.isFinite(audio.duration)) return;
        audio.currentTime = clamp(audio.currentTime + d, 0, Math.max(0, audio.duration - 0.25));
        renderTime();
    };
    // how the focus got where it is: by pointer (a click) or by the keyboard (Tab)
    let focusByPointer = false;
    document.addEventListener('pointerdown', () => { focusByPointer = true; }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Tab') focusByPointer = false; }, true);
    document.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (keysDlg?.open) return;  // the list of keys is up: Esc closes it, nothing else happens
        const t = e.target;
        const typing = (t.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(t.type)) || t.tagName === 'TEXTAREA' || t.isContentEditable;
        const key = e.key.toLowerCase();
        if (!typing && (key === 'j' || key === 'l')) {
            e.preventDefault();
            seekBy(key === 'j' ? -5 : 5);
            return;
        }
        if (e.repeat) return;
        const keyboardOnControl = (t.tagName === 'BUTTON' || t.tagName === 'A') && !focusByPointer;
        if ((e.code === 'Space' && !typing && !keyboardOnControl) || (key === 'k' && !typing)) {
            e.preventDefault();
            // a button just clicked with the mouse still has the focus: let go of it, or Space
            // would press it again when the key comes up
            if (t.tagName === 'BUTTON' || t.tagName === 'A') t.blur();
            toggle();
        } else if (/^[1-3]$/.test(e.key) && !typing) {
            const row = $(`.link[data-key="${e.key}"]`);
            if (!row) return;
            row.querySelector('[data-copy]')?.click();
            row.classList.add('is-hit');
            setTimeout(() => row.classList.remove('is-hit'), 700);
        } else if (key === 'n' && !typing) {
            nextTrack();
        } else if (key === 'p' && !typing) {
            prevTrack();
        } else if (key === 'm' && !typing) {
            cycleTheme();
        } else if (key === 'e' && !typing) {
            termEqualizer?.();
        } else if (e.key === '/' && !typing) {
            e.preventDefault();
            termFocus?.();
        } else if (e.key === '?' && !typing) {
            e.preventDefault();
            openKeys();
        }
    });

    // ---- the keys, listed (?) ---------------------------------------------------------------
    const keysDlg = $('#keys');
    function openKeys() {
        if (!keysDlg || keysDlg.open) return;
        if (typeof keysDlg.showModal === 'function') keysDlg.showModal(); else keysDlg.setAttribute('open', '');
    }
    $('#keysBtn')?.addEventListener('click', openKeys);
    keysDlg?.addEventListener('click', (e) => {
        // a click on the dim backdrop (the dialog itself, outside its content) or on × closes it
        if (e.target === keysDlg || e.target.closest('[data-close]')) keysDlg.close();
    });

    // ---- Discord (Lanyard) -----------------------------------------------------------------
    // Lanyard shares the live presence of accounts that joined its Discord server. On the live
    // site the card stays hidden until there's data; while testing locally it says what's missing.

    const dbox = $('#dbox');
    const STATUS = { online: 'Online', idle: 'Idle', dnd: 'Do not disturb', offline: 'Offline' };
    const VERB = { 0: 'Playing', 1: 'Streaming', 2: 'Listening to', 3: 'Watching', 5: 'Competing in' };
    let dSig = '';

    function discordUnavailable(why) {
        dSig = '';
        if (!testing) { dbox.hidden = true; return; }
        dbox.hidden = false;
        $('#dName').textContent = 'Discord';
        $('#dSub').textContent = 'Not connected';
        $('#dStatus').textContent = '';
        $('#dActs').textContent = '';
        const note = $('#dNote');
        note.hidden = false;
        note.textContent = `${why} This note only shows while testing locally.`;
    }

    function assetUrl(a) {
        const img = a.assets?.large_image;
        if (!img) return '';
        if (img.startsWith('mp:')) return `https://media.discordapp.net/${img.slice(3)}`;
        if (img.startsWith('spotify:')) return `https://i.scdn.co/image/${img.slice(8)}`;
        return a.application_id ? `https://cdn.discordapp.com/app-assets/${a.application_id}/${img}.png` : '';
    }

    function addActivity({ label, title, detail, img, start, end, quiet }) {
        const row = el('div', `dact${quiet ? ' is-quiet' : ''}`);
        if (img) {
            const im = el('img', 'dact-img');
            im.alt = '';
            im.src = img;
            im.addEventListener('error', () => im.remove());
            row.appendChild(im);
        }
        const text = el('div', 'dact-text');
        if (label) text.appendChild(el('span', 'dact-label', label));
        if (title) text.appendChild(el('span', 'dact-title', title));
        if (detail) text.appendChild(el('span', 'dact-detail', detail));
        if (start) {
            const time = el('span', 'dact-time', ' ');
            time.dataset.start = start;
            if (end) time.dataset.end = end;
            text.appendChild(time);
        }
        row.appendChild(text);
        $('#dActs').appendChild(row);
    }

    function tickActivityTimes() {
        const now = Date.now();
        const fmt = (s) => (s >= 3600 ? fmtLong(s) : fmtTime(s));
        $$('.dact-time', dbox).forEach((t) => {
            const start = +t.dataset.start;
            const end = +t.dataset.end;
            const s = Math.max(0, (now - start) / 1000);
            t.textContent = end ? `${fmt(Math.min(s, (end - start) / 1000))} / ${fmt((end - start) / 1000)}` : `${fmt(s)} elapsed`;
        });
    }
    setInterval(tickActivityTimes, 1000);

    // what Discord shows next to the name: the server tag, badges, the nameplate behind it all
    const DISCORD_CDN = 'https://cdn.discordapp.com';
    function renderDiscordExtras(u) {
        const g = u.primary_guild, tag = $('#dTag');
        const showTag = !!(g?.identity_enabled && g.tag);
        tag.hidden = !showTag;
        if (showTag) {
            tag.lastElementChild.textContent = g.tag;
            tag.title = `Server tag ${g.tag}`;
            const img = tag.firstElementChild;
            if (g.badge && g.identity_guild_id) img.src = `${DISCORD_CDN}/clan-badges/${g.identity_guild_id}/${g.badge}.png?size=32`; else img.remove();
        }
        const badges = $('#dBadges');
        badges.textContent = '';
        if (CONFIG.discordNitro) {
            const b = el('img');
            b.src = `${DISCORD_CDN}/badge-icons/2ba85e8026a8614b640c2837bcdfe21b.png`;
            b.alt = 'Discord Nitro';
            b.title = 'Discord Nitro';
            badges.appendChild(b);
        }
        const plate = $('#dPlate'), asset = u.collectibles?.nameplate?.asset;
        plate.hidden = !asset;
        if (asset) {
            const base = `${DISCORD_CDN}/assets/collectibles/${asset}`;
            const img = plate.querySelector('img'), vid = plate.querySelector('video');
            if (img.getAttribute('src') !== `${base}static.png`) { img.src = `${base}static.png`; vid.removeAttribute('src'); }
            vid.dataset.src = `${base}asset.webm`;
        }
    }
    // the nameplate moves while the pointer is on the card, as in Discord
    {
        const card = $('#dbox'), plate = $('#dPlate'), vid = plate.querySelector('video');
        card.addEventListener('pointerenter', () => {
            if (plate.hidden || reduceMotion.matches || !vid.dataset.src) return;
            if (vid.getAttribute('src') !== vid.dataset.src) vid.src = vid.dataset.src;
            vid.play().then(() => plate.classList.add('is-moving')).catch(() => {});
        });
        card.addEventListener('pointerleave', () => { plate.classList.remove('is-moving'); vid.pause(); });
    }

    function renderDiscord(d) {
        liveFromLanyard?.(d.kv || {});
        playedFromLanyard?.(d.kv || {});
        dbox.hidden = false;
        $('#dNote').hidden = true;
        const u = d.discord_user || {};
        const sig = JSON.stringify([d.discord_status, u.avatar, u.global_name, u.username, u.primary_guild, u.collectibles, d.activities, d.spotify?.track_id,
            d.active_on_discord_desktop, d.active_on_discord_mobile, d.active_on_discord_web]);
        if (sig === dSig) return;
        dSig = sig;

        const status = STATUS[d.discord_status] ? d.discord_status : 'offline';
        $('#dStatus').textContent = STATUS[status];
        $('#dDot').dataset.status = status;
        $('#dName').textContent = u.global_name || u.display_name || u.username || 'stole';
        renderDiscordExtras(u);
        const where = d.active_on_discord_desktop ? 'desktop' : d.active_on_discord_mobile ? 'phone' : d.active_on_discord_web ? 'browser' : '';
        $('#dSub').textContent = [u.username && `@${u.username}`, status !== 'offline' && where && `on ${where}`].filter(Boolean).join(' · ');
        const fallback = u.id ? Number((BigInt(u.id) >> 22n) % 6n) : 0;
        const av = $('#dAvatar');
        const src = u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${u.avatar.startsWith('a_') ? 'gif' : 'png'}?size=128`
            : `https://cdn.discordapp.com/embed/avatars/${fallback}.png`;
        if (av.getAttribute('src') !== src) av.src = src;

        const acts = $('#dActs');
        acts.textContent = '';
        const list = d.activities || [];
        const custom = list.find((a) => a.type === 4);
        if (custom?.state) addActivity({ label: 'Status', title: `${custom.emoji && !custom.emoji.id ? `${custom.emoji.name} ` : ''}${custom.state}` });
        if (d.listening_to_spotify && d.spotify) {
            const s = d.spotify;
            addActivity({ label: 'Listening on Spotify', title: s.song, detail: s.artist?.replace(/;/g, ','), img: s.album_art_url, start: s.timestamps?.start, end: s.timestamps?.end });
        }
        list.filter((a) => a.type !== 4 && !(a.type === 2 && a.name === 'Spotify')).forEach((a) => {
            addActivity({ label: VERB[a.type] || 'Playing', title: a.name, detail: [a.details, a.state].filter(Boolean).join(' · '), img: assetUrl(a), start: a.timestamps?.start });
        });
        if (!acts.children.length) addActivity({ title: status === 'offline' ? 'Offline right now' : 'Nothing going on right now', quiet: true });
        tickActivityTimes();
    }

    async function pollDiscord() {
        if (document.hidden) return;
        try {
            const res = await fetch(`https://api.lanyard.rest/v1/users/${CONFIG.discordId}`, { cache: 'no-store' });
            const body = await res.json();
            if (body.success && body.data) renderDiscord(body.data);
            else discordUnavailable(body.error?.code === 'user_not_monitored'
                ? 'Lanyard isn’t watching this account yet. Join discord.gg/lanyard with it and the live status shows up here.'
                : 'Lanyard answered with an error.');
        } catch {
            discordUnavailable('Lanyard couldn’t be reached.');
        }
    }
    pollDiscord();
    setInterval(pollDiscord, 20000);

    // ---- songs elsewhere: covers and Apple Music links ---------------------------------------
    // From the playlist when the song is in it, otherwise from Apple's search (remembered).

    const norm = (s) => fold(s).replace(/\s*[([].*?[)\]]/g, '').replace(/\s+(feat|ft)\.?\s.*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const leadArtist = (s) => norm((s || '').split(/,|&|\s+x\s+|\s+(?:feat|ft)\.?\s/i)[0]);
    const songKey = (title, artist) => `${leadArtist(artist)}|${norm(title)}`;
    const inPlaylist = new Map(tracks.map((t) => [songKey(t.title, t.artist), t]));
    const lookups = new Map();

    // Apple's search is picky, so it tries "artist title" first, then the title alone
    function lookUp(item) {
        const key = songKey(item.title, item.artist);
        if (lookups.has(key)) return lookups.get(key);
        const job = (async () => {
            const t = inPlaylist.get(key);
            if (t) return { art: coverUrl(t, 120), url: `https://music.apple.com/de/song/${t.id}`, track: t };
            const saved = store.get(`stole:song:${key}`);
            if (saved) { try { return JSON.parse(saved); } catch { /* look it up again */ } }
            const hit = { art: '', url: '' };
            try {
                for (const term of [`${item.artist} ${item.title}`, item.title]) {
                    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=25&country=de`);
                    const data = await res.json();
                    const r = (data.results || []).find((x) => norm(x.trackName) === norm(item.title) && norm(x.artistName).includes(leadArtist(item.artist)));
                    if (r) { hit.art = (r.artworkUrl100 || '').replace('100x100bb', '120x120bb'); hit.url = r.trackViewUrl || ''; break; }
                }
            } catch {
                lookups.delete(key); // offline: try again next time rather than remember a miss
                return hit;
            }
            store.set(`stole:song:${key}`, JSON.stringify(hit));
            return hit;
        })();
        lookups.set(key, job);
        return job;
    }

    function ago(ms) {
        const s = Math.max(0, (Date.now() - ms) / 1000);
        if (s < 90) return 'just now';
        if (s < 3600) return `${Math.round(s / 60)} min ago`;
        if (s < 86400) { const h = Math.floor(s / 3600); return `${h} h ago`; }
        const d = Math.floor(s / 86400);
        return d === 1 ? 'yesterday' : `${d} days ago`;
    }

    // a song row: cover, title, artist, and something on the right (plays, or when)
    function songRow(item, meta, sub = item.artist) {
        const li = el('li', `row${item.now ? ' is-now' : ''}`);
        const art = el('span', 'row-art');
        const main = el('a', 'row-main');
        main.target = '_blank';
        main.rel = 'noopener';
        main.href = `https://music.apple.com/de/search?term=${encodeURIComponent(`${item.artist} ${item.title}`)}`;
        main.append(el('span', 'row-title', item.title), el('span', 'row-sub', sub));
        const m = el('span', 'row-meta');
        if (item.now) m.innerHTML = '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>Now';
        else m.textContent = meta;
        if (item.at) m.dataset.at = item.at;
        li.append(art, main, m);
        lookUp(item).then((hit) => {
            const src = hit.art || item.img;
            if (src) {
                const img = el('img');
                img.alt = '';
                img.decoding = 'async';
                img.src = src;
                img.addEventListener('error', () => img.remove());
                art.appendChild(img);
            }
            if (hit.url) main.href = hit.url;
        });
        return li;
    }

    // ---- when each song was last played (for the deck), from the helper's history below ------

    const lastPlayed = new Map(); // songKey -> time in ms
    let nowPlayingKey = '';

    // 18h, 3d, 2w: short enough for the key on the deck
    function shortAgo(ms) {
        const s = Math.max(0, (Date.now() - ms) / 1000);
        if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
        if (s < 86400) return `${Math.floor(s / 3600)}h`;
        if (s < 86400 * 14) return `${Math.floor(s / 86400)}d`;
        if (s < 86400 * 60) return `${Math.floor(s / 86400 / 7)}w`;
        if (s < 86400 * 365) return `${Math.floor(s / 86400 / 30)}mo`;
        return `${Math.floor(s / 86400 / 365)}y`;
    }

    function renderPlayedInfo() {
        const t = current;
        if (!t) return;
        const key = songKey(t.title, t.artist);
        const at = lastPlayed.get(key);
        let short = '';
        let long = '';
        if (key === nowPlayingKey) { short = 'now'; long = 'Playing on Apple Music right now'; }
        else if (at) { short = shortAgo(at); long = `Last played ${ago(at)}`; }
        $('#npMeta').textContent = long;
        turntable?.setInfo({ no: t.no, last: short });
    }
    setInterval(renderPlayedInfo, 60000);

    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollDiscord(); });

    // ---- live: what's on in Apple Music right now ------------------------------------------
    // From the stole.cc Helper on the Mac (through Lanyard): while a song plays, a strip above the
    // deck says so, with its cover and a button that plays it here (from the playlist, or Apple's
    // preview). For a few minutes after it ends it says "Just played", then it goes.

    const liveEl = $('#live'), livePlay = $('#livePlay');
    let liveSong = null, liveSig = '';
    const playable = new Map();
    function findPlayable(item) {
        const key = songKey(item.title, item.artist);
        if (playable.has(key)) return playable.get(key);
        const job = (async () => {
            const t = inPlaylist.get(key);
            if (t) return t;
            try {
                for (const q of [`${item.artist} ${item.title}`, item.title]) {
                    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=25&country=de`);
                    const data = await res.json();
                    const r = (data.results || []).find((x) => x.previewUrl && norm(x.trackName) === norm(item.title) && norm(x.artistName).includes(leadArtist(item.artist)));
                    if (r) {
                        return {
                            id: String(r.trackId), title: r.trackName, artist: r.artistName, album: r.collectionName || '',
                            art: (r.artworkUrl100 || '').replace('100x100bb', '512x512bb'), preview: r.previewUrl, ms: r.trackTimeMillis || 0, no: '',
                        };
                    }
                }
            } catch {
                playable.delete(key);
            }
            return null;
        })();
        playable.set(key, job);
        return job;
    }
    liveSync = () => {
        if (!liveSong) return;
        const on = current && songKey(current.title, current.artist) === songKey(liveSong.title, liveSong.artist) && !audio.paused;
        livePlay.textContent = on ? 'Playing' : 'Listen';
        livePlay.disabled = !!on;
    };
    audio.addEventListener('play', () => liveSync?.());
    audio.addEventListener('pause', () => liveSync?.());
    livePlay.addEventListener('click', async () => {
        if (!liveSong) return;
        livePlay.disabled = true;
        const t = await findPlayable(liveSong);
        if (t) playTrack(t); else { toast('No preview for this song'); livePlay.disabled = false; }
    });
    function renderLive(item) {
        const sig = item ? `${item.title}|${item.artist}|${item.now}` : '';
        if (sig === liveSig) { liveSync(); return; }
        liveSig = sig;
        liveSong = item;
        if (!item) { liveEl.hidden = true; return; }
        $('#liveLabel').textContent = item.now ? 'Listening now' : 'Just played';
        liveEl.classList.toggle('is-past', !item.now);
        $('#liveTitle').textContent = item.title;
        $('#liveArtist').textContent = item.artist;
        const text = $('#liveText');
        text.href = `https://music.apple.com/de/search?term=${encodeURIComponent(`${item.artist} ${item.title}`)}`;
        const art = $('#liveArt');
        art.removeAttribute('src');
        if (item.img) art.src = item.img;
        lookUp(item).then((hit) => {
            if (liveSong !== item) return;
            if (hit.art) art.src = hit.art;
            if (hit.url) text.href = hit.url;
        });
        // fresh in, so it's seen
        liveEl.hidden = false;
        liveEl.style.animation = 'none'; void liveEl.offsetWidth; liveEl.style.animation = '';
        liveSync();
        findPlayable(item);  // ready for a click
    }
    let fromHelper = null;
    const showLive = () => renderLive(fromHelper);
    liveFromLanyard = (kv) => {
        let m = null;
        try { m = kv.music ? JSON.parse(kv.music) : null; } catch { m = null; }
        fromHelper = null;
        if (m && m.at) {
            const age = Date.now() - m.at;
            if (m.state === 'playing') {
                // still on: told within the last few minutes, or the song can't have ended yet
                const left = Math.max(0, ((m.duration || 0) - (m.position || 0)) * 1000);
                const end = m.at + Math.max(left, 0);
                if (age < 5 * 60e3 || Date.now() < end + 60e3) fromHelper = { title: m.title, artist: m.artist, now: true, at: m.at };
                else if (Date.now() < end + 8 * 60e3) fromHelper = { title: m.title, artist: m.artist, now: false, at: end };
            } else if (m.state === 'paused' && m.title && age < 10 * 60e3) {
                fromHelper = { title: m.title, artist: m.artist, now: false, at: m.at };
            }
        }
        showLive();
    };
    // ---- recently played: from the stole.cc Helper, through Lanyard ------------------------
    // Last.fm wants Pro even for the recent tracks now, so the helper on the Mac writes what was
    // played next to the Discord status (see History in helper/main.swift): "recent", the newest
    // plays, and "hist" with "hist0…", the newest 1,200 songs with when each last played. The list
    // shows the newest; the search finds songs, artists and albums, and when they last played.

    const playedEl = $('#played'), playedList = $('#playedList'), playedResults = $('#playedResults');
    const playedQ = $('#playedQ'), playedCount = $('#playedCount');
    const playedKey = (o) => `${fold(o.title)}\u001f${fold(o.artist)}\u001f${fold(o.album)}`;
    let recentPlays = [], indexSongs = [], playedSongs = [];
    let recentRaw = null, indexAt = null, inflating = false, playedSig = '';

    async function inflate(b64) {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }

    playedFromLanyard = async (kv) => {
        if (kv.recent !== recentRaw) {
            recentRaw = kv.recent;
            try {
                recentPlays = (JSON.parse(kv.recent || '{}').p || []).map(([title, artist, album, at]) => ({ title, artist, album, at: at * 1000 }));
            } catch { recentPlays = []; }
        }
        let meta = null;
        try { meta = kv.hist ? JSON.parse(kv.hist) : null; } catch { meta = null; }
        if (meta?.n && meta.at !== indexAt && !inflating && 'DecompressionStream' in window) {
            const pieces = Array.from({ length: meta.n }, (_, i) => kv[`hist${i}`]);
            if (pieces.every((x) => typeof x === 'string')) {
                inflating = true;
                try {
                    const ix = JSON.parse(await inflate(pieces.join('')));
                    indexSongs = (ix.s || []).map(([title, a, l, at, plays]) => ({ title, artist: ix.a[a] || '', album: ix.l[l] || '', at: at * 1000, plays }));
                    indexAt = meta.at;
                } catch { /* half written: next time */ }
                inflating = false;
            }
        }
        rebuildPlayed();
    };

    function rebuildPlayed() {
        // the index, with the newest plays over it
        const songs = new Map();
        for (const s of indexSongs) songs.set(playedKey(s), { ...s });
        for (const p of recentPlays) {
            const k = playedKey(p), s = songs.get(k);
            if (!s) songs.set(k, { ...p, plays: 1 });
            else if (p.at > s.at) s.at = p.at;
        }
        playedSongs = [...songs.values()].sort((x, y) => y.at - x.at);
        for (const s of playedSongs) notePlay(s.title, s.artist, s.at);
        nowPlayingKey = fromHelper?.now ? songKey(fromHelper.title, fromHelper.artist) : '';
        renderPlayedInfo();
        playedEl.hidden = !playedSongs.length && !fromHelper?.now;
        playedCount.textContent = indexSongs.length ? `${playedSongs.length.toLocaleString('en')} songs` : '';
        renderPlayedList();
        if (playedQ.value.trim()) renderPlayedSearch();
    }
    function notePlay(title, artist, at) {
        const key = songKey(title, artist);
        if (at > (lastPlayed.get(key) || 0)) lastPlayed.set(key, at);
    }

    // the newest eight: what plays now first, then the plays (a song played twice in a row once)
    function renderPlayedList() {
        const list = [];
        if (fromHelper?.now) list.push({ title: fromHelper.title, artist: fromHelper.artist, now: true });
        const source = recentPlays.length ? recentPlays : playedSongs;
        for (const p of source) {
            if (list.length >= 8) break;
            const prev = list[list.length - 1];
            if (prev && songKey(prev.title, prev.artist) === songKey(p.title, p.artist)) continue;
            list.push(p);
        }
        const sig = JSON.stringify(list.map((i) => [i.title, i.artist, i.at, i.now]));
        if (sig === playedSig) { tickPlayed(); return; }
        playedSig = sig;
        playedList.textContent = '';
        list.forEach((t, i) => { const li = songRow(t, ''); li.style.setProperty('--i', i); playedList.appendChild(li); });
        tickPlayed();
    }
    function tickPlayed() {
        $$('#played .row-meta[data-at]').forEach((m) => { m.textContent = ago(+m.dataset.at); });
    }
    setInterval(tickPlayed, 30000);

    // ---- the search: songs, artists, albums, each with when it last played ----
    function groupRow(kind, g) {
        const li = el('li', `row is-${kind}`);
        const art = el('span', 'row-art');
        const main = el('a', 'row-main');
        main.target = '_blank';
        main.rel = 'noopener';
        main.href = `https://music.apple.com/de/search?term=${encodeURIComponent(kind === 'artist' ? g.name : `${g.artist} ${g.name}`)}`;
        main.append(el('span', 'row-title', g.name), el('span', 'row-sub', kind === 'artist' ? `${g.count} ${g.count === 1 ? 'song' : 'songs'}` : g.artist));
        const m = el('span', 'row-meta');
        m.dataset.at = g.at;
        m.textContent = ago(g.at);
        li.append(art, main, m);
        lookUp(g.song).then((hit) => {
            if (!hit.art) return;
            const img = el('img');
            img.alt = '';
            img.decoding = 'async';
            img.src = hit.art;
            img.addEventListener('error', () => img.remove());
            art.appendChild(img);
        });
        return li;
    }
    function renderPlayedSearch() {
        const words = fold(playedQ.value).split(/\s+/).filter(Boolean);
        const searching = words.length > 0;
        playedList.hidden = searching;
        playedResults.hidden = !searching;
        if (!searching) return;
        const hit = (text) => { const f = fold(text); return words.every((w) => f.includes(w)); };
        const songs = playedSongs.filter((s) => hit(`${s.title} ${s.artist} ${s.album}`)).slice(0, 5);
        const artists = new Map(), albums = new Map();
        for (const s of playedSongs) {   // newest first: the first song of each is its newest
            // "Bladee, Ecco2k": a song for each of them
            const names = s.artist.split(/\s*(?:,|&|\s+x\s+|\s+(?:feat|ft)\.?\s)\s*/i).filter(Boolean);
            for (const name of names) {
                const a = fold(name);
                if (!artists.has(a)) artists.set(a, { name, at: s.at, count: 0, song: s });
                artists.get(a).count++;
            }
            if (s.album) {
                const k = `${fold(s.album)}\u001f${fold(names[0] || '')}`;
                if (!albums.has(k)) albums.set(k, { name: s.album, artist: s.artist, at: s.at, song: s });
            }
        }
        const foundArtists = [...artists.values()].filter((g) => hit(g.name)).slice(0, 5);
        const foundAlbums = [...albums.values()].filter((g) => hit(`${g.name} ${g.artist}`)).slice(0, 5);
        playedResults.textContent = '';
        const column = (title, rows) => {
            if (!rows.length) return;
            const col = el('section', 'played-col');
            col.append(el('h3', '', title));
            const ol = el('ol', 'rows');
            rows.forEach((r) => ol.appendChild(r));
            col.append(ol);
            playedResults.append(col);
        };
        column('Songs', songs.map((s) => songRow(s, '', s.album ? `${s.artist} · ${s.album}` : s.artist)));
        column('Artists', foundArtists.map((g) => groupRow('artist', g)));
        column('Albums', foundAlbums.map((g) => groupRow('album', g)));
        if (!playedResults.children.length) playedResults.append(el('p', 'played-none', `Nothing played lately matches “${playedQ.value.trim()}”`));
        tickPlayed();
    }
    let searchTimer = 0;
    playedQ.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderPlayedSearch, 140); });
    playedQ.addEventListener('keydown', (e) => { if (e.key === 'Escape' && playedQ.value) { e.stopPropagation(); playedQ.value = ''; renderPlayedSearch(); } });

    // ---- installable: a service worker that asks the network first (see sw.js) -------------
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
        addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}), { once: true });
    }

    // ---- start -------------------------------------------------------------------------

    loadTrack(tracks[Math.floor(Math.random() * tracks.length)], false);
})();
