#!/usr/bin/env python3
"""18시 정기 발송이 하루에 한 번만 나가게 막는다 (discord-report.yml 맨 앞에서 실행).

깨우는 쪽이 여럿이라(Cloudflare 봇 18:00, AI 예약 18:03쯤) 먼저 보낸 것이 있으면 뒤의 것은 건너뛴다.
17:50 KST 뒤에 성공한 정기 실행이 있으면 skip=true. 그 전 시각에는 막지 않는다.
기록을 못 읽으면 보낸다 (안 올라가는 것보다 낫다).
"""
import json, os, subprocess, sys
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))
TITLE = "Discord TFT Tier Report (정기)"   # discord-report.yml run-name과 같아야 한다


def already_sent(runs, now):
    start = now.astimezone(KST).replace(hour=17, minute=50, second=0, microsecond=0)
    if now < start:
        return None
    for r in runs:
        at = datetime.fromisoformat(r["created_at"].replace("Z", "+00:00"))
        if r["display_title"] == TITLE and r["conclusion"] == "success" and start <= at <= now:
            return r["id"]
    return None


def main():
    repo = os.environ.get("GITHUB_REPOSITORY", "Synow1/lolche")
    try:
        out = subprocess.run(["gh", "api", f"repos/{repo}/actions/workflows/discord-report.yml/runs?per_page=40"],
                             capture_output=True, text=True, check=True, timeout=60).stdout
        sent = already_sent(json.loads(out)["workflow_runs"], datetime.now(timezone.utc))
    except Exception as e:
        print(f"실행 기록을 못 읽어 그대로 보냄: {type(e).__name__}", file=sys.stderr)
        sent = None
    print(f"오늘 18시 정기 발송을 이미 보냄 (실행 {sent}) → 건너뜀" if sent else "오늘 정기 발송 전 → 보냄")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"skip={'true' if sent else 'false'}\n")


if __name__ == "__main__":
    main()
