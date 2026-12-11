#!/usr/bin/env python3
"""롤체(TFT) 한국 서버 세부 티어 커트라인 표 (직전 시즌 마감 동급 환산) 2x PNG 생성기.

사용법:
    python3 scripts/build_tier_cutoffs_card.py
    python3 scripts/build_tier_cutoffs_card.py --out build/dist/tft_tier_cutoffs.png
    python3 scripts/build_tier_cutoffs_card.py --prev-date 2026-12-06 --prev-pop 370000

특징:
  - 롤체지지(dak.gg) 실시간 KR 분포 + 챌린저~에메랄드2 실측 인원 + 실시간 배치 총원 조회
  - 직전 시즌(18시즌) 마감 KR 순위표(1~1,000위 LP) 및 분포와 매칭해 31개 전 구간 동급 환산 산출
  - 좌(상위권: 챌린저~플래 4) / 우(중·하위권: 골드 1~아이언 4) 2단 에디토리얼 카드 출력
"""
import argparse
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import subprocess
import sys
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
import setinfo  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RENDERER = ROOT / "scripts" / "render_tier_cutoffs_card.js"
KST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

TIER_SHORT_KO = {
    "CHALLENGER": "챌린저",
    "GRANDMASTER": "그마",
    "MASTER": "마스터",
    "DIAMOND": "다이아",
    "EMERALD": "에메",
    "PLATINUM": "플래",
    "GOLD": "골드",
    "SILVER": "실버",
    "BRONZE": "브론즈",
    "IRON": "아이언",
}
DIV_NUM = {"I": "1", "II": "2", "III": "3", "IV": "4"}
LEFT_TIERS = {"CHALLENGER", "GRANDMASTER", "MASTER", "DIAMOND", "EMERALD", "PLATINUM"}


def get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def fmt_div_ko(raw_key):
    parts = raw_key.split()
    t = parts[0]
    ko = TIER_SHORT_KO.get(t, t)
    if len(parts) > 1 and parts[1] in DIV_NUM:
        return f"{ko} {DIV_NUM[parts[1]]}"
    return ko


def fetch_exact_top_counts():
    """챌린저·그마·마스터·다이아(1~4)·에메랄드(1~2) 실측 인원 및 KR 1위/컷 정보 수집."""
    counts = {}
    top_info = {"top1_tier": None, "top1_lp": None, "chal_cut_lp": None, "gm_cut_lp": None}

    for tier in ("CHALLENGER", "GRANDMASTER", "MASTER"):
        res = get_json(
            f"https://tft.dakgg.io/api/v1/leaderboards/summoners/kr?page=1&queueId=1100&hl=ko&tier={tier}"
        )
        total = int((res.get("meta") or {}).get("totalCount") or 0)
        sr = res.get("summonerRankings") or []
        counts[tier] = total
        if sr and top_info["top1_tier"] is None:
            top_info["top1_tier"] = sr[0].get("tier")
            top_info["top1_lp"] = int(sr[0].get("leaguePoints") or 0)
        if tier == "CHALLENGER" and sr:
            top_info["chal_cut_lp"] = int(sr[-1].get("leaguePoints") or 0)
        if tier == "GRANDMASTER" and sr:
            top_info["gm_cut_lp"] = int(sr[-1].get("leaguePoints") or 0)

    # 다이아 1~4 전체 페이지 집계 (2,000명 이하일 때 전수 집계)
    res_d1 = get_json(
        "https://tft.dakgg.io/api/v1/leaderboards/summoners/kr?page=1&queueId=1100&hl=ko&tier=DIAMOND"
    )
    dia_total = int((res_d1.get("meta") or {}).get("totalCount") or 0)
    top_info["diamond_total"] = dia_total
    if 0 < dia_total < 2000:
        dia_divs = {"I": 0, "II": 0, "III": 0, "IV": 0}
        pages = (dia_total + 99) // 100
        for pg in range(1, pages + 1):
            r = res_d1 if pg == 1 else get_json(
                f"https://tft.dakgg.io/api/v1/leaderboards/summoners/kr?page={pg}&queueId=1100&hl=ko&tier=DIAMOND"
            )
            sr = r.get("summonerRankings") or []
            for x in sr:
                rk = x.get("rank")
                if rk in dia_divs:
                    dia_divs[rk] += 1
            if len(sr) < 100:
                break
        for rk, n in dia_divs.items():
            counts[f"DIAMOND {rk}"] = n

    # 에메랄드 1~2 (2,000명 한도 내에 완전히 끝나는 세부 단계만 채택)
    em_divs = {"I": 0, "II": 0, "III": 0, "IV": 0}
    last_rank_seen = None
    for pg in range(1, 21):
        r = get_json(
            f"https://tft.dakgg.io/api/v1/leaderboards/summoners/kr?page={pg}&queueId=1100&hl=ko&tier=EMERALD"
        )
        sr = r.get("summonerRankings") or []
        if not sr:
            break
        for x in sr:
            rk = x.get("rank")
            if rk in em_divs:
                em_divs[rk] += 1
        last_rank_seen = sr[-1].get("rank")
        if last_rank_seen in ("III", "IV"):
            break
    if last_rank_seen in ("II", "III", "IV") and em_divs["I"] > 0:
        counts["EMERALD I"] = em_divs["I"]
    if last_rank_seen in ("III", "IV") and em_divs["II"] > 0:
        counts["EMERALD II"] = em_divs["II"]

    return counts, top_info


def fetch_kr_totals(cur_season, ref_season):
    """롤체지지 프로필 rating.tier.total에서 현재·직전 시즌 KR 배치 총 인원 조회."""
    puuid = None
    fr_path = ROOT / "data" / "discord" / "friends.json"
    if fr_path.exists():
        fr = json.loads(fr_path.read_text("utf-8"))
        if fr and fr[0].get("puuid"):
            puuid = fr[0]["puuid"]
    if not puuid:
        return None, None

    out = {}
    for s in (cur_season, ref_season):
        try:
            pr = get_json(f"https://tft.dakgg.io/api/v1/summoners/kr/{puuid}/profile?season={s}")
            lgs = [x for x in (pr.get("summonerLeagues") or []) if x.get("queue") == "RANKED_TFT"]
            tot = (lgs[0].get("rating") or {}).get("tier", {}).get("total") if lgs else None
            out[s] = int(tot) if tot else None
        except Exception:
            out[s] = None
    return out.get(cur_season), out.get(ref_season)


def load_ref_season(ref_num):
    """직전 시즌(예: 18시즌) 마감 분포, 1~1000위 순위표, 챌/그마 컷 로드."""
    ref_season = f"set{ref_num}"
    dist_files = sorted((ROOT / "data" / "dist" / ref_season).glob("*.json"))
    dist_file = dist_files[-1]
    dist_raw = json.loads(dist_file.read_text("utf-8"))
    ref_mm, ref_dd = dist_file.stem.split("-")[1:3]
    ref_date = f"{int(ref_mm)}/{int(ref_dd)}"

    s_sum = sum(float(v or 0) for _, v in dist_raw)
    cum = []
    acc = 0.0
    for k, v in dist_raw:
        p = float(v or 0) / s_sum
        cum.append((k, acc, acc + p))
        acc += p

    rank_files = sorted((ROOT / "data" / "rank" / ref_season).glob("*.json"))
    rank_lps = {}
    if rank_files:
        raw_rk = json.loads(rank_files[-1].read_text("utf-8"))
        for v in raw_rk.values():
            rank_lps[int(v[0])] = int(v[1])

    # 챌린저/그마 마감 컷 (마지막 날 500/200 초기화 전날 실측값)
    chal_cut = rank_lps.get(400, 916)
    gm_cut = 462
    cut_path = ROOT / "data" / "dist" / "cutoffs" / f"{ref_season}.json"
    if cut_path.exists():
        cuts = json.loads(cut_path.read_text("utf-8"))
        for dk in reversed(sorted(cuts.keys())):
            c_lp, g_lp = cuts[dk]
            if c_lp and g_lp and (c_lp > 500 or g_lp > 200):
                gm_cut = int(g_lp)
                break

    return {
        "ref_num": ref_num,
        "ref_date": ref_date,
        "cum": cum,
        "rank_lps": rank_lps,
        "chal_cut": chal_cut,
        "gm_cut": gm_cut,
    }


def compute_ref_equiv(p_start, p_end, ref, ref_total):
    """현재 구간 [p_start..p_end]에 대응하는 직전 시즌 마감 동급 라벨·티어색 산출."""
    rk_lo = max(1, round(p_start * ref_total) + 1)
    rk_hi = max(rk_lo, round(p_end * ref_total))
    rank_lps = ref["rank_lps"]
    cum = ref["cum"]

    chal_end = next((b for k, a, b in cum if k == "CHALLENGER"), 0.0004)
    gm_end = next((b for k, a, b in cum if k == "GRANDMASTER"), 0.0012)
    master_end = next((b for k, a, b in cum if k == "MASTER"), 0.0204)

    chal_n = max(1, round(chal_end * ref_total))  # ~384~400
    gm_n = max(chal_n + 1, round(gm_end * ref_total))  # ~1,151

    # 1) 챌린저~그마~마스터 최상위 정밀 LP·순위 환산
    if rk_hi <= 400:
        lp = rank_lps.get(rk_hi, ref["chal_cut"])
        return "CHALLENGER", f"챌 {rk_lo}~{rk_hi}위 ({lp:,}LP+)"
    if rk_lo <= 400 < rk_hi <= gm_n:
        lp = rank_lps.get(rk_hi)
        if lp is None:
            # 1000위 이후 그마 컷까지 선형 보간
            lp1000 = rank_lps.get(1000, 501)
            frac = min(1.0, (rk_hi - 1000) / max(1, gm_n - 1000))
            lp = int((lp1000 - frac * (lp1000 - ref["gm_cut"])) // 10 * 10)
        return "GRANDMASTER", f"챌 컷 ~ 그마 ({lp:,}LP+)"
    if rk_hi <= gm_n:
        lp = rank_lps.get(rk_hi)
        if lp is None:
            lp1000 = rank_lps.get(1000, 501)
            frac = min(1.0, (rk_hi - 1000) / max(1, gm_n - 1000))
            lp = int((lp1000 - frac * (lp1000 - ref["gm_cut"])) // 10 * 10)
        else:
            lp = int(lp // 10 * 10)
        pos = (rk_hi - 400) / max(1, gm_n - 400)
        band = "그마 상위" if pos < 0.45 else "그마 중위" if pos < 0.8 else "그마 하단"
        return "GRANDMASTER", f"{band} ({lp:,}LP+)"
    if rk_lo <= gm_n < rk_hi and p_end <= master_end:
        return "GRANDMASTER", "그마 컷 ~ 마스터 최상위"

    # 2) 마스터 구간 (0.12% ~ 2.04%)
    if p_end <= master_end + 0.0005:
        pos = (p_end - gm_end) / max(1e-6, master_end - gm_end)
        if pos >= 0.88:
            return "MASTER", f"마스터 컷 (~{master_end * 100:.1f}%)"
        if pos < 0.18:
            return "MASTER", "마스터 최상위"
        if pos < 0.32:
            return "MASTER", "마스터 상위"
        if pos < 0.62:
            return "MASTER", "마스터 중상위"
        return "MASTER", "마스터 중하위"

    # 3) 다이아 1 ~ 아이언 4 (p_end 기준 동급 단계 + 컷라인 근접 표기)
    for idx, (k, lo, hi) in enumerate(cum):
        if p_end <= hi + 1e-9:
            tier = k.split()[0]
            ko = fmt_div_ko(k)
            pos = (p_end - lo) / max(1e-9, hi - lo)
            # 단계 최하단(90%+)이면 '~ 컷', 최상단(12% 이하)이면 직전 상위 티어 컷 힌트
            if tier == "IRON":
                return tier, ko
            if k == "DIAMOND IV" and pos >= 0.90:
                return tier, f"{ko} 컷 (~{hi * 100:.1f}%)"
            if k in ("PLATINUM IV", "GOLD IV", "EMERALD IV") and pos >= 0.90:
                return tier, f"{ko} 컷"
            if pos <= 0.14 and idx > 0:
                prev_k = cum[idx - 1][0]
                prev_t = prev_k.split()[0]
                if prev_t != tier and tier != "BRONZE":
                    return tier, f"{ko} ({TIER_SHORT_KO[prev_t]} 컷)"
            return tier, ko
    return "IRON", "아이언 4"


def main():
    ap = argparse.ArgumentParser(description="롤체 KR 세부 티어 커트라인 표 (직전 시즌 환산) 생성")
    ap.add_argument("--out", default="build/dist/tft_tier_cutoffs.png", help="출력 PNG 경로")
    ap.add_argument("--prev-date", default="2026-12-06", help="비교 기준 이전 날짜 (최다 밀집 이동 참고용)")
    ap.add_argument("--prev-pop", type=int, default=370000, help="비교 기준 이전 배치 인원 (예: 370000)")
    args = ap.parse_args()

    cur_num = setinfo.LIVE_NUM
    ref_num = cur_num - 1
    cur_season = f"set{cur_num}"
    ref_season = f"set{ref_num}"
    now_kst = datetime.now(KST)

    dist_res = get_json(
        f"https://tft.dakgg.io/api/v1/leaderboards/tier-distributions/kr?season={cur_season}&queueId=1100"
    )
    dist_raw = dist_res.get("tierDistributions") or []
    exact_counts, top_info = fetch_exact_top_counts()
    cur_total, ref_total = fetch_kr_totals(cur_season, ref_season)
    cur_total = cur_total or 610000
    ref_total = ref_total or 960000
    ref = load_ref_season(ref_num)

    # 이전 스냅샷 최다 밀집 구간 확인 (예: 12/06 실버 4)
    prev_peak_lbl = None
    prev_date_short = None
    prev_path = ROOT / "data" / "dist" / cur_season / f"{args.prev_date}.json"
    if prev_path.exists():
        prev_raw = json.loads(prev_path.read_text("utf-8"))
        pk_k, pk_v = max(prev_raw, key=lambda x: float(x[1] or 0))
        prev_peak_lbl = fmt_div_ko(pk_k)
        mm, dd = args.prev_date.split("-")[1:3]
        prev_date_short = f"{int(mm)}/{int(dd)}"

    # 분포 정규화 + 상위권 실측 인원 결합
    raw_sum = sum(float(v or 0) for _, v in dist_raw)
    rows = []
    acc = 0.0
    for k, v in dist_raw:
        tier = k.split()[0]
        if k in exact_counts:
            cnt = exact_counts[k]
            p = cnt / cur_total
            # 챌·그마가 0명이면(미개방 시) 행 생략
            if tier in ("CHALLENGER", "GRANDMASTER") and cnt == 0:
                continue
        else:
            cnt = None
            p = float(v or 0) / raw_sum

        p_start = acc
        acc += p
        eq_tier, eq_lbl = compute_ref_equiv(p_start, acc, ref, ref_total)
        rows.append({
            "key": k,
            "tier": tier,
            "label": fmt_div_ko(k),
            "side": "left" if tier in LEFT_TIERS else "right",
            "count": cnt,
            "pct": round(p * 100, 4),
            "cum_pct": round(min(100.0, acc * 100), 4),
            "eq_tier": eq_tier,
            "eq_label": eq_lbl,
        })

    left_rows = [r for r in rows if r["side"] == "left"]
    right_rows = [r for r in rows if r["side"] == "right"]
    peak_row = max(right_rows, key=lambda r: r["pct"])
    left_end_pct = left_rows[-1]["cum_pct"] if left_rows else 0.0

    payload = {
        "cur_num": cur_num,
        "ref_num": ref_num,
        "ref_date": ref["ref_date"],
        "timestamp": now_kst.strftime("%Y.%m.%d %H:%M KST"),
        "total_divisions": len(rows),
        "has_chal_gm": (exact_counts.get("CHALLENGER", 0) > 0 or exact_counts.get("GRANDMASTER", 0) > 0),
        "top_info": {
            "top1_tier_ko": TIER_SHORT_KO.get(top_info.get("top1_tier") or "MASTER", "마스터"),
            "top1_lp": top_info.get("top1_lp") or 0,
            "chal": exact_counts.get("CHALLENGER", 0),
            "chal_cut_lp": top_info.get("chal_cut_lp"),
            "gm": exact_counts.get("GRANDMASTER", 0),
            "gm_cut_lp": top_info.get("gm_cut_lp"),
            "master": exact_counts.get("MASTER", 0),
            "diamond": top_info.get("diamond_total", 0),
        },
        "cur_total": cur_total,
        "cur_total_man": round(cur_total / 10000),
        "prev_date_short": prev_date_short,
        "prev_pop_man": round(args.prev_pop / 10000) if args.prev_pop else None,
        "prev_peak_lbl": prev_peak_lbl,
        "ref_total_man": round(ref_total / 10000),
        "ref_chal_cut": ref["chal_cut"],
        "ref_gm_cut": ref["gm_cut"],
        "left_end_pct": left_end_pct,
        "peak_label": peak_row["label"],
        "peak_pct": peak_row["pct"],
        "left_rows": left_rows,
        "right_rows": right_rows,
    }

    out_path = Path(args.out)
    if not out_path.is_absolute():
        out_path = ROOT / out_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload_path = out_path.with_suffix(".json")
    payload_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")

    subprocess.run(["node", str(RENDERER), str(payload_path), str(out_path)], check=True)


if __name__ == "__main__":
    main()
