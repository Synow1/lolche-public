"""디스코드 패치 카드 분류와 페이지 검사. python3 scripts/test_discord_patch.py"""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import discord_patch_report as report
from discord_patch_report import infer_line_dir, paginate_payload, parse_live_patch_content, patch_brief, post_discord_report


def item(name, direction):
    return {"name": name, "dir": direction, "lines": [{"text": name, "dir": direction}]}


class PatchCardTests(unittest.TestCase):
    def test_only_live_versions_are_selected(self):
        versions = ["19.3 PBE", "19.3", "19.2c", "19.2b", "19.2"]
        with patch.object(report, "get_json", return_value={"patchNotes": [
                {"patchVersion": version} for version in versions]}):
            self.assertEqual([row["patchVersion"] for row in report.fetch_live_patch_list()], versions[1:])

    def test_automatic_check_ignores_pbe_and_detects_live(self):
        with patch.object(report, "fetch_latest_pbe_lookup") as pbe, \
             patch.object(report, "load_icon_registry", return_value={}), \
             patch.object(report, "load_state", return_value={"last_live_id": 592}), \
             patch.object(report, "fetch_live_patch_list") as notes, \
             patch.object(report, "fetch_live_patch_detail", return_value={"content": {}}), \
             patch.object(report, "build_live_patch_payload", return_value={"title":"live", "sections":[{}]}), \
             patch("sys.argv", ["report", "--mode", "auto", "--check-only", "--no-save"]):
            for tid, version, code in [(592, "19.2b", 10), (593, "19.2c", 0), (594, "19.3", 0)]:
                notes.return_value = [{"id": tid, "patchVersion": version}]
                with self.assertRaises(SystemExit) as result:
                    report.main()
                self.assertEqual(result.exception.code, code)
            pbe.assert_not_called()

    def test_live_192_headline_has_matching_nerf_rows(self):
        changes = {
            "애쉬": ["적중 시 효과 계수: 60% → 45%"],
            "그레이브즈": ["적중 시 효과 계수: 60% → 40%"],
            "케일": ["스킬 지속시간: 4초 → 4.5초"],
            "징크스": ["미사일당 피해량: 공격력 43/65 → 공격력 45/68"],
            "클래식": ["(4) 구간 클래식 체력 회복량: 10% → 8%", "(6) 구간 피해 증폭: 35% → 38%"],
        }
        items = [{"name": name, "lines": [{"text": t, "dir": infer_line_dir(t)} for t in lines]}
                 for name, lines in changes.items()]
        brief = patch_brief({"kind": "live", "badge": "본섭 패치", "title": "TFT 19.2 패치 노트",
                             "sections": [{"title": "변경", "items": items}]})
        self.assertLessEqual(len(brief["rows"]), 5)
        for name, value in (("애쉬", "60% → 45%"), ("그레이브즈", "60% → 40%")):
            self.assertIn(name, brief["headline"])
            row, = [r for r in brief["rows"] if r["name"] == name]
            self.assertEqual(row["group"], "nerf")
            self.assertIn(value, row["text"])

    def test_short_brief_keeps_both_sides(self):
        rows = [item("대상" + str(i), "buff") for i in range(8)]
        rows.append(item("하향 대상", "nerf"))
        for row in rows:
            row["lines"][0]["text"] = "체력 100 → 90" if row["dir"] == "nerf" else "체력 100 → 110"
        rows.append({"name": "혼합 대상", "dir": "adjust", "lines": [
            {"text": "체력 500 → 600", "dir": "buff"}, {"text": "피해 60 → 50", "dir": "nerf"}]})
        brief = patch_brief({"kind": "live", "badge": "추가 패치", "title": "TFT 19.2 패치 노트",
                             "sections": [{"title": "챔피언", "items": rows}]})
        self.assertEqual(len(brief["rows"]), 5)
        for subject in brief["headline"].split(" · "):
            self.assertIn(subject.rsplit(" ", 1)[0], [r["name"] for r in brief["rows"]])
        self.assertEqual([r["group"] for r in brief["rows"]], ["buff"] * 3 + ["nerf", "adjust"])
        self.assertIn("500 → 600", brief["rows"][-1]["text"])
        self.assertIn("60 → 50", brief["rows"][-1]["text"])

    def test_pbe_fragment_is_not_a_prediction(self):
        brief = patch_brief({"kind": "pbe", "sections": [{"title": "챔피언", "items": [
            item("카서스", "neutral"), item("로크", "adjust")]}]})
        self.assertIn("수치 비교 불가", brief["headline"])
        self.assertEqual(brief["rows"][0]["text"], "카서스 · 로크")

    @patch("discord_patch_report.urllib.request.urlopen")
    def test_one_webhook_request(self, send):
        with TemporaryDirectory() as tmp:
            files = [Path(tmp) / "brief.png", Path(tmp) / "details.pdf"]
            for path in files:
                path.write_bytes(b"sample")
            post_discord_report("https://example.invalid/test", files)
        send.assert_called_once()
        body = send.call_args.args[0].data
        self.assertEqual(body.count(b'name="files['), 2)
        self.assertIn(b"image/png", body)
        self.assertIn(b"application/pdf", body)

    def test_live_mixed(self):
        content = {
            "증강": {"descs": ["프리즘 퀘스트", "K/DA 프리즘 투어+",
                              "- 이제 소형 챔피언 복제기를 제공하지 않습니다.", "- 무료 새로고침: 6 → 8"]},
            "소규모 변경 사항": {"descs": ["문장 및 왕관 증강", "재즈 왕관", "- 획득 챔피언: A → B",
                                     "4단계 3성 유닛", "가렌", "- 피해량: 2,800 → 1,500"]},
        }
        sections = parse_live_patch_content(content, {"all_names": []})
        page, = paginate_payload({"sections": sections})
        nerfs, changes = page["sections"]
        self.assertEqual(nerfs["group"], "nerf")
        self.assertIn("3성", nerfs["items"][0]["lines"][0]["text"])
        self.assertEqual(changes["title"], "증강")
        self.assertEqual([it["name"] for it in changes["items"]], ["K/DA 프리즘 투어+", "재즈 왕관"])
        self.assertEqual(changes["group"], "adjust")
        self.assertEqual(infer_line_dir("골드 확률: 0~18% → 0~24%"), "buff")

    def test_direction_order_and_page_index(self):
        items = [item(str(i), ("nerf", "neutral", "buff")[i % 3]) for i in range(90)]
        fixes = {"title": "버그 수정", "compact": True, "items": [item("수정", "fix")], "extra_count": 3}
        pages = paginate_payload({"sections": [fixes, {"title": "챔피언", "items": items}]})
        index = pages[0]["group_index"]
        self.assertEqual(index["fix"]["count"], 4)
        self.assertLess(index["buff"]["last"], index["nerf"]["first"])
        self.assertLess(index["nerf"]["last"], index["adjust"]["first"])
        sections = [s for page in pages for s in page["sections"]]
        self.assertEqual(sections[-1], fixes)
        self.assertCountEqual([it["name"] for sec in sections[:-1] for it in sec["items"]], [it["name"] for it in items])
        for page in pages:
            self.assertEqual(page["group_index"], index)
            for sec in page["sections"]:
                group = index[sec.get("group", "fix")]
                self.assertTrue(group["first"] <= page["page"] <= group["last"])

    def test_short_pbe(self):
        page, = paginate_payload({"kind": "pbe", "sections": [
            {"title": "신규·삭제", "items": [item("신규", "buff")]},
            {"title": "시너지", "items": [item("하", "nerf"), item("상", "buff")]},
            {"title": "챔피언", "items": [item("상2", "buff")]},
        ]})
        self.assertEqual([s["group"] for s in page["sections"]], ["buff", "buff", "nerf", "roster"])
        self.assertEqual(page["sections"][0]["title"], "챔피언")
        self.assertEqual(page["group_index"]["buff"]["count"], 2)
        self.assertEqual(paginate_payload({"sections": []}), [])


if __name__ == "__main__":
    unittest.main()
