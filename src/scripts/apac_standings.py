"""APAC TFT official standings. Also runs independently in lolche-public."""
import json
import re
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path


def payload(page):
    # Next.js may send the same Flight stream directly or split across script tags.
    chunks = re.findall(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', page)
    return ''.join(map(json.loads, chunks)) if chunks else page


def boards(page):
    return 1 + max([0] + [int(i) for i in re.findall(r'standings(?:/|\?lb=)(\d{1,2})\b', page)])


def parse(page):
    text = payload(page)
    match = re.search(r'"rows"\s*:\s*(?=\[\{"player_id")', text)
    if not match:
        if 'player_id' in text:
            raise ValueError('APAC 순위표 구조 변경')
        return []
    entries, _ = json.JSONDecoder().raw_decode(text[match.end():])
    entries.sort(key=lambda x: x['rank'])
    rounds = sorted({int(k) for o in entries for k, v in (o.get('round_points') or {}).items() if v})
    rows = []
    for o in entries:
        points = o.get('round_points') or {}
        places = [9 - points[str(i)] if points.get(str(i)) else 0 for i in rounds]
        if any(p < 0 or p > 8 for p in places):
            raise ValueError('잘못된 경기 점수')
        r = dict(n=o['player_name'], r=(o.get('player_region') or '').lower(), rank=o['rank'],
                 pts=o['segment_points'], g=sum(bool(p) for p in places), p=places,
                 w=o.get('first_place_count', 0), t4=o.get('top4_count', 0),
                 out=bool(o.get('is_eliminated') or o.get('tier') == 'eliminated'))
        if o.get('tier') and o['tier'] not in ('normal', 'eliminated'):
            r['adv'] = o['tier']
        if '"checkmateWinnerId":"' + o['player_id'] + '"' in text:
            r['winner'] = True
        rows.append(r)
    return rows


def collect(season, slug):
    if not re.fullmatch(r'tpc\d+', slug):
        raise ValueError(slug)
    stages = []
    url = f'https://set{int(season)}.apactft.com/{slug}/standings/'
    def read(i):
        with urllib.request.urlopen(urllib.request.Request(url + str(i), headers={'User-Agent':'Mozilla/5.0'}), timeout=20) as res:
            if not res.url.startswith(url):
                raise ValueError('다른 시즌으로 이동')
            return res.read().decode()
    first = read(0)
    for i in range(min(boards(first), 5)):
        rows = parse(read(i) if i else first)
        if not rows:
            raise ValueError('공식 순위표 누락')
        if not any(r['g'] for r in rows):
            continue
        if i:
            rows = [r for r in rows if r['g']]
        if len(rows) != (8 if i else 32):
            raise ValueError('불완전한 프로 서킷 순위표')
        stages.append(dict(name='결승' if i else '스위스', final=bool(i), table=rows))
    return stages


def filter_points(points, tours, season):
    # MetaTFT sometimes relabels last season's totals before cup 1 is over.
    cups = [e for t in tours if t['set'] == season and t['kind'] == 'tpc' and t['region'] == 'APAC'
            for e in t['events'] if e.get('champion')]
    for key in list(points):
        if key.startswith(f'S{season}|') and (not cups or any((r.get('pts') or 0) > 42 * len(cups) for r in points[key])):
            del points[key]


def refresh(data, cache):
    now = datetime.now(timezone(timedelta(hours=9)))
    for t in data['tournaments']:
        if t['region'] != 'APAC' or t['kind'] != 'tpc':
            continue
        for e in t['events']:
            if not e.get('slug') or not e.get('start') or not e.get('end'):
                continue
            if not (e['start'] <= now.date().isoformat() and (now.date()-timedelta(days=2)).isoformat() <= e['end']):
                continue
            key = str(t['set']) + '/' + e['slug']
            old = cache.get(key, {}).get('stages', e['stages'])
            stages = collect(t['set'], e['slug'])
            if not stages or len(stages) < len(old):
                continue
            if any(sum(r['g'] for r in s['table']) < sum(r['g'] for r in prev['table']) for s, prev in zip(stages, old)):
                continue
            if stages != old or key not in cache:
                cache[key] = dict(stages=stages, updated=now.isoformat(timespec='seconds'))
            print(key, [(s['name'], len(s['table']), max(r['g'] for r in s['table'])) for s in stages])


if __name__ == '__main__':
    path = Path('apac-live.json')
    cache = json.loads(path.read_text()) if path.exists() else {}
    refresh(json.loads(Path('docs/esports.json').read_text()), cache)
    if cache:
        path.write_text(json.dumps(cache, ensure_ascii=False, separators=(',', ':')) + '\n')
