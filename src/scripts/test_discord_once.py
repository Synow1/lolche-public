#!/usr/bin/env python3
"""18시 정기 발송 중복 방지 검사: python3 scripts/test_discord_once.py"""
import unittest
from datetime import datetime, timezone
from pathlib import Path
from discord_once import TITLE, already_sent


def run(at, title=TITLE, ok="success"):
    return {"id": 1, "created_at": at, "display_title": title, "conclusion": ok}


NOW = datetime(2026, 12, 25, 9, 4, tzinfo=timezone.utc)   # 18:04 KST


class Once(unittest.TestCase):
    def test_second_is_skipped(self):
        self.assertEqual(already_sent([run("2026-12-25T09:00:05Z")], NOW), 1)

    def test_sends_when_nothing_counts(self):
        for r in (run("2026-12-24T09:00:05Z"),                       # 어제 것
                  run("2026-12-25T07:00:00Z"),                       # 낮에 손으로 보낸 것
                  run("2026-12-25T09:00:05Z", ok="failure"),         # 실패한 것
                  run("2026-12-25T09:00:05Z", ok=None),              # 아직 도는 것
                  run("2026-12-25T09:00:05Z", "Discord TFT Tier Report (조회)")):
            self.assertIsNone(already_sent([r], NOW), r)

    def test_daytime_is_never_blocked(self):
        self.assertIsNone(already_sent([run("2026-12-25T03:00:00Z")], datetime(2026, 12, 25, 4, tzinfo=timezone.utc)))

    def test_title_matches_workflow(self):
        wf = (Path(__file__).parent.parent / ".github/workflows/discord-report.yml").read_text("utf-8")
        self.assertIn("'정기'", wf.split("\non:")[0])
        self.assertTrue(TITLE.startswith("Discord TFT Tier Report (") and TITLE.endswith("(정기)"))


if __name__ == "__main__":
    unittest.main()
