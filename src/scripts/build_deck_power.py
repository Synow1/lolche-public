#!/usr/bin/env python3
"""추천 덱(메타 덱·TFT 아카데미)별 '일반 완성 덱파워'와 '현실 고점' 계산 -> site/deck_power.json.

4·5·7코스트 3성, 찬란한 아이템, 유물, 전략가의 왕관, 퀘스트 프리즘 같은 비현실적 극고점을 제외하고
실제 게임에서 흔히 완성하는 기준(전원 2성·리롤 핵심 3성 + 핵심 3명 3템 + 보조 2템 = 일반 조합템 11개)으로
각 덱의 표준 완성 덱파워(std), +1레벨 현실 고점(cap, 일반 12템), 실제 판 기록 교차 검증(emp)을 산출한다.

사용법:
  python3 scripts/build_deck_power.py
"""
import gzip
import json
import math
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import setinfo as _si  # noqa: E402
import build_power as bp  # noqa: E402

SITE = ROOT / "site"
OUT = SITE / "deck_power.json"

# 자동 채움에서 제외할 일반 조합템 (도적의 장갑은 실전에서 보너스 2템이 붙어 단독 가중치가 왜곡됨)
SKIP_AUTO_ITEMS = {"도적의 장갑"}
FALLBACK_NORMAL_ITEMS = ("워모그의 갑옷", "정령의 형상", "수호자의 맹세", "가고일 돌갑옷", "저녁갑주", "태양불꽃 망토")


def prob_of(sc, calw):
    """build_power.py calw -> [1등 확률, 순방 확률] (360_power.js pwProbOf와 동일)."""
    if not calw:
        return None, None
    if sc <= calw[0][0]:
        return round(float(calw[0][1]), 4), round(float(calw[0][2]), 4)
    if sc >= calw[-1][0]:
        return round(float(calw[-1][1]), 4), round(float(calw[-1][2]), 4)
    for i in range(1, len(calw)):
        if sc <= calw[i][0]:
            f = (sc - calw[i - 1][0]) / (calw[i][0] - calw[i - 1][0])
            p1 = calw[i - 1][1] + f * (calw[i][1] - calw[i - 1][1])
            p4 = calw[i - 1][2] + f * (calw[i][2] - calw[i - 1][2])
            return round(float(p1), 4), round(float(p4), 4)
    return None, None


def load_lookups(setn, cost_p):
    """유닛·시너지·일반 조합템 한국어↔API 키 사전을 구성한다."""
    tr_ko2k, tr_steps, tr_api = {}, {}, {}
    ko2id, id2tr, id2c, id2slots, ko2it = {}, {}, {}, {}, {}
    craft_normal = set()
    lk_path = ROOT / "raw" / "lookup_ko.json"
    if lk_path.exists():
        lk = json.loads(lk_path.read_text(encoding="utf-8"))
        for tr in lk.get("traits") or []:
            tk = bp.nk(tr.get("apiName", ""))
            if not tk:
                continue
            tr_ko2k[tr.get("name", "")] = tk
            tr_api[tk] = tr["apiName"]
            # 일반 완성 보드에서는 프리즘(style==5) 단계를 제외
            tr_steps[tk] = [
                int(ef["minUnits"])
                for ef in (tr.get("effects") or [])
                if ef.get("minUnits") and ef.get("style") != 5
            ]
        for u in lk.get("units") or []:
            c = u.get("cost") or 0
            if c <= 0 or c > 7:
                continue
            k = bp.nk(u.get("apiName", ""))
            nm = u.get("name", "")
            if not k or not nm:
                continue
            prev = ko2id.get(nm)
            rank = lambda x: (
                x in cost_p,
                (str(setn) in x) and ("Cougar" not in x) and ("Banjo" not in x),
                "_" not in x,
            )
            if prev is None or rank(k) > rank(prev):
                ko2id[nm] = k
                id2c[k] = int(c)
                id2tr[k] = [tr_ko2k[t] for t in (u.get("traits") or []) if t in tr_ko2k]
                id2slots[k] = 2 if ("BaronNashor" in k or (u.get("slots") or 1) >= 2) else 1
        for it in lk.get("items") or []:
            ik = bp.nk(it.get("apiName", ""))
            nm = it.get("name", "")
            if not ik or not nm:
                continue
            ko2it[nm] = ik
            comp = it.get("composition") or []
            if len(comp) == 2 and bp.item_kind(ik) == "normal":
                craft_normal.add(nm)
    else:
        # raw/ 없는 환경 폴백: site/s19.json + site/db.json
        s19_path = SITE / "s19.json"
        if s19_path.exists():
            s19 = json.loads(s19_path.read_text(encoding="utf-8"))
            for tr in s19.get("traits") or []:
                raw_api = tr.get("k") or tr.get("api") or ""
                tk = bp.nk(raw_api)
                if not tk:
                    continue
                tr_ko2k[tr.get("n", "")] = tk
                tr_api[tk] = raw_api or f"TFT{setn}_{tk}"
                tr_steps[tk] = [
                    int(st["m"]) for st in (tr.get("steps") or []) if st.get("m") and st.get("s") != 5
                ]
            for u in s19.get("units") or []:
                k = bp.nk(u.get("k") or u.get("api") or "")
                nm = u.get("n", "")
                c = int(u.get("c") or 0)
                if not k or not nm or c <= 0 or c > 7:
                    continue
                ko2id[nm] = k
                id2c[k] = c
                id2tr[k] = [tr_ko2k[t] for t in (u.get("t") or u.get("tr") or []) if t in tr_ko2k]
                id2slots[k] = 2 if "BaronNashor" in k else 1
            for it in s19.get("items") or []:
                ik = bp.nk(it.get("k") or it.get("api") or "")
                nm = it.get("n", "")
                if not ik or not nm:
                    continue
                ko2it[nm] = ik
                if len(it.get("comp") or []) == 2 and bp.item_kind(ik) == "normal":
                    craft_normal.add(nm)
    return tr_ko2k, tr_steps, tr_api, ko2id, id2tr, id2c, id2slots, ko2it, craft_normal


def main():
    is_pbe = bool(_si.PBE)
    setn = str(_si.NUM)
    p_file = SITE / (f"power_s{setn}.json" if is_pbe else "power.json")
    b_file = ROOT / "data" / "power" / (f"boards_s{setn}.jsonl.gz" if is_pbe else "boards.jsonl.gz")

    now_iso = datetime.now(timezone.utc).isoformat(timespec="minutes")
    if not p_file.exists():
        OUT.write_text(json.dumps({"off": True, "set": setn, "pbe": is_pbe, "updated": now_iso, "meta": {}, "tfa": {}}, ensure_ascii=False), encoding="utf-8")
        print(f"{p_file.name} 없음 -> deck_power.json 끔")
        return

    P = json.loads(p_file.read_text(encoding="utf-8"))
    if P.get("off") or str(P.get("set")) != setn:
        OUT.write_text(json.dumps({"off": True, "set": setn, "pbe": is_pbe, "updated": now_iso, "meta": {}, "tfa": {}}, ensure_ascii=False), encoding="utf-8")
        print(f"덱파워 모델 비활성/세트 불일치 ({P.get('set')} vs {setn}) -> deck_power.json 끔")
        return

    # build_power 모듈 전역 상태를 모델 JSON과 1:1 동기화
    bp.TA.clear(); bp.TA.update(P.get("ta") or {})
    bp.SK.clear(); bp.SK.update(P.get("sk") or {})
    bp.UP.clear(); bp.UP.update(P.get("up") or {})
    bp.IP.clear(); bp.IP.update(P.get("ip") or {})
    bp.CHROMA.clear(); bp.CHROMA.update(P.get("chroma") or {})
    bp.ADJ.clear(); bp.ADJ.update(P.get("adj") or {})
    bp.UQ.clear(); bp.UQ.update(P.get("uq") or [])
    W = P["w"]
    MU, SD, SCALE = float(P["mu"]), float(P["sd"]), float(P.get("scale") or 40)
    B0 = float(P.get("b0") or 0.0)
    F5 = P.get("f5")
    CAL, CALP, CALW = P.get("cal") or [], P.get("calp") or [], P.get("calw") or []
    BASE = P.get("base") or {}
    BASE_SYN = float(BASE.get("시너지") or 0.0)
    COST_P = P.get("cost") or {}

    tr_ko2k, tr_steps, tr_api, ko2id, id2tr, id2c, id2slots, ko2it, craft_normal = load_lookups(setn, COST_P)
    DB = json.loads((SITE / "db.json").read_text(encoding="utf-8")) if (SITE / "db.json").exists() else {}
    M = json.loads((SITE / "meta.json").read_text(encoding="utf-8")) if (SITE / "meta.json").exists() else {}
    T = json.loads((SITE / "tfa.json").read_text(encoding="utf-8")) if (SITE / "tfa.json").exists() else {}
    G = json.loads((SITE / "guides.json").read_text(encoding="utf-8")) if (SITE / "guides.json").exists() else {}

    def get_normal_bis(uname, existing, need=3):
        """찬템·유물·상징·왕관 제외 일반 조합템만으로 need개를 맞춘다 (덱 추천 템 우선 -> db.json 인기 일반템)."""
        out = [x for x in (existing or []) if x in craft_normal]
        if len(out) >= need:
            return out[:need]
        uinfo = (DB.get("units") or {}).get(uname) or {}
        cands = []
        for x in (uinfo.get("items") or []):
            nm = x[0] if isinstance(x, list) else (x.get("n") or "")
            st = x[1] if isinstance(x, list) and len(x) > 1 and isinstance(x[1], dict) else {}
            if nm in craft_normal and nm not in SKIP_AUTO_ITEMS and nm not in out:
                cands.append((-(st.get("pick") or 0), st.get("avg") or 4.5, nm))
        cands.sort()
        for _, _, nm in cands:
            out.append(nm)
            if len(out) >= need:
                break
        for fb in FALLBACK_NORMAL_ITEMS:
            if len(out) >= need:
                break
            if fb in craft_normal and fb not in out:
                out.append(fb)
        return out[:need]

    def score_canonical(board_units, level_hint, rr_set, holder_specs=(3, 3, 3, 2), main_u=None):
        """현실적 완성 보드 1개의 덱파워·예상 등수·확률·5축 항목·장착 요약을 계산한다."""
        us, seen = [], set()
        for u in board_units:
            nm = u.get("u") or ""
            uid = ko2id.get(nm)
            if not uid or uid in seen:
                continue
            seen.add(uid)
            c = id2c.get(uid, int(u.get("c") or 1))
            if c <= 0:
                continue
            # 현실적 완성 성급: 4·5·7코스트는 무조건 2성(3성 금지), 1~3코는 리롤 핵심만 3성·나머지 2성
            st = 3 if (c <= 3 and nm in rr_set) else 2
            us.append({"u": nm, "uid": uid, "c": c, "s": st, "i": list(u.get("i") or [])})
        if not us:
            return None

        # 템 보유자 선정: 덱 추천 일반템이 있는 유닛 우선 -> 메인 캐리 -> 3성 -> 높은 코스트
        order = sorted(
            range(len(us)),
            key=lambda idx: (
                -(len([x for x in us[idx]["i"] if x in craft_normal]) > 0),
                -len([x for x in us[idx]["i"] if x in craft_normal]),
                -(us[idx]["u"] == main_u),
                -(us[idx]["s"] >= 3),
                -us[idx]["c"],
            ),
        )
        hmap = {idx: holder_specs[r] for r, idx in enumerate(order[:len(holder_specs)])}
        b_units, tr_cnt, slots, holders = [], Counter(), 0, []
        prefix = f"TFT{setn}_"
        for idx, u in enumerate(us):
            its = get_normal_bis(u["u"], u["i"], hmap[idx]) if idx in hmap else []
            ik = [ko2it[x] for x in its if x in ko2it]
            if its:
                holders.append([u["u"], u["s"], its])
            b_units.append([prefix + u["uid"], u["s"], max(0, u["c"] - 1), ik])
            slots += id2slots.get(u["uid"], 1)
            for tk in id2tr.get(u["uid"], []):
                tr_cnt[tk] += u["s"] if tk == "KDA19" else 1
        # holders를 메인/템 많은 순으로 정렬
        holders.sort(key=lambda h: (-len(h[2]), -(h[0] == main_u), -h[1]))

        b_traits = []
        for tk, cnt in tr_cnt.items():
            steps = tr_steps.get(tk) or []
            tc = sum(1 for st_m in steps if cnt >= st_m)
            if tc > 0:
                b_traits.append([tr_api.get(tk, prefix + tk), tc, cnt])

        lv = min(10, max(4, max(int(level_hint or 0), slots)))
        b = [1, lv, None, b_units, b_traits]
        cost = {x[0]: COST_P.get(bp.nk(x[0]), id2c.get(bp.nk(x[0]), 1)) for x in b_units}
        f = bp.feats(b, cost)
        g = {k: 0.0 for k in ("레벨", "유닛", "템", "캐리 템", "시너지")}
        for k, v in f.items():
            if k in W:
                g[bp.group_of(k)] += W[k] * v
        if bp.no_traits(b, cost):
            g["시너지"] = BASE_SYN
        sc = B0 + sum(g.values())
        dom = bp.dominance(b, cost)
        sh = bp.adj_shift(sc, dom)
        if sh:
            # dominance shifts apply to unit/synergy, but standard boards have no 4c3*/prismatic
            sc += sh
        pw = math.floor(round(100 + SCALE * (MU - sc) / SD, 6) + 0.5)
        if F5 is not None:
            pw = bp.cap5(pw, F5)
        pw = max(0, pw)
        pred = round(float(bp.expected_place(sc, CAL, CALP, MU, SD)), 2)
        p1, p4 = prob_of(sc, CALW)
        parts = [[k, int(round(-(g[k] - float(BASE.get(k) or 0.0)) * SCALE / SD))] for k in ("레벨", "유닛", "템", "캐리 템", "시너지")]
        return {
            "pw": int(pw),
            "pred": pred,
            "p1": p1,
            "p4": p4,
            "val": int(bp.value(b_units, cost)),
            "lv": lv,
            "ni": sum(len(x[3]) for x in b_units),
            "parts": parts,
            "holders": holders,
            "stars3": [u["u"] for u in us if u["s"] >= 3],
        }

    # 1) 실제 판 기록에서 현실적 보드만 사전 점수화 (4~7코 3성 · 프리즘 · 찬템 1+ · 유물 3+ 제외)
    real_boards = []
    if b_file.exists():
        try:
            with gzip.open(b_file, "rt", encoding="utf-8") as fh:
                for line in fh:
                    try:
                        m = json.loads(line)
                    except ValueError:
                        break
                    if str(m.get("p", "")).split(".")[0] != setn:
                        continue
                    for b in m.get("b") or []:
                        units = b[3]
                        cost = {u[0]: COST_P.get(bp.nk(u[0]), bp.cost_of(u[2])) for u in units}
                        if any(cost.get(u[0], 1) >= 4 and u[1] >= 3 for u in units):
                            continue
                        rad = sum(1 for u in units for it in u[3] if "Radiant" in it)
                        art = sum(1 for u in units for it in u[3] if "Artifact" in it)
                        if rad >= 1 or art >= 3:
                            continue
                        dom = bp.dominance(b, cost)
                        if "ap" in dom:
                            continue
                        ni = sum(len(u[3]) for u in units)
                        if ni < 8:
                            continue
                        f = bp.feats(b, cost)
                        if bp.no_traits(b, cost):
                            sc = B0 + sum(W[k] * v for k, v in f.items() if k in W and bp.group_of(k) != "시너지") + BASE_SYN
                        else:
                            sc = B0 + sum(W[k] * v for k, v in f.items() if k in W)
                        sc += bp.adj_shift(sc, dom)
                        pw = math.floor(round(100 + SCALE * (MU - sc) / SD, 6) + 0.5)
                        if F5 is not None:
                            pw = bp.cap5(pw, F5)
                        ukeys = {bp.nk(u[0]): (u[1], len(u[3])) for u in units if cost.get(u[0], 1) > 0}
                        real_boards.append((b[0], b[1], ni, max(0, pw), ukeys))
        except EOFError:
            pass
    print(f"실전 현실 보드 필터링 완료: {len(real_boards)}보드 (4~7코 3성·찬템·프리즘 제외)")

    def match_empirical(board_units, lv_std, rr_set):
        """해당 덱과 일치하는 실전 완성 보드 통계(중앙값·상위 25%·판수·평균 등수)."""
        if not real_boards:
            return None
        d_set, carries = {}, []
        for u in board_units:
            uid = ko2id.get(u.get("u", ""))
            if not uid or uid in d_set:
                continue
            has_i = len(u.get("i") or []) >= 2
            d_set[uid] = id2c.get(uid, 1) * (2 if has_i else 1)
            if has_i:
                carries.append(uid)
        tot_w = sum(d_set.values()) or 1
        rr_ids = {ko2id[x] for x in rr_set if x in ko2id}
        min_lv = max(7, lv_std - 1) if rr_ids else lv_std
        hits = []
        for pl, lv, ni, pw, ukeys in real_boards:
            if lv < min_lv:
                continue
            hit = sum(wt for uid, wt in d_set.items() if uid in ukeys)
            if hit / tot_w < 0.65:
                continue
            if rr_ids and not any(ukeys.get(u, (0, 0))[0] >= 3 for u in rr_ids):
                continue
            if carries and not all(ukeys.get(u, (0, 0))[0] >= 2 for u in carries[:2]):
                continue
            hits.append((pw, pl))
        if len(hits) < 10:
            return None
        pws = sorted(x[0] for x in hits)
        out = {
            "med": int(pws[len(pws) // 2]),
            "p75": int(pws[int(len(pws) * 0.75)]),
            "n": len(hits),
            "pl": round(sum(x[1] for x in hits) / len(hits), 2),
        }
        # 순방 판 (2026-11-29 사용자: "좀 잘 풀린 판 기준으로 다시 표기". 리롤 덱이 7렙에서 끝난 판은 골드가 말라 망한 판이라
        # 표준 7렙 보드는 덱을 낮게 보여 줬다) -> 이 덱으로 4등 안에 든 실제 판 덱파워 중앙값. 목록·정렬의 대표 숫자로 쓴다
        good = sorted(x[0] for x in hits if x[1] <= 4)
        if len(good) >= 8:
            g = int(good[len(good) // 2])
            sc = MU - (g - 100) * SD / SCALE
            p1, p4 = prob_of(sc, CALW)
            out.update({"g": g, "gn": len(good), "gpred": round(float(bp.expected_place(sc, CAL, CALP, MU, SD)), 2), "gp1": p1, "gp4": p4})
        return out

    # 5코스트 범용 고밸류 후보 (추가 유닛 정보가 없는 덱의 +1렙 고점 슬롯 채움용)
    five_costs = sorted(
        [(nm, uid, id2tr.get(uid, [])) for nm, uid in ko2id.items() if id2c.get(uid) == 5],
        key=lambda x: W.get(f"u:{x[1]}:2", 0.0),
    )

    def build_cap_board(std_bu, lv_std, extra_cands, lvb_map, rr_set, bmap, main_u):
        """+1레벨 현실 고점 보드 (기존 핵심 유지 + 1명 추가, 일반 12템 = 4명 3템)."""
        cap_lv = min(10, lv_std + 1)
        std_names = {u["u"] for u in std_bu if u.get("u") in ko2id}
        added = []
        cap_bu = list(std_bu)
        # 1) lvb[cap_lv]가 기존 보드 핵심을 70%+ 유지하면 그대로, 아니면 거기서 새로 추가된 최고 코스트 유닛 1명만 편입
        lv_src = (lvb_map or {}).get(str(cap_lv))
        if lv_src:
            src_names = {u["u"] for u in lv_src if u.get("u") in ko2id}
            keep_ratio = len(std_names & src_names) / max(1, len(std_names))
            if keep_ratio >= 0.70 and len(src_names) > len(std_names):
                cap_bu = [dict(u, i=(u.get("i") or bmap.get(u["u"]) or [])) for u in lv_src]
                added = sorted(src_names - std_names, key=lambda n: -id2c.get(ko2id[n], 1))[:2]
            else:
                new_u = [u for u in lv_src if u.get("u") in ko2id and u["u"] not in std_names]
                new_u.sort(key=lambda u: -id2c.get(ko2id[u["u"]], 1))
                if new_u:
                    pick = dict(new_u[0], i=(new_u[0].get("i") or bmap.get(new_u[0]["u"]) or []))
                    cap_bu = list(std_bu) + [pick]
                    added = [pick["u"]]
        # 2) TFA cap/flex 후보가 있으면 그 중 추가 유닛 1명 편입
        if not added and extra_cands:
            cands = [u for u in extra_cands if u.get("u") in ko2id and u["u"] not in std_names]
            cands.sort(key=lambda u: (-(any("자리" in f for f in (u.get("from") or []))), -id2c.get(ko2id[u["u"]], 1)))
            if cands:
                pick = dict(cands[0], i=(cands[0].get("i") or []))
                cap_bu = list(std_bu) + [pick]
                added = [pick["u"]]
        # 3) 여전히 추가 유닛이 없고 레벨이 올라갔다면, 기존 보드 시너지와 맞물리는 5코스트 1명을 채워 빈 슬롯 방지
        if not added and cap_lv > lv_std and five_costs:
            cur_tr = Counter(tk for nm in std_names for tk in id2tr.get(ko2id[nm], []))
            best5 = None
            for nm, uid, trs in five_costs:
                if nm in std_names:
                    continue
                # 새 시너지 단계가 켜지거나 기존 시너지와 겹치는 5코스트 우선
                step_gain = sum(
                    1 for tk in trs
                    if any(cur_tr[tk] < s_m <= cur_tr[tk] + 1 for s_m in (tr_steps.get(tk) or []))
                )
                overlap = sum(1 for tk in trs if cur_tr[tk] > 0)
                score_5 = (step_gain * 3 + overlap, -W.get(f"u:{uid}:2", 0.0))
                if best5 is None or score_5 > best5[0]:
                    best5 = (score_5, nm)
            if best5:
                cap_bu = list(std_bu) + [{"u": best5[1], "c": 5, "s": 2, "i": []}]
                added = [best5[1]]
        res = score_canonical(cap_bu, cap_lv, rr_set, (3, 3, 3, 3), main_u=main_u)
        if res:
            res["add"] = added
        return res

    # 2) Meta 덱 전부 계산
    meta_out = {}
    for d in M.get("decks") or []:
        bmap = {}
        if isinstance(d.get("builds"), dict):
            for u_nm, arr in d["builds"].items():
                if arr:
                    bmap[u_nm] = arr[0][0] if isinstance(arr[0], list) else (arr[0].get("i") or [])
        bu = [dict(u, i=(u.get("i") or bmap.get(u["u"]) or [])) for u in (d.get("board") or [])]
        item_holders = {u["u"] for u in bu if len(u.get("i") or []) >= 2}
        rr_set = set()
        if d.get("stars"):
            for st_row in d["stars"]:
                # 일반 리롤 완성: 달성률 35%+ 또는 템 보유 캐리 달성률 25%+ (4~7코는 score_canonical에서 2성 고정)
                if st_row[1] >= 3 and (st_row[2] >= 35 or (st_row[0] in item_holders and st_row[2] >= 25)):
                    rr_set.add(st_row[0])
            if not rr_set:
                rr_set.add(d["stars"][0][0])
        else:
            for u in bu:
                if (u.get("s") or 0) >= 3 and id2c.get(ko2id.get(u["u"], ""), 1) <= 3:
                    rr_set.add(u["u"])
        lv0 = d.get("level") or len(bu)
        main_u = next((u["u"] for u in bu if len(u.get("i") or []) >= 2), None)
        std = score_canonical(bu, lv0, rr_set, (3, 3, 3, 2), main_u=main_u)
        if not std:
            continue
        cap = build_cap_board(bu, std["lv"], [], d.get("lvb"), rr_set, bmap, main_u)
        if cap and cap["pw"] < std["pw"]:
            cap = score_canonical(bu, min(10, std["lv"] + 1), rr_set, (3, 3, 3, 3), main_u=main_u)
            if cap:
                cap["add"] = []
        emp = match_empirical(bu, std["lv"], rr_set)
        entry = {"std": std}
        if cap:
            entry["cap"] = {k: cap[k] for k in ("pw", "pred", "p1", "p4", "val", "lv", "ni", "add")}
        if emp:
            entry["emp"] = emp
        meta_out[str(d["id"])] = entry

    # 가이드 전용(메타 통계 없는) 덱도 계산
    for g in G.get("decks") or []:
        gid = str(g.get("id") or "")
        if not gid or gid in meta_out:
            continue
        bu = [dict(u, i=list(u.get("i") or [])) for u in (g.get("board") or []) if not u.get("plant")]
        rr_set = {u["u"] for u in bu if (u.get("s") or u.get("star") or 0) >= 3 and id2c.get(ko2id.get(u["u"], ""), 1) <= 3}
        std = score_canonical(bu, len(bu), rr_set, (3, 3, 3, 2))
        if not std:
            continue
        cap = build_cap_board(bu, std["lv"], [], g.get("levels"), rr_set, {}, None)
        emp = match_empirical(bu, std["lv"], rr_set)
        entry = {"std": std}
        if cap and cap["pw"] >= std["pw"]:
            entry["cap"] = {k: cap[k] for k in ("pw", "pred", "p1", "p4", "val", "lv", "ni", "add")}
        if emp:
            entry["emp"] = emp
        meta_out[gid] = entry

    # 3) TFT 아카데미 덱 전부 계산 (아이템 모음 참고 카드 제외)
    tfa_out = {}
    for c in T.get("comps") or []:
        slug = c.get("slug") or ""
        if not slug or "추천 3템 모음" in (c.get("title") or ""):
            continue
        _raw = [dict(u, i=list(u.get("i") or [])) for u in (c.get("board") or []) if u.get("u") in ko2id]
        # 라칸 '보이 밴드' 분신처럼 한 보드에 같은 유닛이 여러 칸 배치된 경우 덱파워·슬롯 계산에서는 본체 1명만 반영
        _byu = {}
        for u in _raw:
            if u["u"] not in _byu or len(u["i"]) > len(_byu[u["u"]]["i"]):
                _byu[u["u"]] = u
        bu = list(_byu.values())
        if not bu or len(bu) > 11:
            continue
        rr_set = {u["u"] for u in bu if (u.get("s") or 0) >= 3 and id2c.get(ko2id.get(u["u"], ""), 1) <= 3}
        lv0 = sum(id2slots.get(ko2id[u["u"]], 1) for u in bu)
        std = score_canonical(bu, lv0, rr_set, (3, 3, 3, 2), main_u=c.get("main"))
        if not std:
            continue
        cap = build_cap_board(bu, std["lv"], c.get("cap") or [], None, rr_set, {}, c.get("main"))
        if cap and cap["pw"] < std["pw"]:
            cap = score_canonical(bu, min(10, std["lv"] + 1), rr_set, (3, 3, 3, 3), main_u=c.get("main"))
            if cap:
                cap["add"] = []
        emp = match_empirical(bu, std["lv"], rr_set)
        entry = {"std": std}
        if cap:
            entry["cap"] = {k: cap[k] for k in ("pw", "pred", "p1", "p4", "val", "lv", "ni", "add")}
        if emp:
            entry["emp"] = emp
        tfa_out[slug] = entry

    out = {
        "updated": now_iso,
        "set": setn,
        "pbe": is_pbe,
        "patch": (P.get("patch") or [""])[0],
        "rule": "전원 2성·리롤 핵심 3성 · 일반 조합템 11개(3·3·3·2) · 4~7코 3성·찬템·프리즘 제외",
        "meta": meta_out,
        "tfa": tfa_out,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    m_pws = sorted(v["std"]["pw"] for v in meta_out.values())
    t_pws = sorted(v["std"]["pw"] for v in tfa_out.values())
    print(f"{OUT.relative_to(ROOT)}: 메타 {len(meta_out)}덱 (표준 {m_pws[0]}~{m_pws[-1]}), 아카데미 {len(tfa_out)}덱 (표준 {t_pws[0]}~{t_pws[-1]}), {OUT.stat().st_size // 1024}KB")


if __name__ == "__main__":
    main()
