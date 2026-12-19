"""실전 연구실 표본 검산. python3 scripts/test_lab.py"""
import base64
import json
import unittest
from collections import Counter

from build_lab import SITE, pack


class LabTests(unittest.TestCase):
    def test_pack(self):
        # 같은 이름의 변형 API와 미등록 소환물, 비활성 시너지, 개인정보가 섞인 입력.
        names = {"u": {"A_alt": ["가"]}, "i": {"X": "템"}, "t": {"T": ["특성"], "F": ["미활성"]}}
        team = [["A_alt", 2, 1, ["X", "X"]], ["summon", 1, 0, []]]
        match = {"b": [[4, 8, 5, team, [["T", 1, 3], ["F", 0, 1]], "이름#태그", 35, 50]]}
        indexes = [{"가": 1}, {"템": 3}, {"특성": 4, "미활성": 5}]
        missing = Counter()
        self.assertEqual(pack(match, {"names": names}, indexes, missing),
                         bytes([4, 8, 1, 1, 2, 2, 3, 3, 1, 4]))
        self.assertEqual(missing, {"summon": 1})

    def test_site(self):
        data = json.loads((SITE / "lab.json").read_text())
        db = json.loads((SITE / "db.json").read_text())
        self.assertEqual(set(data), {"patch", "src", "units", "items", "traits", "boards", "tiers"})
        # 이번 패치 표본이 없으면 지난 패치로 대신하되, 보드가 비면 안 된다 (2026-12-16 19.2 첫날 0판)
        self.assertGreater(len(data["boards"]), 1000)
        self.assertEqual(data["patch"], db["patch"])
        self.assertEqual(set(data["units"]), set(db["units"]))
        self.assertEqual(set(data["items"]), set(db["info"]["i"]))
        self.assertEqual(set(data["traits"]), set(db["info"]["t"]))
        raw = iter(base64.b64decode(data["boards"], validate=True))
        tiers = base64.b64decode(data["tiers"], validate=True)
        count = 0
        for place in raw:
            count += 1
            self.assertIn(place, range(1, 9))
            self.assertGreater(next(raw), 0)
            size = next(raw)
            self.assertGreater(size, 0)
            for _ in range(size):
                self.assertLess(next(raw), len(data["units"]))
                self.assertIn(next(raw), range(1, 10))
                for _ in range(next(raw)):
                    self.assertLess(next(raw), len(data["items"]))
            for _ in range(next(raw)):
                self.assertLess(next(raw), len(data["traits"]))
        self.assertEqual(len(tiers), count)
        self.assertTrue(all(t in range(10) or t == 255 for t in tiers))
        self.assertLessEqual(count, 80000)
        print(data["patch"], count, "boards")


if __name__ == "__main__":
    unittest.main()
