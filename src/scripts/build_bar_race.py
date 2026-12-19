#!/usr/bin/env python3
"""롤체(TFT) 친구 티어 바 차트 레이스 생성기 (인터랙티브 HTML + 60fps MP4).

사용법:
    python3 scripts/build_bar_race.py --mp4
    python3 scripts/build_bar_race.py --duration 36 --fps 60 --mp4 --out-dir build/bar-race

특징:
  - data/discord/friends.json 의 PUUID 기준으로 시즌 전체 랭크 판(matches)과 LP 기록(league-logs)을 1:1 매칭
  - 미배치는 숨기고 배치(5판) 완료 시점부터 자동 등장, 최대 상위 8등까지만 표기
  - 매 판 종료 시각마다 LP 막대·순위·오늘 변동/판수·최근 10판 등수 칩·평균/순방/승률이 실시간 갱신
  - 빈 새벽 구간은 부드럽게 압축하고 주말·폭발 구간은 자연스럽게 가속감이 살도록 타임라인 설계
"""
import argparse
import base64
import concurrent.futures
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import subprocess
import sys
import urllib.parse
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
from synth_bar_race_audio import encoded_sounds, plan_audio  # noqa: E402
import setinfo  # noqa: E402
from discord_report import DAK, UA, KST, WD_KO, BASE, DIV, dak_get, dak_num, dak_sync, slug_of  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FRIENDS_FILE = ROOT / "data" / "discord" / "friends.json"
TEMPLATE_FILE = ROOT / "scripts" / "bar_race_template.html"
EXPORTER_JS = ROOT / "scripts" / "render_bar_race.js"


def fetch_full_history(entry, season, do_sync=True):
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

    # 1) LP 로그 전체 (최대 5페이지 = 1000판)
    logs_raw = []
    for page in range(1, 6):
        try:
            r = dak_get(f"{base}/league-logs?queueId=1100&season={season}&page={page}&size=200&sort=desc")
        except Exception:
            break
        chunk = r.get("summonerLeagueLogs") or []
        logs_raw.extend(chunk)
        tot_cnt = (r.get("meta") or {}).get("totalCount") or 0
        if len(logs_raw) >= tot_cnt or not chunk:
            break

    # 2) 시즌 전체 랭크 판 목록 (최대 25페이지 = 500판)
    matches = []
    m_total = 0
    for page in range(1, 26):
        try:
            r = dak_get(f"{base}/matches?season={season}&queueId=1100&page={page}")
        except Exception:
            break
        if page == 1:
            m_total = (r.get("meta") or {}).get("totalCount") or 0
        chunk = r.get("matches") or []
        if not chunk:
            break
        for m in chunk:
            me = next((p for p in (m.get("participants") or []) if p.get("puuid") == puuid), None)
            if me and me.get("placement"):
                matches.append({"t": int(m.get("gameCreatedAt") or 0), "pl": int(me["placement"]), "id": m.get("matchId")})
        if len(matches) >= m_total:
            break

    matches.sort(key=lambda x: x["t"])
    logs = []
    for x in logs_raw:
        sc = dak_num(x[1], x[2], x[3])
        if sc is not None:
            logs.append({"t": int(x[0]), "tier": x[1], "rank": x[2] or "", "lp": int(x[3] or 0), "g": int(x[4] or 0), "score": sc})
    logs.sort(key=lambda x: (x["g"], x["t"]))

    # 동일 판수 중복 로그 정리 (가장 최신 것 유지)
    dedup = {}
    for l in logs:
        dedup[l["g"]] = l
    logs = [dedup[g] for g in sorted(dedup)]

    return {
        "id": real_id,
        "name": real_id.split("#", 1)[0],
        "puuid": puuid,
        "matches": matches,
        "logs": logs,
    }


def build_events(records):
    """각 플레이어의 판 목록(배치 1~4판 포함)과 LP 로그(5판~)를 1:1 결합해 시간순 이벤트 배열 생성."""
    ranked_recs = [r for r in records if r["logs"]]
    players_meta = [{"id": r["id"], "name": r["name"], "puuid": r["puuid"]} for r in ranked_recs]
    events = []

    for pid, rec in enumerate(ranked_recs):
        ms = rec["matches"]
        logs = rec["logs"]
        max_g = max(logs[-1]["g"], len(ms))
        # 매치 배열을 게임 번호 g(1..max_g)에 매핑 (전체 판이 있으면 정방향, 누락 시 최신 기준 역정렬)
        pl_by_g = {}
        if len(ms) == max_g:
            for idx, m in enumerate(ms):
                pl_by_g[idx + 1] = m["pl"]
        elif ms:
            offset = max_g - len(ms)
            for idx, m in enumerate(ms):
                pl_by_g[offset + idx + 1] = m["pl"]

        # 누적 등수 통계 (배치 1~4판부터 누적)
        first_g = logs[0]["g"]
        pls_history = []
        for g in range(1, first_g):
            if g in pl_by_g:
                pls_history.append(pl_by_g[g])

        prev_score = None
        cur_day_key = None
        day_base_score = None
        day_games = 0
        prev_t = 0

        for l in logs:
            g = l["g"]
            t = max(l["t"], prev_t + 1)
            prev_t = t
            pl = pl_by_g.get(g)
            if pl is not None:
                pls_history.append(pl)

            n_pl = len(pls_history)
            avg = round(sum(pls_history) / n_pl, 2) if n_pl else None
            top4 = round(sum(1 for x in pls_history if x <= 4) / n_pl * 100, 1) if n_pl else None
            wr = round(sum(1 for x in pls_history if x == 1) / n_pl * 100, 1) if n_pl else None
            recent10 = list(reversed(pls_history[-10:]))

            dk = datetime.fromtimestamp(t / 1000, KST).strftime("%Y-%m-%d")
            if dk != cur_day_key:
                cur_day_key = dk
                day_base_score = prev_score
                day_games = 1
            else:
                day_games += 1

            diff = (l["score"] - prev_score) if prev_score is not None else None
            if day_base_score is not None:
                day_delta = l["score"] - day_base_score
            elif day_games > 1:
                day_delta = l["score"] - logs[0]["score"]
            else:
                day_delta = None
            prev_score = l["score"]

            events.append({
                "t": t,
                "pid": pid,
                "g": g,
                "pl": pl,
                "tier": l["tier"],
                "rank": l["rank"],
                "lp": l["lp"],
                "score": l["score"],
                "diff": diff,
                "avg": avg,
                "top4": top4,
                "wr": wr,
                "recent10": recent10,
                "day_key": dk,
                "day_games": day_games,
                "day_delta": day_delta,
            })

    events.sort(key=lambda e: (e["t"], e["pid"], e["g"]))
    return players_meta, events


def build_time_map(events, duration_sec):
    """빈 새벽은 빠르게 넘기고 주말 폭발 구간은 빠른 템포가 살도록 시간축 매핑과 히스토그램 생성."""
    t_first = events[0]["t"]
    t_last = events[-1]["t"]
    # 첫 이벤트 10분 전부터 마지막 이벤트 10분 뒤까지
    t0 = t_first - 10 * 60 * 1000
    t1 = t_last + 10 * 60 * 1000
    if t1 <= t0:
        t1 = t0 + 3600 * 1000

    # 1시간 단위 가중치: 빈 시간은 0.08, 활성 시간은 기본 + 판수 비례(과도한 평탄화 없이 폭발감 유지)
    HOUR = 3600 * 1000
    n_hours = max(1, int((t1 - t0 + HOUR - 1) // HOUR))
    counts = [0] * n_hours
    for ev in events:
        hi = max(0, min(n_hours - 1, int((ev["t"] - t0) // HOUR)))
        counts[hi] += 1

    weights = []
    for c in counts:
        if c == 0:
            w = 0.08
        else:
            # 1판/시간 = 0.52, 6판/시간(일요일 폭발) = 1.32 -> 일요일에 초당 ~2.5~3배 더 많은 칩이 쏟아짐
            w = 0.36 + 0.16 * min(c, 10)
        weights.append(w)

    total_w = sum(weights)
    time_map = [[0.0, t0]]
    acc = 0.0
    for i, w in enumerate(weights):
        acc += w
        sec = round(duration_sec * (acc / total_w), 4)
        ms = min(t1, t0 + (i + 1) * HOUR)
        time_map.append([sec, ms])
    time_map[-1] = [float(duration_sec), t1]

    def epoch_to_sec(ms):
        if ms <= t0:
            return 0.0
        if ms >= t1:
            return float(duration_sec)
        lo, hi = 0, len(time_map) - 1
        while lo + 1 < hi:
            mid = (lo + hi) >> 1
            if time_map[mid][1] <= ms:
                lo = mid
            else:
                hi = mid
        s0, m0 = time_map[lo]
        s1, m1 = time_map[hi]
        u = (ms - m0) / (m1 - m0) if m1 > m0 else 0.0
        return s0 + (s1 - s0) * u

    def sec_to_epoch(sec):
        if sec <= 0:
            return t0
        if sec >= duration_sec:
            return t1
        lo, hi = 0, len(time_map) - 1
        while lo + 1 < hi:
            mid = (lo + hi) >> 1
            if time_map[mid][0] <= sec:
                lo = mid
            else:
                hi = mid
        s0, m0 = time_map[lo]
        s1, m1 = time_map[hi]
        u = (sec - s0) / (s1 - s0) if s1 > s0 else 0.0
        return m0 + (m1 - m0) * u

    # 재생 시간축에 정확히 정렬된 110개 활동량 히스토그램 빈
    n_bins = 110
    hist_bins = []
    ev_secs = [epoch_to_sec(ev["t"]) for ev in events]
    for i in range(n_bins):
        s_a = duration_sec * (i / n_bins)
        s_b = duration_sec * ((i + 1) / n_bins)
        mid_ms = sec_to_epoch((s_a + s_b) / 2)
        dt_mid = datetime.fromtimestamp(mid_ms / 1000, KST)
        wknd = dt_mid.weekday() in (5, 6)
        cnt = sum(1 for s in ev_secs if s_a <= s < s_b or (i == n_bins - 1 and s == duration_sec))
        hist_bins.append({"c": cnt, "wknd": wknd})

    # KST 날짜 경계선 & 각 날짜 중앙 라벨
    d_start = datetime.fromtimestamp(t0 / 1000, KST).replace(hour=0, minute=0, second=0, microsecond=0)
    d_end = datetime.fromtimestamp(t1 / 1000, KST).replace(hour=0, minute=0, second=0, microsecond=0)
    day_bounds = []
    day_ticks = []
    cur_d = d_start
    while cur_d <= d_end:
        next_d = cur_d + timedelta(days=1)
        ms_a = max(t0, int(cur_d.timestamp() * 1000))
        ms_b = min(t1, int(next_d.timestamp() * 1000))
        s_a = epoch_to_sec(ms_a)
        s_b = epoch_to_sec(ms_b)
        if cur_d > d_start:
            day_bounds.append(round(s_a, 3))
        if s_b - s_a >= 0.6:
            day_ticks.append({
                "sec": round((s_a + s_b) / 2, 3),
                "lbl": f"{cur_d.month}/{cur_d.day} {WD_KO[cur_d.weekday()]}",
                "wknd": cur_d.weekday() in (5, 6),
            })
        cur_d = next_d

    return time_map, hist_bins, day_bounds, day_ticks


def load_embedded_assets(embed_fonts=True):
    font_css = ""
    if embed_fonts:
        parts = []
        for weight, fname in [
            ("400", "Pretendard-Regular.subset.woff2"),
            ("500", "Pretendard-Medium.subset.woff2"),
            ("600", "Pretendard-SemiBold.subset.woff2"),
            ("700", "Pretendard-Bold.subset.woff2"),
        ]:
            fp = ROOT / "site" / "fonts" / fname
            if fp.exists():
                b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
                parts.append(f"@font-face{{font-family:'Pretendard';font-weight:{weight};src:url('data:font/woff2;base64,{b64}') format('woff2');}}")
        font_css = "\n".join(parts)

    tier_icons = {}
    for k in ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"]:
        fp = ROOT / "site" / "icons" / "tier" / f"{k.lower()}.webp"
        if fp.exists():
            b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
            tier_icons[k] = f"data:image/webp;base64,{b64}"
    return font_css, tier_icons


def main():
    ap = argparse.ArgumentParser(description="롤체 친구 티어 바 차트 레이스 생성 (HTML + MP4)")
    ap.add_argument("--duration", type=float, default=34.0, help="레이스 재생 길이(초, 마지막 홀드 제외)")
    ap.add_argument("--hold", type=float, default=2.6, help="최종 프레임 정지 시간(초)")
    ap.add_argument("--max-show", type=int, default=8, help="최대 표시 등수 (기본 8등)")
    ap.add_argument("--fps", type=int, default=60, help="MP4 프레임레이트 (기본 60)")
    ap.add_argument("--mp4", action="store_true", help="Playwright + ffmpeg로 60fps MP4도 함께 렌더링")
    ap.add_argument("--no-audio", action="store_true", help="MP4 생성 시 효과음 오디오 트랙 제외")
    ap.add_argument("--keyframes", action="store_true", help="검증용 주요 시점 PNG 4장도 함께 저장")
    ap.add_argument("--no-sync", action="store_true", help="롤체지지 RPC 강제 동기화 생략")
    ap.add_argument("--out-dir", default="build/bar-race", help="결과물 저장 폴더")
    args = ap.parse_args()

    season = setinfo.SEASON
    set_num = setinfo.LIVE_NUM
    friends_cfg = json.loads(FRIENDS_FILE.read_text("utf-8"))

    records = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(fetch_full_history, e, season, not args.no_sync): e for e in friends_cfg}
        for fut in concurrent.futures.as_completed(futs):
            e = futs[fut]
            try:
                records.append(fut.result())
            except Exception as exc:
                print(f"경고: {e.get('id')} 조회 실패 ({exc})", file=sys.stderr)

    rec_by_pu = {r["puuid"]: r for r in records}
    ordered = [rec_by_pu[e["puuid"]] for e in friends_cfg if e.get("puuid") in rec_by_pu]
    players_meta, events = build_events(ordered)
    if not events:
        print("오류: 랭크 LP 이벤트가 없어요", file=sys.stderr)
        sys.exit(1)

    time_map, hist_bins, day_bounds, day_ticks = build_time_map(events, args.duration)
    end_date = datetime.fromtimestamp(events[-1]["t"] / 1000, KST).strftime("%Y-%m-%d")
    race_data = {
        "season": season,
        "set_num": set_num,
        "end_date": end_date,
        "duration": args.duration,
        "hold": args.hold,
        "max_show": args.max_show,
        "players": players_meta,
        "events": events,
        "time_map": time_map,
        "hist_bins": hist_bins,
        "day_bounds": day_bounds,
        "day_ticks": day_ticks,
    }

    race_data["notes"] = plan_audio(race_data)
    out_dir = Path(args.out_dir)
    if not out_dir.is_absolute():
        out_dir = ROOT / out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    data_json_path = out_dir / f"race_data_{season}.json"
    data_json_path.write_text(json.dumps(race_data, ensure_ascii=False, separators=(",", ":")), "utf-8")

    font_css, tier_icons = load_embedded_assets(embed_fonts=True)
    tpl = TEMPLATE_FILE.read_text("utf-8")
    html_full = (
        tpl.replace("__FONT_CSS__", font_css)
        .replace("__RACE_DATA__", json.dumps(race_data, ensure_ascii=False, separators=(",", ":")))
        .replace("__SOUNDS__", json.dumps(encoded_sounds()))
        .replace("__TIER_ICONS__", json.dumps(tier_icons, ensure_ascii=False, separators=(",", ":")))
        .replace("__EXPORT_MODE__", "false")
        .replace("__BODY_CLASS__", "")
    )
    html_path = out_dir / f"tft_bar_race_{season}.html"
    html_path.write_text(html_full, "utf-8")
    print(f"데이터: 배치 {len(players_meta)}명 · 이벤트 {len(events)}건 -> {html_path} ({html_path.stat().st_size // 1024}KB)")

    if args.mp4:
        mp4_path = out_dir / f"tft_bar_race_{season}_{end_date}.mp4"
        cmd = ["node", str(EXPORTER_JS), str(html_path), str(mp4_path), str(args.fps)]
        if args.keyframes:
            cmd.append("--keyframes")
        subprocess.run(cmd, check=True)
        if not args.no_audio:
            wav_path = out_dir / f"sfx_{season}.wav"
            audio_py = ROOT / "scripts" / "synth_bar_race_audio.py"
            subprocess.run(
                [sys.executable, str(audio_py), str(data_json_path), str(wav_path), "--mux", str(mp4_path), str(mp4_path)],
                check=True,
            )


if __name__ == "__main__":
    main()
