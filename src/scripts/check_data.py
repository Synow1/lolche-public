#!/usr/bin/env python3
"""갱신한 데이터가 비지 않았는지 확인한다. 이상하면 종료 코드 1 (update.sh가 멈추고 앱에 올리지 않음).

사용법:
    python3 scripts/check_data.py raw    # MetaTFT 원문(raw/lookup_ko.json)
    python3 scripts/check_data.py site   # 앱에 들어가는 site/*.json

2026-11-06: 18.6 갱신 때 MetaTFT 원문 아이템 목록이 잠깐 비어 있었는데 그대로 빌드해서
아이템 티어표·상징 → 덱·아이템 설명이 하루 동안 통째로 비었다. 그런 일을 막으려고 만든 검사.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(rel):
    p = ROOT / rel
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def n(x):
    return len(x) if isinstance(x, (list, dict)) else 0


def check_raw():
    lk = load("raw/lookup_ko.json")
    if lk is None:
        return ["raw/lookup_ko.json 없음"]
    need = {"units": 40, "items": 80, "traits": 20, "augments": 100}
    return [f"lookup_ko.{k} {n(lk.get(k))}개 (최소 {v})" for k, v in need.items() if n(lk.get(k)) < v]


def check_site():
    bad = []
    db = load("site/db.json") or {}
    info = db.get("info") or {}
    for k, v, label in [("i", 80, "아이템 설명"), ("t", 20, "시너지 설명"), ("a", 100, "증강 설명")]:
        if n(info.get(k)) < v:
            bad.append(f"db.json {label} {n(info.get(k))}개 (최소 {v})")
    if n(db.get("units")) < 40:
        bad.append(f"db.json 유닛 {n(db.get('units'))}개")
    if n(db.get("items")) < 50:
        bad.append(f"db.json 아이템 {n(db.get('items'))}개")

    it = load("site/items.json") or {}
    for k, t in (it.get("tiers") or {"all": {}}).items():
        if n(t.get("items")) < 50:
            bad.append(f"items.json {k} 템 {n(t.get('items'))}개")
    if n(it.get("units")) < 30:
        # 새 세트 첫 2주는 tactics.tools(다이아+)에 새 세트 판이 적어 유닛별 템 성적이 비어 있을 수 있다 (2026-12-02 출시일 18개)
        try:
            from datetime import date as _d
            _ss = (load("data/patch_state.json") or {}).get("set_started")
            _fresh = bool(_ss) and (_d.today() - _d.fromisoformat(_ss[:10])).days < 14
        except Exception:
            _fresh = False
        (print if _fresh else bad.append)(f"{'참고(새 시즌 초기): ' if _fresh else ''}items.json 템별 유닛 성적 {n(it.get('units'))}개")

    meta = load("site/meta.json") or {}
    decks = meta.get("decks") or []
    if len(decks) < 5:  # 새 빌드 첫날은 덱이 적어도 MetaTFT 그대로 (2026-11-24 사용자). 받기 실패 수준만 막는다
        bad.append(f"meta.json 덱 {len(decks)}개")
    # 덱 유닛이 이번 세트 도감(s19.json)에 없으면 다른 세트 덱이다 (2026-12-02: MetaTFT 패치가 19.1로 먼저 바뀌었는데
    # 본섭 덱 통계는 아직 TFTSet18이라 덱 32개 전부 '알룬 + Diana·Ivern·Sentinel18' 같은 18시즌 덱으로 나왔다)
    _s19u = {u.get("n") for u in (load("site/s19.json") or {}).get("units") or []}
    if _s19u and decks:
        _odd = [d for d in decks if sum(1 for b in d.get("board") or [] if b.get("u") not in _s19u) >= 2]
        if len(_odd) > len(decks) * 0.2:
            bad.append(f"meta.json 덱 {len(_odd)}/{len(decks)}개에 이번 세트에 없는 유닛 (예: {', '.join(b['u'] for b in _odd[0]['board'] if b.get('u') not in _s19u)[:60]}) — 다른 세트 통계")
    # 덱 탭은 MetaTFT 지금 묶음 그대로여야 한다 (2026-11-24 사용자: "표본 적어도 MetaTFT 데이터 바로 가져와". 지난 목록을 붙잡고 있으면 안 됨)
    rc = ((load("raw/comps_data.json") or {}).get("results") or {}).get("data") or {}
    if rc.get("cluster_id") and str(meta.get("cluster_id")) != str(rc["cluster_id"]):
        bad.append(f"meta.json 덱 묶음 {meta.get('cluster_id')} != MetaTFT 지금 묶음 {rc['cluster_id']} (지난 목록을 붙잡고 있음)")
    if sum(1 for d in decks if n(d.get("board")) >= 5) < len(decks) * 0.9:
        bad.append("meta.json 보드가 빈 덱이 많음")

    gd = load("site/guides.json") or {}
    if n(gd.get("decks")) < 10:
        bad.append(f"guides.json 덱 {n(gd.get('decks'))}개")

    # 월즈 명단: Liquipedia 크라운 본 페이지에 이름이 다 있는데 '미정'으로 남기면 안 됨 (2026-11-13 중국 JOC 4명)
    esp = load("site/esports.json") or {}
    # 2026-12-17 사용자 결정: S급 메이저 + A급 라이엇 글로벌 공식 프로 서킷·지역 결승만 허용 (B/C/D/쇼매치·중국 로컬 TOC/JOC 제외)
    import re as _re_esp
    catalog = load("data/esports/events_catalog.json") or []
    events = esp.get("events_all") or []
    if not catalog or any(x.get("tier") not in ("S", "A") for x in catalog + events):
        bad.append("이스포츠 카탈로그가 비었거나 S/A급 외 대회가 포함됨")
    if any(_re_esp.search(r"\b(toc|joc|jcc)\b", (x.get("id") or "") + " " + (x.get("name") or "") + " " + (x.get("en") or ""), _re_esp.I) for x in catalog + events):
        bad.append("이스포츠 목록에 제외된 중국 로컬 TOC/JOC 대회가 포함됨")
    missing = {x["id"] for x in catalog} - {x["id"] for x in events}
    if missing:
        bad.append(f"esports.json 공식 대회 누락 {sorted(missing)}")
    # 끝난 대회 일정·우승자가 빈 채로 덮이면 안 됨 (2026-12-01: APAC 공식 사이트가 set19로 넘어가 S18 대회 8개가 날짜·우승자 없이 나옴)
    # 2026-12-17: S18 APAC 결승 그랜드 파이널 증발·S18 EMEA TPC1 빈 결승·S16 APAC 결승 우승자 None 등 재발 방지
    from datetime import date as _dt
    _today = _dt.today().isoformat()
    for t in esp.get("tournaments") or []:
        evs = t.get("events") or []
        if evs and not any(e.get("start") or e.get("end") for e in evs):
            bad.append(f"esports.json {t.get('name')}: 이벤트 {len(evs)}개 모두 날짜 없음 (출처 {t.get('source')})")
        if t.get("kind") in ("finals", "tpc") and (t.get("end") or "9999") < _today:
            if t.get("kind") == "finals":
                fin_stages = [s for e in evs for s in (e.get("stages") or []) if s.get("final")]
                if not fin_stages:
                    bad.append(f"esports.json {t.get('name')}: 종료된 지역 결승에 그랜드 파이널 단계 없음")
                for s in fin_stages:
                    tbl = s.get("table") or []
                    if not s.get("champion"):
                        bad.append(f"esports.json {t.get('name')}: 그랜드 파이널 우승자 비어 있음")
                    if sum(1 for r in tbl if r.get("p")) < 8:
                        bad.append(f"esports.json {t.get('name')}: 그랜드 파이널 게임별 등수 누락 ({sum(1 for r in tbl if r.get('p'))}/{len(tbl)})")
            elif t.get("kind") == "tpc":
                for e in evs:
                    if (e.get("end") or "9999") >= _today:
                        continue
                    fin = next((s for s in (e.get("stages") or []) if s.get("final")), None)
                    if not fin or not (fin.get("champion") or e.get("champion")):
                        bad.append(f"esports.json {t.get('name')} {e.get('ev')}: 종료된 TPC 컵에 결승 또는 우승자 없음")
                    elif sum(1 for r in (fin.get("table") or []) if r.get("p")) < 8:
                        bad.append(f"esports.json {t.get('name')} {e.get('ev')}: TPC 결승 게임별 등수 누락")
    cr = esp.get("crown") or {}
    if cr.get("pending"):
        import glob, json as _j, re as _r
        for f in glob.glob(str(ROOT / "data/esports/lq_*Tacticians_Crown.json")):
            w = (_j.load(open(f)).get("parse") or {}).get("wikitext", {}).get("*", "")
            i = w.find("==Participants==")
            names = [x for x in _r.findall(r"^\|([^{|=\n][^|\n]*)$", w[i:w.find("==Results==", i)], flags=_r.M) if x.strip() and x.strip().upper() != "TBD"] if i >= 0 else []
            if cr.get("name") and len(names) >= n(cr.get("players")) + sum(x.get("n", 0) for x in cr["pending"]) and len(names) > n(cr.get("players")):
                bad.append(f"esports.json 월즈 미정 {sum(x.get('n', 0) for x in cr['pending'])}자리인데 Liquipedia 본 페이지엔 {len(names)}명 다 있음 ({Path(f).name})")

    # 본섭 랭크 기록 (2026-11-23: PBE 기간에 snap_rank·snap_dist·build_friends가 공략 세트(set19)로 받아 이틀 동안 빈 채로 넘어갔다)
    # 단, 새 세트 출시 초기 14일(data/patch_state.json set_started)에는 아직 친구들이 새 시즌 랭크를 안 돌렸거나 스냅샷이 막 시작된 날이라 경고만 출력
    sys.path.insert(0, str(ROOT / "scripts"))
    import setinfo
    from datetime import date, timedelta
    fresh_set = False
    try:
        _st = load("data/patch_state.json") or {}
        if _st.get("set_started"):
            fresh_set = (date.today() - date.fromisoformat(_st["set_started"][:10])).days < 14
    except Exception:
        pass
    for kind, label in (("rank", "한국 랭킹 스냅샷(snap_rank)"), ("dist", "티어 분포(snap_dist)")):
        files = sorted((ROOT / "data" / kind / setinfo.SEASON).glob("20*.json"))
        last = files[-1].stem if files else ""
        if not last or last < (date.today() - timedelta(days=2)).isoformat():
            msg = f"{label} {setinfo.SEASON} 마지막 {last or '없음'} (이틀 넘게 안 쌓임)"
            if fresh_set:
                print("참고(새 시즌 초기):", msg)
            else:
                bad.append(msg)
    fr = (load("site/friends.json") or {}).get("players") or []
    if fr and not any(p.get("matches") or p.get("_logs") for p in fr):
        msg = f"friends.json 친구 {len(fr)}명 전원 판·LP 기록 0 ({setinfo.SEASON})"
        if fresh_set:
            print("참고(새 시즌 초기):", msg)
        else:
            bad.append(msg)

    # 19시즌 도감 수치 (2026-11-23): format="percent"를 못 읽어 '0.12 주문력', 곡선 점 사이를 안 이어 비전 마법사 2·4단계 '0 주문력'이던 것
    s19 = load("site/s19.json") or {}
    import re as _re
    raw_frac = []
    for t in s19.get("traits") or []:
        for st in t.get("steps") or []:
            if _re.search(r"(?<![\d.])(0\.\d+|0) (주문력|공격 속도|공격력|체력|방어력|마법 저항력)", st.get("d", "")):
                raw_frac.append(f"{t.get('n')}: {st.get('d')[:40]}")
    eng = [f"{t.get('n')}: {st.get('d')[:40]}" for t in s19.get("traits") or [] for st in t.get("steps") or []
           if _re.search(r"\b(per|and|the|with|for|stack|gain|gains)\b", st.get("d", ""))]
    if eng:
        bad.append(f"s19.json 시너지 단계 글에 영어가 남음 {len(eng)}곳 (예: {eng[0]})")
    if raw_frac:
        bad.append(f"s19.json 시너지 수치가 소수·0 그대로 {len(raw_frac)}곳 (예: {raw_frac[0]})")

    # TFT 아카데미 미번역 검사 (2026-12-03): 새 덱/팁이 영어로 올라와도 check_data.py·qa.js가 안 잡아 그대로 나가던 문제 차단
    tfa = load("site/tfa.json") or {}
    tfa_ko = load("data/tfa_ko.json") or {}
    tfa_untr = []
    tfa_api = []
    for c in tfa.get("comps") or []:
        en = (c.get("en") or "").strip()
        ti = (c.get("title") or "").strip()
        if en and ti == en and en not in tfa_ko and _re.search(r"[A-Za-z]{2,}", en):
            tfa_untr.append(f"제목:{en}")
        for lbl, txt in [("증강팁", c.get("augTip") or "")] + [(st, tx) for st, tx in (c.get("tips") or [])]:
            s = (txt or "").strip()
            if s and not _re.search(r"[가-힣]", s) and len(_re.findall(r"[A-Za-z]", s)) >= 12:
                tfa_untr.append(f"{en} {lbl}:{s[:40]}")
        for k in ("board", "early", "cap", "alt"):
            for u in c.get(k) or []:
                if _re.match(r"^(DA_|TFT\d*_)", u.get("u") or ""):
                    tfa_api.append(u["u"])
                for itm in u.get("i") or []:
                    if _re.match(r"^(DA_|TFT\d*_)", itm or ""):
                        tfa_api.append(itm)
        for a in [c.get("mainAug") or ""] + (c.get("augs") or []):
            if _re.match(r"^(DA_|TFT\d*_)", a or ""):
                tfa_api.append(a)
    if tfa_untr:
        bad.append(f"tfa.json 번역 없는 글 {len(tfa_untr)}건 (python3 scripts/build_tfa.py --missing 으로 뽑아 data/tfa_ko.json에 채울 것 · 예: {tfa_untr[0]})")
    if tfa_api:
        bad.append(f"tfa.json 영문 API 이름 노출 {len(set(tfa_api))}개 (예: {tfa_api[0]})")

    # 덱·아카데미에 나오는 소환물·유닛이 icons/index.json에 빠져 빈 회색 육각형으로 뜨는 문제 차단 (2026-12-04 록 아이돌)
    ic_idx = (load("site/icons/index.json") or {}).get("units") or {}
    miss_ic = []
    seen_ic = set()
    for u in ([c.get("main") for c in (tfa.get("comps") or [])]
              + [b.get("u") for c in (tfa.get("comps") or []) for k in ("board", "early", "cap", "alt") for b in (c.get(k) or [])]
              + [b.get("u") for d in decks for b in (d.get("board") or [])]):
        if not u or u in seen_ic:
            continue
        seen_ic.add(u)
        ent = ic_idx.get(u)
        if not ent or not (ROOT / "site" / ent.get("icon", "")).exists():
            miss_ic.append(u)
    if miss_ic:
        bad.append(f"덱·아카데미 유닛 아이콘 누락 {len(miss_ic)}개 (python3 scripts/fetch_icons.py 실행 필요 · 예: {', '.join(miss_ic[:5])})")

    for pfile, expect_pbe in (("site/power.json", False), ("site/power_s19.json", True)):
        if expect_pbe and not setinfo.PBE:
            continue
        pw = load(pfile)
        if not pw or pw.get("off"):
            continue
        lbl = Path(pfile).name
        w = pw.get("w") or {}
        if n(w) < 100:
            bad.append(f"{lbl} 가중치 {n(w)}개")
        if expect_pbe and pw.get("pbe") is not True:
            bad.append(f"{lbl} pbe 플래그가 True가 아님 ({pw.get('pbe')})")
        f5 = pw.get("f5")
        if f5 is not None and not (200 <= f5 <= 300):
            bad.append(f"{lbl} 5코 3성 경계 f5 비정상 ({f5})")
        if str(pw.get("set")) == "18":
            ch = pw.get("chroma") or {}
            ta = pw.get("ta") or {}
            if any("19" in k for k in ch) or any("19:" in k for k in ta):
                bad.append(f"{lbl} 18시즌 모델에 19시즌 사전 지식 혼입")
        if "c:5:3" in w and "c:7:3" in w and w["c:7:3"] > w["c:5:3"] + 1e-4:
            bad.append(f"{lbl} 7코 3성({w['c:7:3']})이 5코 3성({w['c:5:3']})보다 약함")
        adj = pw.get("adj") or {}
        for ak in ("a4:1", "a4:2", "ap"):
            if any(pt[1] < -1e-6 for pt in (adj.get(ak) or [])):
                bad.append(f"{lbl} 압도 보정 {ak}에 음수 페널티 존재")
    dp = load("site/deck_power.json")
    if dp and not dp.get("off"):
        if n(dp.get("meta")) < 5:
            bad.append(f"deck_power.json 메타 덱 {n(dp.get('meta'))}개")
        for kind in ("meta", "tfa"):
            for dk, dv in (dp.get(kind) or {}).items():
                sp = (dv.get("std") or {}).get("pw")
                cp = (dv.get("cap") or {}).get("pw")
                if sp is None or not (60 <= sp < 220):
                    bad.append(f"deck_power.json {kind}:{dk} 표준 덱파워 비정상 ({sp})")
                    break
                if cp is not None and (cp < sp or cp >= 220):
                    bad.append(f"deck_power.json {kind}:{dk} 고점 덱파워 비정상 (std={sp}, cap={cp})")
                    break
    return bad


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "site"
    bad = check_raw() if mode == "raw" else check_site()
    if bad:
        print("데이터 이상 (" + mode + "):\n  " + "\n  ".join(bad))
        sys.exit(1)
    print("데이터 확인 (" + mode + "): 이상 없음")


if __name__ == "__main__":
    main()
