#!/usr/bin/env python3
"""디스코드 웹후크용 롤체(TFT) 친구 티어 현황 수집·이력 저장·PNG 렌더링·전송.

사용법:
    python3 scripts/discord_report.py --mode daily --dry-run --out-dir /tmp/dr
    python3 scripts/discord_report.py --mode both --dry-run --out-dir /tmp/dr
    DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/... python3 scripts/discord_report.py --mode auto

기능:
  1. data/discord/friends.json 의 PUUID 기준으로 롤체지지(dak.gg) 전적 동기화·수집 (닉변 자동 추적)
  2. data/discord/history_<season>.json (PUUID별 일자별 최종 티어·LP) 및
     data/discord/race_<season>.csv (loltier-bar-chart-race 호환 date,name,tier,lp) 자동 누적
  3. scripts/render_discord_card.js 로 고해상도(2x) 일간·주간 PNG 생성
  4. DISCORD_WEBHOOK_URL 로 직접 이미지 첨부(multipart/form-data) 전송
"""
import argparse
import concurrent.futures
import csv
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
import setinfo  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "discord"
FRIENDS_FILE = DATA_DIR / "friends.json"
RENDERER = ROOT / "scripts" / "render_discord_card.js"
DAK = "https://tft.dakgg.io/api/v1/"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

KST = timezone(timedelta(hours=9))
WD_KO = ["월", "화", "수", "목", "금", "토", "일"]
BASE = {"IRON": 0, "BRONZE": 400, "SILVER": 800, "GOLD": 1200, "PLATINUM": 1600, "EMERALD": 2000, "DIAMOND": 2400}
DIV = {"I": 1, "II": 2, "III": 3, "IV": 4}
TIER_TITLE = {
    "IRON": "Iron", "BRONZE": "Bronze", "SILVER": "Silver", "GOLD": "Gold",
    "PLATINUM": "Platinum", "EMERALD": "Emerald", "DIAMOND": "Diamond",
    "MASTER": "Master", "GRANDMASTER": "Grandmaster", "CHALLENGER": "Challenger",
}
MASTER_PLUS = {"MASTER", "GRANDMASTER", "CHALLENGER"}


def dak_get(path, timeout=20):
    req = urllib.request.Request(DAK + path, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def dak_num(tier, rank, lp):
    if not tier or tier == "UNRANKED":
        return None
    if tier not in BASE:
        return 2800 + int(lp or 0)
    return BASE[tier] + (4 - DIV.get(rank, 4)) * 100 + int(lp or 0)


def slug_of(riot_id):
    name, tag = riot_id.split("#", 1)
    return urllib.parse.quote(f"{name}-{tag}")


def poll_sync(path):
    for _ in range(12):
        try:
            r = dak_get(path, timeout=15)
        except Exception:
            return None
        if not isinstance(r, dict):
            return r
        ra = r.get("retry_after")
        if ra:
            time.sleep(min(3.0, max(0.5, float(ra) / 1000.0)))
            continue
        return r
    return None


def dak_sync(riot_id, puuid=None, season="set19"):
    if puuid:
        r = poll_sync(f"rpc/summoner-sync/by-puuid/kr/{urllib.parse.quote(puuid)}?web=1")
        if r and not r.get("error"):
            return puuid
    slug = slug_of(riot_id)
    r = poll_sync(f"rpc/summoner-sync/by-name/kr/{slug}?web=1")
    if r and r.get("error"):
        try:
            pf = dak_get(f"summoners/kr/{slug}/profile?season={season}", timeout=15)
            p2 = (pf.get("summoner") or {}).get("puuid")
            if p2:
                poll_sync(f"rpc/summoner-sync/by-puuid/kr/{urllib.parse.quote(p2)}?web=1")
                return p2
        except Exception:
            pass
    return puuid


def fetch_friend(entry, season, wk0_ms, do_sync=True):
    riot_id = entry["id"]
    puuid = entry.get("puuid") or ""
    if do_sync:
        puuid = dak_sync(riot_id, puuid, season) or puuid

    base = f"summoners/kr/{urllib.parse.quote(puuid)}" if puuid else f"summoners/kr/{slug_of(riot_id)}"
    try:
        pf = dak_get(f"{base}/profile?season={season}")
    except Exception:
        if puuid:
            base = f"summoners/kr/{slug_of(riot_id)}"
            pf = dak_get(f"{base}/profile?season={season}")
        else:
            raise
    sm = pf.get("summoner") or {}
    if not sm.get("puuid"):
        raise RuntimeError(f"소환사를 찾을 수 없어요: {riot_id}")
    puuid = sm["puuid"]
    base = f"summoners/kr/{urllib.parse.quote(puuid)}"
    real_id = f"{sm['gameName']}#{sm['tagLine']}" if sm.get("gameName") and sm.get("tagLine") else riot_id

    # 1) LP 로그 전체(최대 5페이지 = 1000판)
    logs = []
    for page in range(1, 6):
        try:
            r = dak_get(f"{base}/league-logs?queueId=1100&season={season}&page={page}&size=200&sort=desc")
        except Exception:
            break
        chunk = r.get("summonerLeagueLogs") or []
        logs.extend(chunk)
        tot_cnt = (r.get("meta") or {}).get("totalCount") or 0
        if len(logs) >= tot_cnt or not chunk:
            break

    # 2) 최근 랭크 판 목록 (7일 범위 덮을 때까지 최대 5페이지 = 100판)
    matches = []
    m_total = 0
    for page in range(1, 6):
        try:
            r = dak_get(f"{base}/matches?season={season}&queueId=1100&page={page}")
        except Exception:
            break
        if page == 1:
            m_total = (r.get("meta") or {}).get("totalCount") or 0
        chunk = r.get("matches") or []
        if not chunk:
            break
        oldest_t = None
        for m in chunk:
            t = m.get("gameCreatedAt") or 0
            if oldest_t is None or t < oldest_t:
                oldest_t = t
            me = next((p for p in (m.get("participants") or []) if p.get("puuid") == puuid), None)
            if me:
                matches.append({"t": t, "pl": me.get("placement"), "id": m.get("matchId")})
        if len(matches) >= m_total or (oldest_t is not None and oldest_t < wk0_ms):
            break

    lg = next((x for x in (pf.get("summonerLeagues") or []) if x.get("queueId") == 1100), None)
    pl = next((x for x in (pf.get("summonerSeasonPlacements") or []) if x.get("queueId") == 1100), None)

    parsed_logs = []
    for x in logs:
        v = dak_num(x[1], x[2], x[3])
        if v is not None:
            parsed_logs.append({"t": int(x[0]), "v": v, "g": int(x[4]), "tier": x[1], "rank": x[2], "lp": int(x[3])})
    parsed_logs.sort(key=lambda x: x["t"])

    cur_score = dak_num(lg["tier"], lg.get("rank"), lg.get("leaguePoints")) if lg else None
    total_ranked = max(
        sum(pl["values"]) if pl and pl.get("values") else 0,
        int(lg.get("plays") or 0) if lg else 0,
        int(m_total or 0),
        parsed_logs[-1]["g"] if parsed_logs else 0,
    )

    avg_pl, top4_rate, win_rate = None, None, None
    if pl and pl.get("values") and sum(pl["values"]) > 0:
        vals = pl["values"]
        ptot = sum(vals)
        avg_pl = round(sum(n * (i + 1) for i, n in enumerate(vals)) / ptot, 2)
        top4_rate = round(sum(vals[:4]) / ptot * 100, 1)
        win_rate = round(vals[0] / ptot * 100, 1)
    elif lg and (lg.get("plays") or 0) > 0:
        ptot = int(lg["plays"])
        ap = float(lg.get("avgPlacement") or 0)
        avg_pl = round(ap, 2) if ap > 0 else None
        top4_rate = round(int(lg.get("tops") or 0) / ptot * 100, 1)
        win_rate = round(int(lg.get("wins") or 0) / ptot * 100, 1)
    elif matches and len(matches) >= total_ranked > 0:
        pls = [m["pl"] for m in matches if m.get("pl")]
        if pls:
            avg_pl = round(sum(pls) / len(pls), 2)
            top4_rate = round(sum(1 for x in pls if x <= 4) / len(pls) * 100, 1)
            win_rate = round(sum(1 for x in pls if x == 1) / len(pls) * 100, 1)

    recent10 = [int(m["pl"]) for m in sorted(matches, key=lambda x: -x["t"]) if m.get("pl")][:10]

    return {
        "input_id": riot_id,
        "id": real_id,
        "name": real_id.split("#", 1)[0],
        "puuid": puuid,
        "league": {"tier": lg["tier"], "rank": lg.get("rank") or "", "lp": int(lg.get("leaguePoints") or 0)} if lg and cur_score is not None else None,
        "score": cur_score,
        "plays": total_ranked,
        "avg": avg_pl,
        "top4_rate": top4_rate,
        "win_rate": win_rate,
        "recent10": recent10,
        "logs": parsed_logs,
        "matches": matches,
    }


def window_games(matches, logs, total_ranked, from_ms, to_ms):
    """site/src/380_friends.js frDayLive()와 동일한 기간 판수 계산 (배치 여러 날 분산 대응)."""
    ts = sorted(m["t"] for m in matches if m.get("t"))
    tmin = float("-inf") if len(ts) >= total_ranked else (ts[0] if ts else float("inf"))
    in_m = sum(1 for t in ts if from_ms <= t < to_ms) if from_ms >= tmin else None
    in_l = [x for x in logs if from_ms <= x["t"] < to_ms]
    bef_l = [x for x in logs if x["t"] < from_ms]
    bef_n = bef_l[-1]["g"] if bef_l else (sum(1 for t in ts if t < from_ms) if from_ms >= tmin else 0)
    rk = in_m
    if in_l:
        rl = max(0, in_l[-1]["g"] - bef_n)
        rk = max(rk, rl) if rk is not None else rl
    return int(rk or 0)


def update_history_and_csv(records, season, today_key, keep_puuids=None):
    """PUUID 기준 일자별 이력(history_<season>.json)과 바 차트 레이스 CSV(race_<season>.csv)를 갱신한다."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    hist_path = DATA_DIR / f"history_{season}.json"
    hist = json.loads(hist_path.read_text("utf-8")) if hist_path.exists() else {"season": season, "names": {}, "days": {}}
    hist.setdefault("names", {})
    hist.setdefault("days", {})

    if keep_puuids is not None:
        keep = set(keep_puuids)
        hist["names"] = {pu: nm for pu, nm in hist["names"].items() if pu in keep}
        hist["days"] = {pu: by_day for pu, by_day in hist["days"].items() if pu in keep}

    for rec in records:
        pu = rec["puuid"]
        hist["names"][pu] = rec["name"]
        by_day = hist["days"].setdefault(pu, {})
        # league-logs로 지나간 날짜도 일자별 마지막 기록으로 백필
        for x in rec["logs"]:
            dk = datetime.fromtimestamp(x["t"] / 1000, KST).strftime("%Y-%m-%d")
            prev = by_day.get(dk)
            if not prev or x["t"] >= (prev.get("t") or 0):
                by_day[dk] = {"tier": x["tier"], "rank": x["rank"], "lp": x["lp"], "plays": x["g"], "t": x["t"]}
        # 오늘 스냅샷 반영 (배치 완료 유저)
        if rec["league"]:
            cur_t = rec["logs"][-1]["t"] if rec["logs"] else int(time.time() * 1000)
            by_day[today_key] = {
                "tier": rec["league"]["tier"],
                "rank": rec["league"]["rank"],
                "lp": rec["league"]["lp"],
                "plays": rec["plays"],
                "t": max(cur_t, (by_day.get(today_key) or {}).get("t") or 0),
            }

    hist_path.write_text(json.dumps(hist, ensure_ascii=False, indent=1) + "\n", "utf-8")

    # Synow1/loltier-bar-chart-race 호환 CSV (date,name,tier,lp)
    # 닉변해도 PUUID -> 최신 닉네임으로 통일되어 시즌 내내 한 줄로 이어진다
    rows = []
    for pu, by_day in hist["days"].items():
        nm = hist["names"].get(pu, pu[:8])
        for dk, info in by_day.items():
            t_raw = info.get("tier") or ""
            t_title = TIER_TITLE.get(t_raw)
            if not t_title:
                continue
            tier_str = t_title if t_raw in MASTER_PLUS else f"{t_title} {info.get('rank') or 'IV'}"
            rows.append((dk, nm, tier_str, int(info.get("lp") or 0)))
    rows.sort(key=lambda r: (r[0], r[1]))

    csv_path = DATA_DIR / f"race_{season}.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["date", "name", "tier", "lp"])
        w.writerows(rows)
    return hist_path, csv_path, len(rows)


def send_discord_webhook(webhook_url, content, files):
    """디스코드 웹후크로 PNG 파일들을 multipart/form-data 직접 첨부 전송한다."""
    boundary = "----LolcheBoundary" + uuid.uuid4().hex
    parts = []
    payload = {"allowed_mentions": {"parse": []}}
    if content:
        payload["content"] = content
    parts.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="payload_json"\r\n'
        f"Content-Type: application/json; charset=utf-8\r\n\r\n"
        f"{json.dumps(payload, ensure_ascii=False)}\r\n".encode("utf-8")
    )
    for idx, (fname, fpath) in enumerate(files):
        data = Path(fpath).read_bytes()
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="files[{idx}]"; filename="{fname}"\r\n'
            f"Content-Type: image/png\r\n\r\n".encode("utf-8")
            + data
            + b"\r\n"
        )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(parts)

    req = urllib.request.Request(
        webhook_url,
        data=body,
        method="POST",
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "User-Agent": "lolche-discord-report/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        if os.environ.get("DISCORD_CONFIRM_UPLOAD") == "1" and not json.load(r).get("attachments"):
            raise RuntimeError("Discord did not confirm image upload")
        return r.status


def main():
    ap = argparse.ArgumentParser(description="롤체 친구 티어 현황 디스코드 리포트 생성·전송")
    ap.add_argument("--mode", choices=["daily", "weekly", "both", "auto", "kickoff"], default="daily")
    ap.add_argument("--weekly-sunday", action="store_true", help="auto 모드에서 일요일(KST)에 주간 변동 이미지도 함께 생성")
    ap.add_argument("--cron-snap", action="store_true", help="예약 실행이 자정을 살짝 넘겨(00:00~01:59 KST) 돌았을 때 전날 23:59 기준으로 보정")
    ap.add_argument("--no-sync", action="store_true", help="롤체지지 강제 동기화(RPC) 생략")
    ap.add_argument("--no-save", action="store_true", help="data/discord/ 이력·닉변 파일 저장 생략")
    ap.add_argument("--dry-run", action="store_true", help="디스코드 전송 없이 PNG만 생성")
    ap.add_argument("--out-dir", default="/tmp/discord-report", help="생성물 저장 폴더")
    args = ap.parse_args()

    if not FRIENDS_FILE.exists():
        print(f"오류: {FRIENDS_FILE} 파일이 없어요", file=sys.stderr)
        sys.exit(1)

    now_kst = datetime.now(KST)
    if args.cron_snap and now_kst.hour < 2:
        now_kst = (now_kst - timedelta(days=1)).replace(hour=23, minute=59, second=59, microsecond=0)

    raw_mode = args.mode
    is_kickoff = raw_mode == "kickoff"
    if raw_mode == "auto":
        render_mode = "both"
    elif is_kickoff:
        render_mode = "both"
    else:
        render_mode = raw_mode

    season = setinfo.SEASON
    set_num = setinfo.LIVE_NUM

    today_start = now_kst.replace(hour=0, minute=0, second=0, microsecond=0)
    # 18:00 KST 발송 기준 저녁·새벽 판이 빠지지 않도록 정확히 최근 24시간(어제 동시각~현재) 집계
    day_start = now_kst - timedelta(hours=24)
    day0_ms = int(day_start.timestamp() * 1000)
    # 일요일 18:00 KST 주간 리포트도 일요일 저녁 판 누락 방지를 위해 정확히 최근 7일(168시간) 집계
    wk_start_dt = now_kst - timedelta(days=7)
    wk_start = wk_start_dt.replace(hour=0, minute=0, second=0, microsecond=0)
    wk0_ms = int(wk_start_dt.timestamp() * 1000)
    now_ms = int(now_kst.timestamp() * 1000)
    today_key = now_kst.strftime("%Y-%m-%d")

    friends_cfg = json.loads(FRIENDS_FILE.read_text("utf-8"))
    records = []
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(fetch_friend, e, season, wk0_ms, not args.no_sync): e for e in friends_cfg}
        for fut in concurrent.futures.as_completed(futs):
            entry = futs[fut]
            try:
                records.append(fut.result())
            except Exception as e:
                errors.append((entry.get("id"), str(e)))
                print(f"경고: {entry.get('id')} 조회 실패 ({e})", file=sys.stderr)

    if not records:
        print("오류: 조회된 소환사가 없어요", file=sys.stderr)
        sys.exit(1)

    # 원래 friends.json 순서·고유 색상 유지 + 닉변·PUUID 자동 반영
    palette = [
        "#E0B54E", "#4EA8DE", "#45C486", "#E06D58", "#A78BFA",
        "#DB7AB8", "#4CC9C0", "#E08A3C", "#7594EC", "#A3C454",
        "#D46A7E", "#8FB996",
    ]
    used_colors = {e.get("color") for e in friends_cfg if e.get("color")}
    color_by_input = {}
    for idx, e in enumerate(friends_cfg):
        col = e.get("color")
        if not col:
            col = next((c for c in palette if c not in used_colors), palette[idx % len(palette)])
            used_colors.add(col)
        color_by_input[e["id"]] = col

    rec_by_input = {r["input_id"]: r for r in records}
    ordered = [rec_by_input[e["id"]] for e in friends_cfg if e["id"] in rec_by_input]

    if not args.no_save:
        updated_cfg = []
        changed_cfg = False
        for e in friends_cfg:
            r = rec_by_input.get(e["id"])
            col = color_by_input.get(e["id"])
            if r:
                ne = {"id": r["id"], "puuid": r["puuid"], "color": col}
                if ne != e:
                    changed_cfg = True
                updated_cfg.append(ne)
            else:
                ne = dict(e)
                if col and not ne.get("color"):
                    ne["color"] = col
                    changed_cfg = True
                updated_cfg.append(ne)
        if changed_cfg:
            FRIENDS_FILE.write_text(json.dumps(updated_cfg, ensure_ascii=False, indent=2) + "\n", "utf-8")
            print("friends.json 갱신 완료 (PUUID/닉변/고유색 반영)")
        keep_puuids = {e["puuid"] for e in updated_cfg if e.get("puuid")} | {r["puuid"] for r in ordered if r.get("puuid")}
        hp, cp, n_rows = update_history_and_csv(ordered, season, today_key, keep_puuids=keep_puuids)
        print(f"이력 저장: {hp.relative_to(ROOT)}, {cp.relative_to(ROOT)} ({n_rows}행)")

    # kickoff 모드면 시즌 첫 LP 기록 날짜까지 자동으로 포함 (최대 14일)
    if is_kickoff:
        first_log_ms = min((x["t"] for r in ordered for x in r["logs"]), default=wk0_ms)
        first_day = datetime.fromtimestamp(first_log_ms / 1000, KST).replace(hour=0, minute=0, second=0, microsecond=0)
        if first_day < wk_start and (today_start - first_day).days <= 14:
            wk_start = first_day
            wk_start_dt = first_day
            wk0_ms = int(first_day.timestamp() * 1000)

    # 렌더러용 페이로드 구성
    players_out = []
    for r in ordered:
        logs = r["logs"]
        cur = r["score"]
        today_games = window_games(r["matches"], logs, r["plays"], day0_ms, now_ms + 1)
        in_today = [x for x in logs if x["t"] >= day0_ms]
        bef_today = [x for x in logs if x["t"] < day0_ms]
        today_delta = (cur - bef_today[-1]["v"]) if (cur is not None and in_today and bef_today) else None

        wk_games = r["plays"] if is_kickoff else window_games(r["matches"], logs, r["plays"], wk0_ms, now_ms + 1)
        in_wk = [x for x in logs if x["t"] >= wk0_ms]
        bef_wk = [x for x in logs if x["t"] < wk0_ms]
        wk_start_v = bef_wk[-1]["v"] if bef_wk else (in_wk[0]["v"] if in_wk else cur)
        wk_delta = (cur - wk_start_v) if (cur is not None and wk_start_v is not None) else None

        wk_pts = []
        if bef_wk:
            wk_pts.append([wk0_ms, bef_wk[-1]["v"]])
        for x in in_wk:
            wk_pts.append([x["t"], x["v"]])
        if not wk_pts and cur is not None:
            wk_pts.append([wk0_ms, cur])
        if wk_pts and wk_pts[-1][0] < now_ms and cur is not None:
            wk_pts.append([now_ms, cur])

        players_out.append({
            "id": r["id"],
            "name": r["name"],
            "puuid": r["puuid"],
            "color": color_by_input.get(r["input_id"]),
            "league": r["league"],
            "score": cur,
            "plays": r["plays"],
            "avg": r["avg"],
            "top4_rate": r["top4_rate"],
            "win_rate": r["win_rate"],
            "recent10": r["recent10"],
            "today_games": today_games,
            "today_delta": today_delta,
            "wk_games": wk_games,
            "wk_delta": wk_delta,
            "wk_pts": wk_pts,
        })

    # 그래프 X축 눈금: [wk0_ms, now_ms] 구간 안에 들어오는 KST 자정 날짜들
    first_tick = wk_start_dt.replace(hour=0, minute=0, second=0, microsecond=0)
    if int(first_tick.timestamp() * 1000) < wk0_ms:
        first_tick += timedelta(days=1)
    all_ticks = []
    dt_cur = first_tick
    while int(dt_cur.timestamp() * 1000) <= now_ms:
        all_ticks.append({"ts": int(dt_cur.timestamp() * 1000), "lbl": f"{dt_cur.month}/{dt_cur.day}"})
        dt_cur += timedelta(days=1)
    step = 2 if len(all_ticks) > 9 else 1
    wk_ticks = all_ticks[::step]

    date_label = f"{now_kst.month}/{now_kst.day} ({WD_KO[now_kst.weekday()]})"
    wk_range_label = f"{wk_start_dt.month}/{wk_start_dt.day} – {now_kst.month}/{now_kst.day}"
    payload = {
        "season": season,
        "set_num": set_num,
        "date_key": today_key,
        "date_label": date_label,
        "time_label": now_kst.strftime("%H:%M"),
        "day_col_delta": "24시간 변동",
        "day_col_games": "24시간",
        "day_sum_prefix": "최근 24시간",
        "day_most_label": "24시간 최다",
        "wk_range_label": wk_range_label,
        "wk_start_ms": wk0_ms,
        "now_ms": now_ms,
        "wk_ticks": wk_ticks,
        "players": players_out,
    }
    if is_kickoff:
        payload.update({
            "trend_title": f"TFT 시즌 {set_num} 티어 추이",
            "trend_col_delta": "누적 변동",
            "trend_col_games": "시즌",
            "trend_sum_prefix": "시즌 랭크",
            "trend_best_label": "최고 상승",
        })

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    payload_path = out_dir / "payload.json"
    payload_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")

    # Playwright PNG 렌더링
    cmd = ["node", str(RENDERER), str(payload_path), str(out_dir), render_mode]
    subprocess.run(cmd, check=True)

    files = []
    if render_mode in ("daily", "both"):
        files.append((f"tft_tier_{today_key}.png", out_dir / "daily.png"))
    if render_mode in ("weekly", "both"):
        tag = f"tft_season{set_num}_trend_{today_key}.png" if is_kickoff else f"tft_7d_trend_{today_key}.png"
        files.append((tag, out_dir / "weekly.png"))

    if args.dry_run:
        print("DRY RUN 완료:", [str(p) for _, p in files])
        return

    webhook_url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
    if os.environ.get("DISCORD_CONFIRM_UPLOAD") == "1":
        if not webhook_url:
            raise RuntimeError("Discord webhook missing")
        url = urllib.parse.urlsplit(webhook_url)
        query = dict(urllib.parse.parse_qsl(url.query), wait="true")
        webhook_url = url._replace(query=urllib.parse.urlencode(query)).geturl()
    if not webhook_url:
        print("DISCORD_WEBHOOK_URL 시크릿이 설정되지 않아 전송을 건너뜁니다.")
        return

    statuses = []
    for idx, (fname, fpath) in enumerate(files):
        if idx > 0:
            time.sleep(0.8)
        statuses.append(send_discord_webhook(webhook_url, "", [(fname, fpath)]))
    print(f"디스코드 전송 완료 (HTTP {statuses}): {[fn for fn, _ in files]}")


if __name__ == "__main__":
    main()
