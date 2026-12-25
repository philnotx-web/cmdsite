#!/usr/bin/env python3
"""Find the cover and the preview of every song under "Recently played" and keep them in covers.json.

Run from the repository root:  python3 tools/update_covers.py
Uses only the standard library, so it runs as is on a GitHub Actions runner.

- What was played comes from Lanyard, where the stole.cc Helper puts it (see History in helper/main.swift).
- A song is looked up once: Apple Music's search page knows its number (also of songs that can only be
  streamed, which Apple's open search API doesn't have), the lookup API its album and preview.
- A song Apple doesn't have is asked for again after a week.
- covers.json has one song per line, in the order they were found, so an update only adds lines.
"""
import base64
import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

USER = '832332232982528000'
COUNTRY = 'de'
OUT = Path(__file__).resolve().parent.parent / 'covers.json'
ART, PREVIEW = 'https://is1-ssl.mzstatic.com/image/thumb/', 'https://audio-ssl.itunes.apple.com/itunes-assets/'
UA = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 '
      '(KHTML, like Gecko) Version/17.0 Safari/605.1.15')
WEEK = 7 * 86400
PER_RUN = int(sys.argv[1]) if len(sys.argv) > 1 else 300


def fetch(url, tries=3):
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Language': 'de-DE,de;q=0.9'})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode('utf-8')
        except Exception as e:  # network hiccups, or too many questions: back off and retry
            if n == tries - 1:
                raise
            print(f'fetch failed ({e}), retrying', file=sys.stderr)
            time.sleep(8 * (n + 1))


def norm(s):
    s = unicodedata.normalize('NFKD', (s or '').lower())
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r'\s*[(\[].*?[)\]]', '', s) if re.sub(r'\s*[(\[].*?[)\]]', '', s).strip() else s
    s = re.sub(r'\s+(feat|ft)\.?\s.*$', '', s)
    return ' '.join(re.findall(r'\w+', s))


def played():
    """Every song of the history, the latest first: (title, artist, album)."""
    kv = json.loads(fetch(f'https://api.lanyard.rest/v1/users/{USER}'))['data']['kv']
    songs = [tuple(p[:4]) for p in json.loads(kv.get('recent') or '{}').get('p', [])]
    meta = json.loads(kv.get('hist') or 'null')
    if meta and meta.get('n'):
        packed = base64.b64decode(''.join(kv.get(f'hist{i}', '') for i in range(meta['n'])))
        ix = json.loads(zlib.decompress(packed, -15))
        songs += [(t, ix['a'][a], ix['l'][l], at) for t, a, l, at, *_ in ix['s']]
    songs.sort(key=lambda s: -s[3])
    return list(dict.fromkeys((t, a or '', l or '') for t, a, l, _ in songs))


def ask(term):
    """What Apple Music's search page lists as songs."""
    page = fetch('https://music.apple.com/%s/search?%s' % (COUNTRY, urllib.parse.urlencode({'term': term})))
    time.sleep(0.4)
    data = json.loads(re.search(r'<script[^>]*id="serialized-server-data"[^>]*>(.*?)</script>', page, re.S).group(1))
    return [i for s in data['data'][0]['data'].get('sections', []) if s.get('itemKind') == 'trackLockup' for i in s['items']]


def search(song):
    """The songs with that name by that artist on Apple Music: {number: its artwork}. None if it couldn't be asked."""
    title, artist, record = song
    bare = re.sub(r'\s*\([^)]*\)', '', title).strip() or title
    names = [n for n in (norm(x) for x in re.split(r',|&', artist)) if n]
    out = {}
    try:
        for term in (f'{re.split(r",|&", artist)[0].strip()} {bare}', f'{bare} {re.sub(r" - (Single|EP)$", "", record)}'):
            for i in ask(term):
                by = norm(' '.join(l['title'] for l in i.get('subtitleLinks') or []) or i.get('artistName', ''))
                url = ((i.get('artwork') or {}).get('dictionary') or {}).get('url', '')
                if norm(i['title']) == norm(title) and any(n in by for n in names) and url.startswith(ART):
                    out[i['contentDescriptor']['identifiers']['storeAdamID']] = url[len(ART):].rsplit('/', 1)[0]
            if out:
                break
    except Exception as e:
        print(f'{title} by {artist}: {e}', file=sys.stderr)
        return None
    return out


def lookup(ids):
    out = {}
    for i in range(0, len(ids), 150):
        res = json.loads(fetch(f'https://itunes.apple.com/lookup?id={",".join(ids[i:i + 150])}&country={COUNTRY}', tries=5))
        for r in res.get('results', []):
            if r.get('trackId'):
                out[str(r['trackId'])] = r
    return out


def album(name):
    return norm(re.sub(r' - (Single|EP)$', '', name or ''))


def main():
    kept = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {'songs': [], 'missing': []}
    songs, now = played(), int(time.time())
    if not songs:
        sys.exit('no history on Lanyard, leaving covers.json alone')
    has = {tuple(s[:3]) for s in kept['songs']}
    missing = {tuple(m[:3]): m[3] for m in kept['missing']}
    todo = [s for s in songs if s not in has and now - missing.get(s, 0) > WEEK][:PER_RUN]
    if not todo:
        print(f'nothing new ({len(has)} songs)')
        return
    with ThreadPoolExecutor(3) as pool:
        found = dict(zip(todo, pool.map(search, todo)))
    info = lookup(sorted({i for f in found.values() if f for i in f}))
    added = 0
    for s in todo:
        f = found[s]
        if f is None:
            continue
        if not f:
            missing[s] = now
            continue
        # the one from the album it was played from, else the first with a preview
        best = min(f, key=lambda i: (album(info.get(i, {}).get('collectionName')) != album(s[2]), not info.get(i, {}).get('previewUrl')))
        r = info.get(best, {})
        kept['songs'].append([*s, best, f[best], (r.get('previewUrl') or '').removeprefix(PREVIEW), r.get('trackTimeMillis') or 0])
        missing.pop(s, None)
        added += 1
    here = set(songs)
    # what fell out of the history isn't needed any more, but only once there's a lot of it
    if len(kept['songs']) > len(songs) + 300:
        kept['songs'] = [s for s in kept['songs'] if tuple(s[:3]) in here]
    line = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    OUT.write_text('{"songs":[\n' + ',\n'.join(line(s) for s in kept['songs']) + '\n],"missing":[\n'
                   + ',\n'.join(line([*k, v]) for k, v in missing.items() if k in here) + '\n]}\n', encoding='utf-8')
    print(f'+{added} covers, {len(kept["songs"])} in all, {len(missing)} not on Apple Music, {len(songs)} played')


if __name__ == '__main__':
    main()
