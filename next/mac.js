// What Lanyard tells: the Discord status, and from the stole.cc Helper on the Mac what's playing
// there and what was played (see History in helper/main.swift).

export const fold = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
const norm = (s) => fold2(s).replace(/\s*[([].*?[)\]]/g, '').replace(/\s+(feat|ft)\.?\s.*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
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

// a song from anywhere: from the playlist, else from Apple's search (remembered)
export function makeFinder(tracks) {
    const own = new Map(tracks.map((t) => [songKey(t.title, t.artist), t])), jobs = new Map();
    return (item) => {
        const key = songKey(item.title, item.artist);
        if (jobs.has(key)) return jobs.get(key);
        const job = (async () => {
            const t = own.get(key);
            if (t) return t;
            try {
                for (const q of [`${item.artist} ${item.title}`, item.title]) {
                    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=25&country=de`);
                    const r = ((await res.json()).results || []).find((x) => norm(x.trackName) === norm(item.title) && norm(x.artistName).includes(lead(item.artist)));
                    if (r) return { id: String(r.trackId), title: r.trackName, artist: r.artistName, album: r.collectionName || '', art: (r.artworkUrl100 || '').replace('100x100bb', '512x512bb'), preview: r.previewUrl || '', url: r.trackViewUrl || '', ms: r.trackTimeMillis || 0 };
                }
            } catch { jobs.delete(key); }
            return null;
        })();
        jobs.set(key, job);
        return job;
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
