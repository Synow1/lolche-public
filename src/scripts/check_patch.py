#!/usr/bin/env python3
"""새 패치 감지와 '오늘 할 갱신' 결정. 자동 갱신 루틴(CLAUDE.md)이 매일 처음에 돌린다.

    python3 scripts/check_patch.py          # 결정을 JSON으로 출력하고 data/patch_state.json 갱신
    python3 scripts/check_patch.py --done quick   # 그 갱신을 끝냈다고 기록 (quick / full / esports)

판단:
- 라이브 패치(MetaTFT 통계 패치, 롤체지지 가이드 버전) 중 하나라도 바뀌면 새 패치 → notify
- 감지한 날: quick (유닛·템·증강 원문, 검색 DB, 추천 덱, 아이콘)
- 감지 1일 뒤: full (덱 통계·티어 비교·가이드 문서까지 전부, 페이지의 덱 노트·패치 노트 손보기)
- 대회가 진행 중이거나 3일 안에 열리거나 끝난 지 4일 안이면 매일 esports (우승자가 비어 있으면 2주까지)
- PBE 기간(setinfo.PBE): MetaTFT PBE 원문의 빌드 번호(_metadata.release, 예: rls-19.1.0.6014015)가 바뀌면 pbe -> 사용자에게 한 줄 알림.
  덱·템 통계는 '최신 PBE 빌드 + 최근 3일'(MetaTFT 화면 기본값)이라 매일 점검(friends)이 다시 받으면 새 빌드 기준이 된다 (2026-11-22 사용자: "PBE도 버전 바뀌는 거 매일 추적")
"""
import json
import re
import sys
import urllib.request
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tft_data as T  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
STATE = ROOT / "data" / "patch_state.json"


def live_set_ready(n):
    """MetaTFT 본섭 덱 통계(comps_stats)의 tft_set이 TFTSet<n>인지. 못 받으면 False (보류)."""
    try:
        q = "queue=1100&patch=current&days=3&rank=CHALLENGER,DIAMOND,EMERALD,GRANDMASTER,MASTER&permit_filter_adjustment=true"
        d = json.loads(urllib.request.urlopen(urllib.request.Request(T.API + "/tft-comps-api/comps_stats?" + q, headers=T.HEADERS), timeout=60).read())
        return str(d.get("tft_set") or "") == f"TFTSet{n}"
    except Exception:
        return False


def live_patch():
    p = json.loads(urllib.request.urlopen(urllib.request.Request(T.API + "/tft-stat-api/patch", headers=T.HEADERS), timeout=30).read())
    metatft = f"{p['patch']}{p.get('b_patch_version') or ''}"
    try:
        req = urllib.request.Request("https://lolchess.gg/meta", headers={"User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36", "Accept-Language": "ko"})
        h = urllib.request.urlopen(req, timeout=30).read().decode("utf-8")
        m = re.search(r'"key":"live","name":"v([0-9.]+[a-z]?)', h)
        lolchess = m.group(1) if m else ""
    except Exception:
        lolchess = ""
    return metatft, lolchess


def _all_events():
    evs = []
    seen = set()
    for p in (ROOT / "site" / "esports.json", ROOT / "data" / "esports" / "events_catalog.json"):
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        arr = raw.get("events_all", []) if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
        for x in arr:
            if x.get("tier") != "S":
                continue
            k = x.get("id") or x.get("name")
            if k and k not in seen:
                seen.add(k)
                evs.append(x)
    return evs


def esports_window(today, last_done=""):
    # 최소 2일마다 Liquipedia S급 대회·라이엇 공식 소식 자동 탐색
    if not last_done:
        return True
    try:
        if (today - date.fromisoformat(last_done[:10])).days >= 2:
            return True
    except Exception:
        return True
    try:
        d = json.loads((ROOT / "site" / "esports.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return True
    spans = [(e["start"], e["end"]) for t in d.get("tournaments", []) for e in t.get("events", []) if e.get("start") and e.get("end")]
    spans += [(x["start"], x["end"]) for x in d.get("schedule", []) if x.get("start") and x.get("end")]
    evs = _all_events()
    spans += [(x["start"], x.get("end") or x["start"]) for x in evs if x.get("start")]
    for s, e in spans:  # 끝나고 4일까지는 매일 (미주·유럽 결승은 한국 시각으로 하루 늦고, 결과 반영이 늦을 수 있다)
        try:
            if (date.fromisoformat(s[:10]) - today).days <= 3 and (today - date.fromisoformat(e[:10])).days <= 4:
                return True
        except Exception:
            continue
    cr = d.get("crown") or {}  # 월즈 진출자 명단: 대회 3주 전부터 다 채워질 때까지 매일 (2026-11-08: 11/6 명단에서 멈춰 36명 확정을 놓침)
    if cr.get("start") and 0 <= (date.fromisoformat(cr["start"][:10]) - today).days <= 21:
        return True
    for t in d.get("tournaments", []):  # 끝났는데 우승자가 아직 없는 결승·TPC는 2주까지 계속 확인
        last = t["events"][-1] if t.get("events") else None
        if last and t.get("kind") in ("finals", "tpc", "crown") and not last.get("champion") and last.get("end") \
                and 0 <= (today - date.fromisoformat(last["end"][:10])).days <= 14:
            return True
    for x in evs:  # 이벤트·오픈·쇼매치도 끝난 뒤 우승자 미확정이면 2주까지 확인
        ed = (x.get("end") or x.get("start") or "")[:10]
        if ed and not x.get("winner"):
            try:
                if 0 <= (today - date.fromisoformat(ed)).days <= 14:
                    return True
            except Exception:
                pass
    return False


def esports_soon(today):
    """오늘 진행 중이거나 3일 안에 시작하는 대회 요약 (클로드 매일 점검 알림용)."""
    out = []
    for x in _all_events():
        s, e = (x.get("start") or "")[:10], (x.get("end") or x.get("start") or "")[:10]
        if not s:
            continue
        try:
            ds, de = (date.fromisoformat(s) - today).days, (date.fromisoformat(e) - today).days
        except Exception:
            continue
        if ds <= 0 <= de:
            out.append({"name": x["name"], "status": "live", "start": s, "end": e, "tier": x.get("tier", "")})
        elif 1 <= ds <= 3:
            out.append({"name": x["name"], "status": f"D-{ds}", "start": s, "end": e, "tier": x.get("tier", "")})
    return out


def riot_esports_news_latest():
    """라이엇 한국 공식 TFT 이스포츠 최신 공지 8건 (네트워크 실패 시 None)."""
    try:
        req = urllib.request.Request(
            "https://teamfighttactics.leagueoflegends.com/ko-kr/news/esports/",
            headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130 Safari/537.36", "Accept-Language": "ko-KR,ko;q=0.9"},
        )
        h = urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "replace")
        m = re.search(r'id="__NEXT_DATA__"[^>]*>(.*?)</script>', h, re.S)
        if not m:
            return None
        nd = json.loads(m.group(1))
        blades = (((nd.get("props") or {}).get("pageProps") or {}).get("page") or {}).get("blades") or []
        out = []
        for bl in blades:
            for it in bl.get("items") or []:
                title = (it.get("title") or "").strip()
                url = (((it.get("action") or {}).get("payload") or {}).get("url") or "").strip()
                if not title or not url:
                    continue
                if url.startswith("/"):
                    url = "https://teamfighttactics.leagueoflegends.com" + url
                out.append({"date": (it.get("publishedAt") or "")[:10], "title": title, "url": url})
        out.sort(key=lambda x: x["date"], reverse=True)
        return out[:8] if out else None
    except Exception:
        return None


def pbe_release():
    """MetaTFT PBE 원문의 빌드 번호 (못 받으면 빈 값)"""
    import setinfo
    # 본섭 기간에도 다음 패치(19.2 등) PBE 빌드를 따라간다 (2026-12-05: 본섭 전환 뒤 PBE 확인이 꺼져 19.2 새 빌드를 놓침).
    # 다음 세트 PBE가 열리면 그걸 먼저 본다
    for n in (setinfo.NUM + 1, setinfo.NUM):
        try:
            req = urllib.request.Request(f"https://data.metatft.com/lookups/TFTSet{n}_pbe_ko_kr.json", headers=T.HEADERS)
            with urllib.request.urlopen(req, timeout=90) as r:
                rel = (json.loads(r.read()).get("_metadata") or {}).get("release", "")
            if rel:
                return rel
        except Exception:
            continue
    return ""


def tftflow_labels():
    """tftflow 패치 변경 페이지에 있는 빌드 쌍 ('PBE 19.1b->PBE 19.1c'). tftflow는 diff를 며칠 늦게 올려서
    MetaTFT 빌드 번호(pbe)가 그대로인 날에도 새 쌍이 생긴다 (2026-11-23: 11/20 빌드의 19.1c diff가 이날 올라옴)"""
    try:
        import tftflow_diff as F, setinfo
        out = set()
        for _, _, _, body in F.entities(F.tokens(F.fetch(setinfo.NUM))):
            ab = F.split_ab(body)
            if ab: out.add(f"{ab[0]}->{ab[1]}")
        return sorted(out)
    except Exception:
        return None


def main():
    st = json.loads(STATE.read_text()) if STATE.exists() else {}
    today = date.today()
    if len(sys.argv) > 2 and sys.argv[1] == "--done":
        st[f"{sys.argv[2]}_done"] = today.isoformat()
        STATE.write_text(json.dumps(st, ensure_ascii=False, indent=1))
        return
    metatft, lolchess = live_patch()
    # 새 세트 패치 번호가 먼저 떠도 MetaTFT 본섭 덱 통계가 아직 지난 세트(tft_set)면 넘어가지 않는다.
    # 2026-12-02: 패치 목록은 19.1인데 본섭 comps_stats가 TFTSet18 -> 덱 32개 전부 18시즌 덱(DA_18_ 이름)으로 바뀔 뻔했다.
    old_major = str(st.get("metatft") or "").split(".")[0]
    new_major = metatft.split(".")[0]
    if old_major.isdigit() and new_major.isdigit() and int(new_major) > int(old_major):
        ready = live_set_ready(int(new_major))
        if not ready:
            print(f"참고: MetaTFT 패치 {metatft}이지만 본섭 덱 통계가 아직 세트 {old_major} -> 세트 전환 보류", file=sys.stderr)
            metatft = st.get("metatft") or metatft
    live = max([metatft, lolchess], key=lambda v: (v.rstrip("abcdefgh"), v)) if lolchess else metatft
    actions = []
    old_set = str(st.get("metatft") or st.get("patch") or "").split(".")[0]
    if live != st.get("patch"):
        keep = {k: st[k] for k in ("set_started", "newset_done", "esports_done", "esports_news_urls", "friends_done", "pbe_release", "pbe_since", "pbe_builds", "tftflow_labels") if k in st}
        st = {"patch": live, "detected": today.isoformat(), "metatft": metatft, "lolchess": lolchess, **keep}
        actions.append("notify")
    # 새 세트: MetaTFT 통계 패치 앞자리가 바뀐 날 (setinfo.py가 이 값으로 세트를 정한다). 지난 세트 이름·아이콘(oldsets)을 다시 만들고,
    # 초기 2주는 qa.js가 판·랭킹이 아직 없는 검사를 '참고'로 돌린다 (세트 19 대비, 2026-11-16)
    if old_set.isdigit() and metatft.split(".")[0].isdigit() and int(metatft.split(".")[0]) > int(old_set):
        st["set_started"] = today.isoformat()
        st.pop("newset_done", None)
        actions.insert(0, "newset")
    elif st.get("set_started") and not st.get("newset_done"):
        actions.insert(0, "newset")
    st["metatft"], st["lolchess"] = metatft, lolchess
    days = (today - date.fromisoformat(st["detected"])).days
    if days >= 0 and not st.get("quick_done"):  # 2026-11-06: 사용자 요청으로 바로 (MetaTFT는 해외 출시일부터 판이 쌓여 있음)
        actions.append("quick")
    if days >= 1 and not st.get("full_done"):
        actions.append("full")
    rn = riot_esports_news_latest()
    esports_news_new = []
    if rn:
        prev_urls = st.get("esports_news_urls")
        if prev_urls is not None:
            esports_news_new = [x for x in rn if x["url"] not in prev_urls]
        st["esports_news_urls"] = [x["url"] for x in rn]
    if esports_news_new or (esports_window(today, st.get("esports_done", "")) and st.get("esports_done") != today.isoformat()):
        actions.append("esports")
    if st.get("friends_done") != today.isoformat():
        actions.append("friends")
    rel = pbe_release()
    if rel and rel != st.get("pbe_release"):
        if st.get("pbe_release"):
            actions.insert(0, "pbe")  # 첫 기록이 아니면 새 빌드 알림
        hist = st.get("pbe_builds") or []
        hist.insert(0, {"release": rel, "since": today.isoformat()})
        st["pbe_release"], st["pbe_since"], st["pbe_builds"] = rel, today.isoformat(), hist[:20]
    tf = tftflow_labels()
    tf_new = []
    if tf:
        tf_new = [x for x in tf if x not in (st.get("tftflow_labels") or [])]
        if tf_new and st.get("tftflow_labels") is not None:
            actions.append("kbdiff")  # 지식 노트: tftflow_diff.py --to "<새 빌드>"로 set19.md 갱신 (CLAUDE.md 7번)
        else:
            tf_new = []
        st["tftflow_labels"] = tf
    STATE.write_text(json.dumps(st, ensure_ascii=False, indent=1))
    print(json.dumps({"patch": live, "tftflow_new": tf_new, "metatft": metatft, "lolchess": lolchess, "detected": st["detected"], "pbe": st.get("pbe_release", ""), "pbe_since": st.get("pbe_since", ""),
                      "esports_soon": esports_soon(today), "esports_news_new": esports_news_new,
                      "days": days, "actions": actions, "checked": datetime.now().isoformat(timespec="minutes")}, ensure_ascii=False))


if __name__ == "__main__":
    main()

