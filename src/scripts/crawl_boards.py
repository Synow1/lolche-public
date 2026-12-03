"""덱파워 학습용 판 기록 모으기 (롤체지지 API).

티어가 골고루 섞이게: 판 기록에 나온 사람들 중 판이 적게 모인 티어 사람부터 다음으로 받는다.
결과: data/power/boards.jsonl.gz  한 줄 = 한 판
  {"id": 매치ID, "s": 세트, "p": 패치, "t": 시각, "lt": 로비 평균 티어 숫자,
   "b": [[등수, 레벨, 티어 숫자, [[유닛, 별, 희귀도, [템...]]...], [[시너지, 단계, 인원]...], "이름#태그", 탈락 라운드, 남은 골드] x8]}  (끝 두 칸은 2026-11-13부터)

python3 scripts/crawl_boards.py [새로 모을 판수=4000] [최대요청=600]   (매일 점검: 300 80)
"""
import gzip
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
OUT = ROOT / "data" / "power" / "boards.jsonl.gz"
DAK = "https://tft.dakgg.io/api/v1/"
KEEP_DAYS = 42  # 이보다 오래된 판은 지운다 (학습은 build_power.py가 최근 3주 위주로 고름)


def season_now():
    """지금 세트 (data/patch_state.json의 패치 앞자리: 18.5c -> set18). 세트가 바뀌면 옛 세트 판은 지워진다."""
    import setinfo
    return setinfo.SEASON


SEASON = season_now()
UA = {"User-Agent": "lolche-note/1.0 (personal study app)"}
SEEDS = ["Synow#KR1", "이렐꼴1픽#KR1", "날씨가너무덥네요#KR1"]
# 티어 묶음 (판을 고르게 모으는 단위)
BUCKET = {"IRON": 0, "BRONZE": 0, "SILVER": 1, "GOLD": 2, "PLATINUM": 3, "EMERALD": 4, "DIAMOND": 5, "MASTER": 6, "GRANDMASTER": 7, "CHALLENGER": 7}
TNUM = {"IRON": 0, "BRONZE": 1, "SILVER": 2, "GOLD": 3, "PLATINUM": 4, "EMERALD": 5, "DIAMOND": 6, "MASTER": 7, "GRANDMASTER": 8, "CHALLENGER": 9}


def rid_of(s):
    return s["gameName"] + "#" + s["tagLine"] if s and s.get("gameName") and s.get("tagLine") else ""


def lb(lt):
    """로비 평균 티어 숫자(0 아이언 ~ 9 챌) -> 사람 티어 묶음과 같은 칸 (BUCKET)"""
    t = round(lt)
    return 0 if t <= 1 else min(7, t - 1)


def get(path, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(DAK + path, headers=UA), timeout=30) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (404, 400):
                return None
            time.sleep(3 * (k + 1))
        except Exception:
            time.sleep(3 * (k + 1))
    return None


def _units_ok(boards, set_num):
    """보드의 유닛 ID에 다른 세트 번호가 섞여 있으면 False (출시 전환기 dak.gg 오태깅 차단)."""
    import re
    want = str(set_num)
    seen_set = []
    for b in boards or []:
        us = b[3] if isinstance(b, list) and len(b) > 3 else (b.get("units") if isinstance(b, dict) else [])
        for u in us or []:
            cid = u[0] if isinstance(u, list) else (u.get("character_id") or "")
            m = re.match(r"^(?:TFT|Set|DA_)(\d+)b?_", cid, re.I) or re.match(r"^DA_[A-Za-z]+?(\d+)(?:_|$)", cid)
            if m:
                seen_set.append(m.group(1))
    if not seen_set:
        return True
    return sum(1 for x in seen_set if x == want) >= len(seen_set) * 0.6


def load(keep_days=KEEP_DAYS):
    """있는 판 읽기. 다른 세트 판·keep_days보다 오래된 판은 빼고, 뺀 게 있으면 파일을 다시 쓴다."""
    have, dropped = {}, 0
    cut = (time.time() - keep_days * 86400) * 1000
    set_num = SEASON.replace("set", "")
    if OUT.exists():
        try:
            with gzip.open(OUT, "rt", encoding="utf-8") as f:
                for line in f:
                    try:
                        m = json.loads(line)
                    except ValueError:
                        break
                    if (m.get("s") or "set" + str(m.get("p", "0")).split(".")[0]) != SEASON or m["t"] < cut or not _units_ok(m.get("b"), set_num):
                        dropped += 1
                        continue
                    have[m["id"]] = m
        except EOFError:  # 끝이 잘린 파일 (중간에 꺼진 수집)
            dropped += 1
    if dropped:
        with gzip.open(OUT, "wt", encoding="utf-8") as f:
            for m in have.values():
                f.write(json.dumps(m, ensure_ascii=False, separators=(",", ":")) + "\n")
        print(f"옛 판 {dropped}개 지움 (다른 세트이거나 {keep_days}일 넘음)")
    return have


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    pbe = "--pbe" in sys.argv[1:]
    goal = int(args[0]) if len(args) > 0 else (1500 if pbe else 4000)
    cap = int(args[1]) if len(args) > 1 else (160 if pbe else 600)
    global OUT, SEASON
    if pbe:
        import setinfo
        OUT = ROOT / "data" / "power" / f"boards_s{setinfo.NUM}.jsonl.gz"
        SEASON = f"set{setinfo.NUM}"
    keep_days = 14 if pbe else KEEP_DAYS
    shard = "pbe1" if pbe else "kr"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    have = load(keep_days)
    print(f"[{'PBE ' + SEASON if pbe else SEASON}] 있던 판", len(have))
    goal += len(have)
    cnt = [0] * 8
    for m in have.values():
        cnt[lb(m["lt"])] += 1
    queue = {b: [] for b in range(8)}
    seen = set()
    seeds = ["Mortdog#PBE", "Synow#KR1"] if pbe else SEEDS
    for s in seeds:
        queue[4 if pbe else 2].append(s)
        seen.add(s)
    # 모아 둔 최근 판(2일)에 나온 사람들도 후보로 (너무 많이 쌓으면 방금 찾은 오늘 패치 활동 유저보다 밀리므로 묶음별 상한)
    import random
    newest = max((m["t"] for m in have.values()), default=0)
    pool = [(b[5], b[2]) for m in have.values() if m["t"] >= newest - 2 * 86400000 for b in m["b"] if len(b) > 5 and b[5] and (pbe or b[2] is not None)]
    random.shuffle(pool)
    for rid, t in pool:
        if rid not in seen:
            bk = 4 if pbe else (0 if t <= 1 else min(7, t - 1))
            if len(queue[bk]) >= (80 if pbe else 120):
                continue
            seen.add(rid)
            queue[bk].append(rid)
    if not pbe:
        # 그마·챌 최근 1등 판 사람들도 씨앗으로 (2026-12-03: 새 시즌 둘째 날 친구들 판 0·순위표 비어 요청 3번에 0판으로 끝남)
        rw = get("recent-win-matches?shard=kr") or {}
        if all((m.get("season") == SEASON) for m in rw.get("matches") or []):
            for x in rw.get("summoners") or []:
                if x.get("gameName") and x.get("tagLine"):
                    rid = x["gameName"] + "#" + x["tagLine"]
                    if rid not in seen:
                        queue[7].append(rid)
                        seen.add(rid)
        # 랭커 몇 명도 씨앗으로 (마스터+)
        lbd = get(f"leaderboards/summoners/kr?page=1&queueId=1100&season={SEASON}") or {}
        sm = {x["puuid"]: x for x in lbd.get("summoners", [])}
        for r in (lbd.get("summonerRankings") or [])[:40]:
            s = sm.get(r.get("puuid"))
            if s and s.get("gameName") and s.get("tagLine"):
                rid = s["gameName"] + "#" + s["tagLine"]
                if rid not in seen:
                    queue[7].append(rid)
                    seen.add(rid)
    reqs, new, named = 0, 0, 0
    f = gzip.open(OUT, "at", encoding="utf-8")
    try:
        while reqs < cap and len(have) < goal:
            order = sorted(range(8), key=lambda b: cnt[b])
            b = next((b for b in order if queue[b]), None)
            if b is None:
                break
            rid = queue[b].pop(0)
            name, tag = rid.split("#")
            q_param = "" if pbe else "&queueId=1100"
            d = get(f"summoners/{shard}/{urllib.parse.quote(name + '-' + tag)}/matches?season={SEASON}&page=1{q_param}")
            reqs += 1
            time.sleep(0.25 if pbe else 0.4)
            if not d:
                continue
            sms = {x["puuid"]: x for x in d.get("summoners", [])}
            lgs = {x["puuid"]: x for x in d.get("summonerLeagues", []) if x.get("queueId") == 1100}
            # 방금 받은 최신 판에 등장한 활동 유저를 우선 탐색할 수 있게 큐에 추가
            fresh_ms = d.get("matches", [])
            has_recent = any(m.get("gameCreatedAt", 0) >= (time.time() - 2 * 86400) * 1000 for m in fresh_ms)
            for x in sms.values():
                if not x.get("gameName") or not x.get("tagLine"):
                    continue
                r2 = x["gameName"] + "#" + x["tagLine"]
                if r2 in seen:
                    continue
                if pbe:
                    seen.add(r2)
                    if has_recent:
                        queue[4].insert(0, r2)
                    else:
                        queue[4].append(r2)
                else:
                    l = lgs.get(x["puuid"])
                    if not l or l.get("tier") not in BUCKET:
                        continue
                    seen.add(r2)
                    bk2 = BUCKET[l["tier"]]
                    if has_recent:
                        queue[bk2].insert(0, r2)
                    else:
                        queue[bk2].append(r2)
            for m in d.get("matches", []):
                old = have.get(m["matchId"])
                if old and any(len(b) < 6 for b in old["b"]) and len(m.get("participants", [])) == 8:  # 이름 없이 모은 옛 판 -> 이름 채우기
                    byp = {(p["placement"], p["level"]): rid_of(sms.get(p["puuid"])) for p in m["participants"]}
                    for b in old["b"]:
                        if len(b) < 6:
                            b.append(byp.get((b[0], b[1]), ""))
                    named += 1
                ok_q = (m.get("queueId") in (1090, 1100)) if pbe else (m.get("queueId") == 1100)
                if not ok_q or m["matchId"] in have or len(m.get("participants", [])) != 8:
                    continue
                if pbe:
                    tiers = [None] * 8
                    lt = 5.0
                else:
                    tiers = [TNUM.get((lgs.get(p["puuid"]) or {}).get("tier", ""), None) for p in m["participants"]]
                    known = [t for t in tiers if t is not None]
                    if not known:
                        continue
                    lt = round(sum(known) / len(known), 2)
                if m["gameCreatedAt"] < (time.time() - keep_days * 86400) * 1000:
                    continue
                if not _units_ok(m.get("participants"), SEASON.replace("set", "")):
                    continue
                rec = {"id": m["matchId"], "s": SEASON, "p": m.get("patchVersion") or (SEASON.replace("set", "") + ".1"), "t": m["gameCreatedAt"], "lt": lt,
                       "b": [[p["placement"], p["level"], tiers[i],
                              [[u["character_id"], u["tier"], u.get("rarity", 0), u.get("items") or []] for u in p.get("units", [])],
                              [[t["name"], t.get("tier_current", 0), t.get("num_units", 0)] for t in p.get("traits", [])],
                              rid_of(sms.get(p["puuid"])),  # 누가 (덱파워 탭 '최근 센 판')
                              p.get("lastRound"), p.get("goldLeft")]  # 탈락한 라운드(1-1부터 센 번호)·남은 골드 (2026-11-13부터. 옛 판에는 없음)
                             for i, p in enumerate(m["participants"])]}
                have[m["matchId"]] = rec
                f.write(json.dumps(rec, ensure_ascii=False, separators=(",", ":")) + "\n")
                new += 1
                cnt[lb(lt)] += 1
            if reqs % 25 == 0:
                print(f"요청 {reqs} · 판 {len(have)} (+{new}) · 티어별 {cnt}", flush=True)
    finally:
        f.close()
        if named:  # 옛 판에 이름 채운 게 있으면 파일 다시 쓰기
            with gzip.open(OUT, "wt", encoding="utf-8") as g:
                for m in have.values():
                    g.write(json.dumps(m, ensure_ascii=False, separators=(",", ":")) + "\n")
            print(f"옛 판 {named}개에 이름 채움")
    print(f"끝: 요청 {reqs} · 판 {len(have)} (+{new}) · 티어별 {cnt}")


if __name__ == "__main__":
    main()
