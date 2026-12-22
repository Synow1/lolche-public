#!/usr/bin/env python3
"""롤체(TFT) 한국 서버 티어 분포 비교 카드 2x PNG 생성기.

사용법:
    python3 scripts/build_tier_dist_card.py --base data/dist/set19/2026-12-06.json --base-pop 370000
    python3 scripts/build_tier_dist_card.py --base data/dist/set18/2026-12-02.json --out build/dist/tier_dist.png

특징:
  - 상단: 기준 시점(예: 12/06) vs 현재(12/10) 100% 누적 비율 가로 바 2개 + 티어 경계 흐름 리본
  - 하단: 8개 티어별 이중 막대 + 비율·증감(%p)·상위 % 변화·직전 시즌(18시즌) 동급 이동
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
RENDERER = ROOT / "scripts" / "render_tier_dist_card.js"
KST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

MAJOR_TIERS = ["MASTER+", "DIAMOND", "EMERALD", "PLATINUM", "GOLD", "SILVER", "BRONZE", "IRON"]
TIER_SHORT_KO = {
    "CHALLENGER": "챌린저", "GRANDMASTER": "그마", "MASTER": "마스터",
    "DIAMOND": "다이아", "EMERALD": "에메", "PLATINUM": "플래",
    "GOLD": "골드", "SILVER": "실버", "BRONZE": "브론즈", "IRON": "아이언",
}
TIER_ULTRA_KO = {
    "CHALLENGER": "챌", "GRANDMASTER": "그마", "MASTER": "마스터",
    "DIAMOND": "다", "EMERALD": "에메", "PLATINUM": "플래",
    "GOLD": "골드", "SILVER": "실버", "BRONZE": "브론즈", "IRON": "아이언",
}
DIV_NUM = {"I": "1", "II": "2", "III": "3", "IV": "4"}


def get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def fetch_live_dist(season):
    return get_json(
        f"https://tft.dakgg.io/api/v1/leaderboards/tier-distributions/kr?season={season}&queueId=1100"
    ).get("tierDistributions") or []


def fetch_cur_pop(season):
    fr_path = ROOT / "data" / "discord" / "friends.json"
    if not fr_path.exists():
        return None
    fr = json.loads(fr_path.read_text("utf-8"))
    puuid = fr[0].get("puuid") if fr else None
    if not puuid:
        return None
    try:
        pr = get_json(f"https://tft.dakgg.io/api/v1/summoners/kr/{puuid}/profile?season={season}")
        lgs = [x for x in (pr.get("summonerLeagues") or []) if x.get("queue") == "RANKED_TFT"]
        tot = (lgs[0].get("rating") or {}).get("tier", {}).get("total") if lgs else None
        return int(tot) if tot else None
    except Exception:
        return None


def fmt_div_ko(raw_div, compact=False, ultra=False):
    parts = raw_div.split()
    t = parts[0]
    ko = (TIER_ULTRA_KO if ultra else TIER_SHORT_KO).get(t, t)
    if len(parts) > 1 and parts[1] in DIV_NUM:
        return f"{ko}{DIV_NUM[parts[1]]}" if (compact or ultra) else f"{ko} {DIV_NUM[parts[1]]}"
    return ko


def build_cum_divs(arr):
    """정규화된 세부 구간 [key, start_pct, end_pct] 누적 배열."""
    s = sum(float(v or 0.0) for _, v in arr)
    out = []
    acc = 0.0
    for k, v in arr:
        fv = (float(v or 0.0) / s) if s > 0 else 0.0
        out.append((k, acc, acc + fv))
        acc += fv
    return out


def lookup_div(cum_divs, p):
    for k, a, b in cum_divs:
        if p <= b + 1e-9:
            return k
    return cum_divs[-1][0] if cum_divs else "IRON IV"


def agg_major(arr):
    m = {t: 0.0 for t in MAJOR_TIERS}
    for k, v in arr:
        fv = float(v or 0.0)
        t = k.split()[0]
        if t in ("CHALLENGER", "GRANDMASTER", "MASTER"):
            m["MASTER+"] += fv
        elif t in m:
            m[t] += fv
    s = sum(m.values())
    if s > 0:
        for t in MAJOR_TIERS:
            m[t] /= s
    return m


def load_prev_season_cum(cur_set_num):
    prev_dir = ROOT / "data" / "dist" / f"set{cur_set_num - 1}"
    if not prev_dir.exists():
        return None, None
    files = sorted(prev_dir.glob("*.json"))
    if not files:
        return None, None
    raw = json.loads(files[-1].read_text("utf-8"))
    return build_cum_divs(raw), f"S{cur_set_num - 1}"


def find_default_base(cur_set_num):
    prev_season = f"set{cur_set_num - 1}"
    prev_dir = ROOT / "data" / "dist" / prev_season
    if prev_dir.exists():
        files = sorted(prev_dir.glob("*.json"))
        if files:
            f = files[-1]
            mm, dd = f.stem.split("-")[1:3]
            return f, f"시즌 {cur_set_num - 1} 마감", f"{int(mm)}/{int(dd)}", f"S{cur_set_num - 1}", prev_season
    cur_dir = ROOT / "data" / "dist" / f"set{cur_set_num}"
    files = sorted(cur_dir.glob("*.json"))
    if files:
        f = files[0]
        mm, dd = f.stem.split("-")[1:3]
        return f, f"{int(mm)}/{int(dd)} 기준", f"{int(mm)}/{int(dd)}", f"{int(mm)}/{int(dd)}", f"set{cur_set_num}"
    raise RuntimeError("기준 티어 분포 스냅샷을 찾을 수 없어요")


def main():
    ap = argparse.ArgumentParser(description="롤체 한국 서버 티어 분포 비교 이미지 생성")
    ap.add_argument("--base", default="", help="비교 기준 JSON 경로 (예: data/dist/set19/2026-12-06.json)")
    ap.add_argument("--base-label", default="", help="기준 바 라벨 (예: 12/06 기준)")
    ap.add_argument("--base-date", default="", help="기준 날짜 표시 (예: 12/06)")
    ap.add_argument("--base-short", default="", help="기준 약칭 (예: 12/06 또는 S18)")
    ap.add_argument("--base-pop", type=int, default=0, help="기준 시점 KR 배치 인원 (예: 370000)")
    ap.add_argument("--out", default="build/dist/tft_tier_dist.png", help="출력 PNG 경로")
    args = ap.parse_args()

    season = setinfo.SEASON
    set_num = setinfo.LIVE_NUM
    now_kst = datetime.now(KST)

    if args.base:
        base_path = Path(args.base)
        if not base_path.is_absolute():
            base_path = ROOT / base_path
        stem = base_path.stem
        mm, dd = (stem.split("-")[1:3] if len(stem.split("-")) == 3 else ("", ""))
        base_date = args.base_date or (f"{int(mm):02d}/{int(dd):02d}" if mm else stem)
        base_season = base_path.parent.name
        same_season = (base_season == season)
        base_num = base_season.replace("set", "") if base_season.startswith("set") else ""
        if same_season:
            base_label = args.base_label or f"{base_date} 기준"
            base_short = args.base_short or base_date
        else:
            base_label = args.base_label or (f"시즌 {base_num} 마감" if base_num else stem)
            base_short = args.base_short or (f"S{base_num}" if base_num else base_date)
    else:
        base_path, base_label, base_date, base_short, base_season = find_default_base(set_num)
        same_season = (base_season == season)

    base_raw = json.loads(base_path.read_text("utf-8"))
    cur_raw = fetch_live_dist(season)
    if not cur_raw:
        cur_files = sorted((ROOT / "data" / "dist" / season).glob("*.json"))
        cur_raw = json.loads(cur_files[-1].read_text("utf-8"))

    # 출시일(D+N) 및 경과일 계산
    cur_files = sorted((ROOT / "data" / "dist" / season).glob("*.json"))
    cur_d_day = None
    base_d_day = None
    day_gap = None
    if cur_files:
        try:
            d0 = datetime.strptime(cur_files[0].stem, "%Y-%m-%d").date()
            cur_d_day = (now_kst.date() - d0).days + 1
            if same_season and len(base_path.stem.split("-")) == 3:
                db = datetime.strptime(base_path.stem, "%Y-%m-%d").date()
                base_d_day = (db - d0).days + 1
                day_gap = (now_kst.date() - db).days
        except Exception:
            pass

    cur_pop = fetch_cur_pop(season)
    cur_pop_man = round(cur_pop / 10000) if cur_pop else None
    base_pop_man = round(args.base_pop / 10000) if args.base_pop else None

    cum_base = build_cum_divs(base_raw)
    cum_cur = build_cum_divs(cur_raw)
    agg_base = agg_major(base_raw)
    agg_cur = agg_major(cur_raw)

    med_base = fmt_div_ko(lookup_div(cum_base, 0.50))
    med_cur = fmt_div_ko(lookup_div(cum_cur, 0.50))
    med_base_tier = lookup_div(cum_base, 0.50).split()[0]
    med_cur_tier = lookup_div(cum_cur, 0.50).split()[0]

    peak_base_k, _ = max(base_raw, key=lambda x: float(x[1] or 0))
    peak_cur_k, _ = max(cur_raw, key=lambda x: float(x[1] or 0))

    # 같은 시즌 날짜 비교 시 직전 시즌(18시즌) 마감 분포 기준 진입 컷 변화도 함께 계산
    ref_cum, ref_short = load_prev_season_cum(set_num) if same_season else (None, None)

    rows = []
    acc_b = 0.0
    acc_c = 0.0
    for t in MAJOR_TIERS:
        pb = agg_base[t]
        pc = agg_cur[t]
        lo_c, hi_c = acc_c, acc_c + pc
        lo_b, hi_b = acc_b, acc_b + pb
        acc_b = hi_b
        acc_c = hi_c

        if same_season and ref_cum:
            # 각 티어 진입 컷(hi_b vs hi_c)의 18시즌 동급 이동
            if t == "IRON":
                eq_from, eq_to = "아이언4", "아이언4"
                eq_from_t, eq_to_t = "IRON", "IRON"
            else:
                rb = lookup_div(ref_cum, min(0.9999, max(1e-6, hi_b)))
                rc = lookup_div(ref_cum, min(0.9999, max(1e-6, hi_c)))
                eq_from = fmt_div_ko(rb, compact=True)
                eq_to = fmt_div_ko(rc, compact=True)
                eq_from_t = rb.split()[0]
                eq_to_t = rc.split()[0]
            eq_span = f"{eq_from} → {eq_to}" if eq_from != eq_to else eq_to
        else:
            eq_hi_raw = lookup_div(cum_base, min(0.9999, lo_c + 1e-6))
            eq_lo_raw = lookup_div(cum_base, min(0.9999, hi_c))
            eq_from_t = eq_lo_raw.split()[0]
            eq_to_t = eq_hi_raw.split()[0]
            if t == "IRON":
                eq_span = "아이언"
            elif eq_lo_raw == eq_hi_raw:
                eq_span = fmt_div_ko(eq_lo_raw)
            elif eq_lo_raw.split()[0] == eq_hi_raw.split()[0] and eq_lo_raw.split()[0] in ("MASTER", "GRANDMASTER", "CHALLENGER"):
                eq_span = fmt_div_ko(eq_lo_raw)
            else:
                eq_span = f"{fmt_div_ko(eq_lo_raw, compact=True)}–{fmt_div_ko(eq_hi_raw, compact=True)}"
            eq_from, eq_to = None, None

        rows.append({
            "tier": t,
            "base_pct": round(pb * 100, 3),
            "cur_pct": round(pc * 100, 3),
            "delta_pp": round((pc - pb) * 100, 2),
            "base_start": round(lo_b * 100, 3),
            "base_end": round(hi_b * 100, 3),
            "cur_start": round(lo_c * 100, 3),
            "cur_end": round(hi_c * 100, 3),
            "eq_span": eq_span,
            "eq_from": eq_from,
            "eq_to": eq_to,
            "eq_from_tier": eq_from_t,
            "eq_to_tier": eq_to_t,
        })

    by_t = {r["tier"]: r for r in rows}
    cur_date_str = f"{now_kst.month:02d}/{now_kst.day:02d}" if same_season else f"{now_kst.month}/{now_kst.day}"
    cur_label = f"{cur_date_str} 현재" if same_season else f"시즌 {set_num} 현재"

    payload = {
        "set_num": set_num,
        "same_season": same_season,
        "ref_short": ref_short,
        "day_gap": day_gap,
        "cur_label": cur_label,
        "cur_date": cur_date_str,
        "cur_d_day": cur_d_day,
        "cur_pop_man": cur_pop_man,
        "base_label": base_label,
        "base_date": base_date,
        "base_d_day": base_d_day,
        "base_pop_man": base_pop_man,
        "base_short": base_short,
        "time_label": now_kst.strftime("%H:%M"),
        "med_base": med_base,
        "med_cur": med_cur,
        "med_base_tier": med_base_tier,
        "med_cur_tier": med_cur_tier,
        "peak_base": fmt_div_ko(peak_base_k),
        "peak_cur": fmt_div_ko(peak_cur_k),
        "highlights": {
            "plat_cur": round(by_t["PLATINUM"]["cur_end"], 1),
            "plat_base": round(by_t["PLATINUM"]["base_end"], 1),
            "plat_diff": round(by_t["PLATINUM"]["cur_end"] - by_t["PLATINUM"]["base_end"], 1),
            "gold_cur": round(by_t["GOLD"]["cur_end"], 1),
            "gold_base": round(by_t["GOLD"]["base_end"], 1),
            "gold_diff": round(by_t["GOLD"]["cur_end"] - by_t["GOLD"]["base_end"], 1),
            "silver_cur": round(by_t["SILVER"]["cur_pct"], 1),
            "silver_delta": round(by_t["SILVER"]["delta_pp"], 1),
            "bronze_cur": round(by_t["BRONZE"]["cur_pct"], 1),
            "bronze_delta": round(by_t["BRONZE"]["delta_pp"], 1),
        },
        "rows": rows,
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
