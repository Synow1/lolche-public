"""현재 통계 패치의 랭크 최종 보드만 익명화한다. 이름, 매치 ID, 시각 등 원본 필드는 내보내지 않는다."""
import base64
import gzip
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"


def pack(match, db, indexes, missing):
    units, items, traits = indexes
    names = db["names"]
    out = bytearray()
    for place, level, _, team, synergies, *_ in match["b"]:
        roster = []
        for api, stars, _, gear in team:
            name = names["u"].get(api, [None])[0]
            if name not in units:
                missing[api] += 1
                continue
            worn = [items[names["i"][i]] for i in gear if names["i"].get(i) in items]
            roster.append([units[name], stars, len(worn), *worn])
        active = sorted({traits[names["t"][k][0]] for k, tier, _ in synergies
                         if tier > 0 and k in names["t"] and names["t"][k][0] in traits})
        if not roster or not 1 <= place <= 8:
            continue
        out.extend((place, level, len(roster)))
        for row in roster:
            out.extend(row)
        out.extend([len(active), *active])
    return out


def main():
    db = json.loads((SITE / "db.json").read_text())
    indexes = [{name: i for i, name in enumerate(source)} for source in
               (db["units"], db["info"]["i"], db["info"]["t"])]
    assert max(map(len, indexes)) <= 256
    patch = db["patch"]
    matches = {}
    with gzip.open(ROOT / "data/power/boards.jsonl.gz") as source:
        for line in source:
            m = json.loads(line)
            if m["p"] == patch and m["s"] == "set" + patch.split(".")[0]:
                matches[m["id"]] = m
    missing = Counter()
    out = bytearray()
    for m in sorted(matches.values(), key=lambda x: x["t"], reverse=True)[:10000]:
        out.extend(pack(m, db, indexes, missing))
    result = dict(patch=patch, units=list(indexes[0]), items=list(indexes[1]),
                  traits=list(indexes[2]), boards=base64.b64encode(out).decode())
    (SITE / "lab.json").write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(patch, min(len(matches), 10000), "games", len(out), "bytes, 제외", missing.most_common(8))


if __name__ == "__main__":
    main()
