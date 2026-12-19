#!/usr/bin/env bash
# 디스코드 워크플로 깨우기 (클로드 예약 작업용, 2026-12-12)
# GitHub Actions cron은 지연·누락이 잦아 워크플로의 schedule을 없앴고, 이 스크립트가 제시간에 깨운다.
#   bash scripts/discord_trigger.sh report  # 친구 티어 현황 (discord-report.yml, mode=auto: 24시간 집계·일요일 주간 포함)
#   bash scripts/discord_trigger.sh patch   # 본섭 정규·추가 패치 변경이 있을 때만 (discord-patch.yml)
# 1순위 gh workflow run, 안 되면 data/discord/.trigger_<종류> 파일을 커밋·푸시해서 push 트리거로 깨운다.
# 웹후크 URL은 GitHub Actions Secrets(DISCORD_WEBHOOK_URL)에만 있다. 여기서는 다루지 않는다.
set -u
cd "$(dirname "$0")/.."
REPO=Synow1/lolche
kind=${1:-}
case "$kind" in
  report) wf=discord-report.yml; trig=data/discord/.trigger_report ;;
  patch)  wf=discord-patch.yml;  trig=data/discord/.trigger_patch ;;
  *) echo "사용법: $0 report|patch" >&2; exit 2 ;;
esac

if [ "$kind" = patch ]; then
  # --no-save: 감지 상태(patch_state.json)는 워크플로가 저장·커밋한다. 여기서 저장하면 다음 pull과 부딪힌다.
  python3 scripts/discord_patch_report.py --mode auto --check-only --no-save
  rc=$?
  if [ $rc -eq 10 ]; then echo "디스코드 패치: 변경 없음"; exit 0; fi
  if [ $rc -ne 0 ]; then echo "디스코드 패치: 감지 실패 (종료 코드 $rc)" >&2; exit $rc; fi
fi

if gh workflow run "$wf" -R "$REPO" --ref main -f mode=auto; then
  echo "디스코드 $kind: $wf 실행 요청 (workflow_dispatch)"
  exit 0
fi

echo "gh workflow run 실패 → 트리거 파일 푸시로 깨움" >&2
date -u +%Y-%m-%dT%H:%M:%SZ > "$trig"
git add -f "$trig"
git commit -q -m "discord: $kind 트리거 ($(TZ=Asia/Seoul date +%m/%d\ %H:%M) KST)" -- "$trig" || exit 1
for i in 1 2 3 4; do
  if git push -q origin main; then echo "디스코드 $kind: 트리거 파일 푸시"; exit 0; fi
  git pull -q --rebase origin main || { git rebase --abort 2>/dev/null; exit 1; }
  sleep $((i * 2))
done
echo "디스코드 $kind: 푸시 실패" >&2
exit 1
