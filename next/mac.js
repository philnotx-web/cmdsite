// What Lanyard tells: the Discord status, and from the stole.cc Helper on the Mac what's playing
// there and what was played (see History in helper/main.swift).

export const fold = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
const norm = (s) => { const f = fold2(s), bare = f.replace(/\s*[([].*?[)\]]/g, ''); return (bare.trim() ? bare : f).replace(/\s+(feat|ft)\.?\s.*$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); };
const fold2 = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const lead = (s) => norm((s || '').split(/,|&|\s+x\s+|\s+(?:feat|ft)\.?\s/i)[0]);
export const songKey = (title, artist) => `${lead(artist)}|${norm(title)}`;

export function ago(ms) {
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 90) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    const d = Math.floor(s / 86400);
    return d === 1 ? 'yesterday' : `${d} days ago`;
}

// A song from anywhere, with its cover and preview: from the playlist, else from covers.json, where a
// robot keeps everything I've played (tools/update_covers.py). What's too new for that is asked for at
// Apple's search. It only answers about 20 questions a minute, so they wait in line and are asked again
// when it's had enough; the answers are remembered. got() is told what's known as soon as it is: until
// Apple says more, a new song from a known album has at least its cover.
const ART = 'https://is1-ssl.mzstatic.com/image/thumb/', PREVIEW = 'https://audio-ssl.itunes.apple.com/itunes-assets/', KEEP = 'stole:found';
const record = (artist, album) => `${lead(artist)}|${norm((album || '').replace(/ - (Single|EP)$/, ''))}`;
export function makeFinder(tracks, url) {
    const own = new Map(tracks.map((t) => [songKey(t.title, t.artist), t])), jobs = new Map(), wait = (ms) => new Promise((yes) => { setTimeout(yes, ms); });
    let shelf = null, line = Promise.resolve(), kept = {};
    try { kept = JSON.parse(localStorage.getItem(KEEP)) || {}; } catch { /* private mode */ }
    const covers = () => (shelf ||= (async () => {
        const songs = new Map(), records = new Map();
        try {
            const res = await fetch(url, { priority: 'low' });
            if (!res.ok) throw new Error(res.status);
            for (const [title, artist, album, id, art, preview, ms] of (await res.json()).songs) {
                const t = { id, title, artist, album, art: `${ART}${art}/512x512bb.jpg`, preview: preview && PREVIEW + preview, url: '', ms }, k = songKey(title, artist);
                if (songs.has(k)) songs.get(k).push(t); else songs.set(k, [t]);
                if (album) records.set(record(artist, album), t.art);
            }
        } catch { shelf = null; }
        return { songs, records };
    })());
    // one question at a time, with a pause after each
    const ask = (q) => { const job = line.then(async () => { for (let n = 0; ; n++) { try { const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=25&country=de`); if (!res.ok) throw new Error(res.status); return (await res.json()).results || []; } catch { if (n > 2) return null; await wait(30000 * (n + 1)); } } }); line = job.then(() => wait(3100)); return job; };
    async function find(item, key, got, later) {
        const mine = own.get(key);
        if (mine) return mine;
        const { songs, records } = await covers(), all = songs.get(key), album = record(item.artist, item.album);
        if (all) return all.find((t) => record(t.artist, t.album) === album) || all.find((t) => t.preview) || all[0];
        if (kept[key]) return kept[key];
        const art = item.album && records.get(album);
        if (art) got({ id: '', title: item.title, artist: item.artist, album: item.album, art, preview: '', url: '', ms: 0 });
        for (const q of [`${item.artist} ${item.title}`, item.title]) {
            const res = await ask(q), r = res?.find((x) => norm(x.trackName) === norm(item.title) && norm(x.artistName).includes(lead(item.artist)));
            if (!res) { later(); return null; }
            if (!r) continue;
            const t = { id: String(r.trackId), title: r.trackName, artist: r.artistName, album: r.collectionName || '', art: (r.artworkUrl100 || '').replace('100x100bb', '512x512bb'), preview: r.previewUrl || '', url: r.trackViewUrl || '', ms: r.trackTimeMillis || 0 };
            kept = Object.fromEntries([...Object.entries(kept).slice(-60), [key, t]]);
            try { localStorage.setItem(KEEP, JSON.stringify(kept)); } catch { /* private mode */ }
            return t;
        }
        return null;
    }
    return (item, got = () => {}) => {
        // (the same song can be on two albums, with two covers)
        const key = songKey(item.title, item.artist), job = `${key}|${norm(item.album)}`;
        if (!jobs.has(job)) jobs.set(job, find(item, key, got, () => jobs.delete(job)));
        return jobs.get(job).then((t) => { if (t) got(t); return t; });
    };
}

async function inflate(b64) {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

export function watch(id, { onPerson, onLive, onPlayed }) {
    let recent = [], index = [], recentRaw = null, indexAt = null;
    const key = (o) => `${fold(o.title)}\u001f${fold(o.artist)}\u001f${fold(o.album)}`;
    function live(kv) {
        let m = null;
        try { m = kv.music ? JSON.parse(kv.music) : null; } catch { m = null; }
        if (!m?.at || !m.title) return null;
        const age = Date.now() - m.at, end = m.at + Math.max(0, ((m.duration || 0) - (m.position || 0)) * 1000);
        if (m.state === 'playing') {
            if (age < 5 * 60e3 || Date.now() < end + 60e3) return { title: m.title, artist: m.artist, now: true };
            if (Date.now() < end + 8 * 60e3) return { title: m.title, artist: m.artist, now: false };
        } else if (m.state === 'paused' && age < 10 * 60e3) return { title: m.title, artist: m.artist, now: false };
        return null;
    }
    async function played(kv) {
        let changed = false;
        if (kv.recent !== recentRaw) {
            recentRaw = kv.recent;
            changed = true;
            try { recent = (JSON.parse(kv.recent || '{}').p || []).map(([title, artist, album, at]) => ({ title, artist, album, at: at * 1000 })); } catch { recent = []; }
        }
        let meta = null;
        try { meta = kv.hist ? JSON.parse(kv.hist) : null; } catch { meta = null; }
        if (meta?.n && meta.at !== indexAt && 'DecompressionStream' in window) {
            const pieces = Array.from({ length: meta.n }, (_, i) => kv[`hist${i}`]);
            if (pieces.every((x) => typeof x === 'string')) {
                try {
                    const ix = JSON.parse(await inflate(pieces.join('')));
                    index = (ix.s || []).map(([title, a, l, at]) => ({ title, artist: ix.a[a] || '', album: ix.l[l] || '', at: at * 1000 }));
                    indexAt = meta.at;
                    changed = true;
                } catch { /* half written: next time */ }
            }
        }
        if (!changed) return;
        const songs = new Map(index.map((s) => [key(s), { ...s }]));
        for (const p of recent) { const s = songs.get(key(p)); if (!s) songs.set(key(p), { ...p }); else if (p.at > s.at) s.at = p.at; }
        onPlayed({ recent, songs: [...songs.values()].sort((a, b) => b.at - a.at) });
    }
    async function poll() {
        if (document.hidden) return;
        try {
            const body = await (await fetch(`https://api.lanyard.rest/v1/users/${id}`, { cache: 'no-store' })).json();
            if (!body.success) return;
            onPerson(body.data);
            let raw = null;
            try { raw = JSON.parse(body.data.kv?.music || 'null'); } catch { raw = null; }
            onLive(live(body.data.kv || {}), raw);
            played(body.data.kv || {});
        } catch { /* it asks again */ }
    }
    poll();
    setInterval(poll, 20000);
    document.addEventListener('visibilitychange', poll);
}
