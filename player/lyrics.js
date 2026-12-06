// Synced lyrics for the player: the song's words, line by line and word by word, in time with the
// Mac (the position comes from the stole.cc Helper).
//
//   const ly = createLyrics(el, { reduceMotion });
//   ly.load({ title, artist, album, duration });   // looks the song up on LRCLIB
//   ly.tick(seconds);                               // every frame: where the song is
//   ly.show(true | false);
//
// LRCLIB (lrclib.net, free, open) has lyrics with a time for every line, and for many songs a time
// for every word too. With word times each word lights up as it's sung; with line times the words
// of a line are spread over it by their length. The lines roll up like a teleprompter, the one
// being sung in the middle, the next below, the past fading above. A long pause in the singing
// shows three dots that fill until the next line.

const API = 'https://lrclib.net/api';
const cache = new Map();

const fold = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
// what LRCLIB calls a song often lacks the extras Apple Music puts in its titles
const plainTitle = (s) => (s || '').replace(/\s*[([](feat|ft|with|prod)\.?[^)\]]*[)\]]/gi, '').replace(/\s+-\s+.*(remaster|version|edit|mix).*$/i, '').trim();
const leadArtist = (s) => (s || '').split(/,|&|\s+x\s+|\s+(?:feat|ft)\.?\s/i)[0].trim();

// ---- finding the song --------------------------------------------------------------------------------

async function find(song) {
    const key = fold(`${song.title}|${song.artist}`);
    if (cache.has(key)) return cache.get(key);
    const job = (async () => {
        const usable = (d) => d && (d.lyricsfile || d.syncedLyrics || d.instrumental);
        // exactly: title, artist, album and length (LRCLIB allows two seconds either way)
        try {
            const q = new URLSearchParams({ track_name: song.title, artist_name: song.artist });
            if (song.album) q.set('album_name', song.album);
            if (song.duration > 0) q.set('duration', String(Math.round(song.duration)));
            const res = await fetch(`${API}/get?${q}`);
            if (res.ok) { const d = await res.json(); if (usable(d)) return d; }
        } catch { /* try the search */ }
        // or the closest one the search finds: about as long, with times, best with word times
        try {
            const q = new URLSearchParams({ track_name: plainTitle(song.title), artist_name: leadArtist(song.artist) });
            const res = await fetch(`${API}/search?${q}`);
            if (!res.ok) return null;
            const list = (await res.json()).filter((d) => d.syncedLyrics || d.lyricsfile);
            const off = (d) => (song.duration > 0 && d.duration ? Math.abs(d.duration - song.duration) : 0);
            const near = list.filter((d) => off(d) <= 4);
            const pool = near.length ? near : song.duration > 0 ? [] : list;
            pool.sort((a, b) => (b.hasWordSync ? 1 : 0) - (a.hasWordSync ? 1 : 0) || off(a) - off(b));
            return pool[0] || null;
        } catch {
            cache.delete(key);  // offline: ask again next time
            return null;
        }
    })();
    cache.set(key, job);
    return job;
}

// ---- reading them -------------------------------------------------------------------------------------

// LRCLIB's "lyricsfile": a small YAML document with a start (and end) for each line and word
function unquote(v) {
    v = v.trim();
    if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
    if (v.startsWith('"') && v.endsWith('"')) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
    return v;
}
export function parseLyricsfile(text) {
    const lines = [];
    let inLines = false, lineIndent = -1, line = null, word = null, inWords = false, instrumental = false;
    for (const raw of text.split('\n')) {
        if (!raw.trim()) continue;
        const indent = raw.match(/^ */)[0].length;
        const dash = /^ *- /.test(raw);
        const m = raw.trim().replace(/^- /, '').match(/^([a-z_]+):\s?(.*)$/);
        if (!m) continue;
        const [, key, val] = m;
        if (indent === 0 && !dash) { inLines = key === 'lines'; continue; }
        if (key === 'instrumental' && /true/i.test(val)) instrumental = true;
        if (!inLines) continue;
        if (dash && key === 'text' && (lineIndent < 0 || indent <= lineIndent)) {
            lineIndent = indent;
            line = { text: unquote(val), t: NaN, end: NaN, words: [] };
            lines.push(line);
            word = null; inWords = false;
        } else if (!line) {
            continue;
        } else if (key === 'words' && indent <= lineIndent + 2) {
            inWords = true;
        } else if (dash && key === 'text' && inWords) {
            word = { text: unquote(val), t: NaN, end: NaN };
            line.words.push(word);
        } else if (key === 'start_ms' || key === 'end_ms') {
            const v = parseInt(val, 10) / 1000;
            const target = inWords && word && indent > lineIndent + 2 ? word : line;
            if (Number.isFinite(v)) target[key === 'start_ms' ? 't' : 'end'] = v;
        }
    }
    return { lines: tidy(lines), instrumental };
}

// the classic LRC format: [mm:ss.xx] a line (a line may have several times)
export function parseLRC(text) {
    let offset = 0;
    const lines = [];
    for (const raw of text.split('\n')) {
        const off = raw.match(/^\[offset:\s*([+-]?\d+)\]/i);
        if (off) { offset = parseInt(off[1], 10) / 1000; continue; }
        const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
        if (!stamps.length) continue;
        const words = raw.replace(/\[[^\]]*\]/g, '').trim();
        for (const s of stamps) lines.push({ text: words, t: +s[1] * 60 + parseFloat(s[2].replace(':', '.')) - offset, end: NaN, words: [] });
    }
    lines.sort((a, b) => a.t - b.t);
    return { lines: tidy(lines), instrumental: false };
}

// every line gets an end and words with times; empty lines are pauses
function tidy(lines) {
    const out = lines.filter((l) => Number.isFinite(l.t)).sort((a, b) => a.t - b.t);
    out.forEach((l, i) => {
        const next = out[i + 1]?.t;
        if (!Number.isFinite(l.end)) l.end = Number.isFinite(next) ? next : l.t + 5;
        if (Number.isFinite(next)) l.end = Math.min(l.end, next);
        if (!l.words.length && l.text) {
            // no word times: the words take the line's time by their length (and leave a breath at the end)
            const parts = l.text.match(/\S+\s*/g) || [];
            const span = Math.min(l.end - l.t, 0.2 * l.text.length + 0.5) * 0.9;
            const total = parts.reduce((s, p) => s + p.trim().length + 1, 0) || 1;
            let acc = 0;
            l.words = parts.map((p) => { const w = { text: p, t: l.t + (acc / total) * span }; acc += p.trim().length + 1; return w; });
        }
        l.words.forEach((w, j) => {
            if (!Number.isFinite(w.t)) w.t = j ? l.words[j - 1].t : l.t;
            if (!Number.isFinite(w.end)) w.end = l.words[j + 1]?.t ?? Math.min(l.end, w.t + Math.max(0.25, 0.09 * w.text.length + 0.2));
        });
    });
    return out.filter((l) => l.text);
}

// ---- on screen ------------------------------------------------------------------------------------------

export function createLyrics(el, { reduceMotion } = {}) {
    const track = el.querySelector('.ly-track');
    const note = el.querySelector('.ly-note');
    let lines = [], rows = [], current = -2, want = null, visible = false, noteTimer = 0, status = 'idle';

    function say(text, ms = 3500) {
        note.textContent = text;
        note.classList.add('on');
        clearTimeout(noteTimer);
        if (ms) noteTimer = setTimeout(() => note.classList.remove('on'), ms);
    }

    function build(list) {
        lines = [];
        // a long pause (before the first line too) is a line of its own: three dots
        list.forEach((l, i) => {
            const prevEnd = i ? list[i - 1].end : 0;
            if (l.t - prevEnd > 5) lines.push({ gap: true, t: prevEnd + (i ? 0.6 : 0), end: l.t, text: '' });
            lines.push(l);
        });
        track.replaceChildren();
        rows = lines.map((l) => {
            const p = document.createElement('p');
            p.className = 'ly-line';
            if (l.gap) {
                p.classList.add('ly-gap');
                p.innerHTML = '<span class="ly-dots"><i></i><i></i><i></i></span>';
            } else {
                for (const w of l.words) {
                    const s = document.createElement('span');
                    s.className = 'w';
                    s.textContent = w.text;
                    p.appendChild(s);
                }
            }
            track.appendChild(p);
            return p;
        });
        current = -2;
        track.style.transform = '';
    }

    function place(i) {
        rows.forEach((r, k) => {
            const d = k - i;
            r.classList.toggle('is-now', d === 0);
            r.classList.toggle('is-past', d < 0);
            r.classList.toggle('is-next', d === 1);
            r.classList.toggle('is-far', Math.abs(d) > 2);
            if (d !== 0) for (const w of r.children) { w.classList.remove('cur'); w.classList.toggle('sung', d < 0); }
        });
        // the line being sung sits at the anchor (40% down); before the first, the first sits a little lower
        const target = rows[Math.max(0, i)];
        if (!target) return;
        const y = el.clientHeight * (i < 0 ? 0.52 : 0.4) - target.offsetTop - target.offsetHeight / 2;
        track.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
    }

    return {
        get status() { return status; },
        async load(song) {
            const id = `${song.title}|${song.artist}`;
            want = id;
            lines = []; rows = []; track.replaceChildren(); current = -2;
            el.classList.remove('has');
            if (!song.title) { status = 'idle'; return; }
            status = 'loading';
            const d = await find(song);
            if (want !== id) return;
            if (!d) { status = 'none'; if (visible) say('No synced lyrics for this song'); return; }
            if (d.instrumental && !d.syncedLyrics && !d.lyricsfile) { status = 'instrumental'; if (visible) say('Instrumental'); return; }
            const parsed = d.lyricsfile ? parseLyricsfile(d.lyricsfile) : parseLRC(d.syncedLyrics || '');
            if (!parsed.lines.length && d.syncedLyrics) Object.assign(parsed, parseLRC(d.syncedLyrics));
            if (!parsed.lines.length) { status = 'none'; if (visible) say('No synced lyrics for this song'); return; }
            build(parsed.lines);
            status = 'ready';
            el.classList.add('has');  // the next tick puts the right line in the middle
        },
        show(on) {
            visible = on;
            el.classList.toggle('on', on);
            if (on && status === 'none') say('No synced lyrics for this song');
            if (on && status === 'instrumental') say('Instrumental');
            if (on) { current = -2; }
        },
        tick(pos) {
            if (!visible || !lines.length) return;
            // the line being sung: the last that has started
            let lo = 0, hi = lines.length - 1, i = -1;
            while (lo <= hi) { const mid = (lo + hi) >> 1; if (lines[mid].t <= pos) { i = mid; lo = mid + 1; } else hi = mid - 1; }
            if (i !== current) { current = i; place(i); }
            if (i < 0) return;
            const l = lines[i], r = rows[i];
            if (l.gap) {
                const p = Math.min(1, Math.max(0, (pos - l.t) / Math.max(0.1, l.end - l.t)));
                r.style.setProperty('--p', p.toFixed(3));
                return;
            }
            // word by word: sung ones lit, the one being sung filling from the left
            for (let k = 0; k < l.words.length; k++) {
                const w = l.words[k], s = r.children[k];
                if (!s) continue;
                const done = pos >= w.end, on = pos >= w.t && !done;
                s.classList.toggle('sung', done);
                s.classList.toggle('cur', on);
                if (on) s.style.setProperty('--p', `${(((pos - w.t) / Math.max(0.05, w.end - w.t)) * 100).toFixed(1)}%`);
            }
        },
        relayout() { if (current > -2) place(current); },
    };
}
