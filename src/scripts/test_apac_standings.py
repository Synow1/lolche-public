"""Official APAC data, including HTML-wrapped Flight chunks and unplayed finals."""
import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import apac_standings as apac


class StandingsTests(unittest.TestCase):
    def test_split_html(self):
        rows = [dict(player_id="p2", rank=2, player_name="B", player_region="KR", tier="eliminated",
                     segment_points=4, round_points={"1": 3, "2": 1}, is_eliminated=True, exit_kind=None),
                dict(player_id="p1", rank=1, player_name="A", player_region="JP", tier="direct_advance",
                     segment_points=15, round_points={"1": 8, "2": 7}, is_eliminated=False, exit_kind=None)]
        stream = json.dumps({"rows": rows, "checkmateWinnerId": None}, separators=(",", ":"))
        html = ''.join('<script>self.__next_f.push([1,' + json.dumps(s) + '])</script>'
                       for s in (stream[:123], stream[123:]))
        a, b = apac.parse(html)
        self.assertEqual([a["p"], b["p"]], [[1, 2], [6, 8]])
        self.assertEqual(a["adv"], "direct_advance")
        self.assertTrue(b["out"])
        self.assertEqual(apac.boards('/tpc1/standings/0 /tpc1/standings/1'), 2)

    def test_circuit_schedule(self):
        cup = dict(__typename='Tournament', id='1', slug='kda_cup_emea_19',
                   league=dict(slug='pro_circuit_emea'),
                   stages=[dict(id=str(i), name=n) for i, n in enumerate(['Day 1', 'Day 2', 'Finals'])])
        starts = [dict(__typename='CompeteEventScheduleItem', sport='tft', eventType='PRO_CIRCUIT',
                       esportsTournamentId='1', esportsStageId=str(i), date=f'2026-12-{18+i}T15:00:00Z')
                  for i in range(3)]
        tours = [dict(kind='tpc', region='EMEA', set=19, events=[
            dict(ct='1', sheet='abc', start='2026-12-19', end='2026-12-21')])]

        def parse(items):
            page = json.dumps([cup] + items, separators=(',', ':'))
            return apac.circuit_schedule(page, tours)

        self.assertEqual(parse(starts[::-1])['19/EMEA/1'][-1], '2026-12-21T00:00+09:00')
        self.assertFalse(parse(starts[:2]))
        self.assertFalse(parse(starts + [dict(starts[-1], date='2026-12-20T16:00:00Z')]))
        cup['league']['slug'] = 'pro_circuit_amer'
        self.assertFalse(parse(starts))

    @patch('apac_standings.urllib.request.urlopen', side_effect=TimeoutError)
    def test_schedule_failure_keeps_times(self, _):
        old = {'19/tpc1': ['2026-12-20T19:00+09:00']}
        self.assertEqual(apac.update_schedule([], old), old)

    def test_no_stale_points(self):
        points = {"S19|APAC": [{"pts": 98}], "S18|APAC": [{"pts": 98}]}
        apac.filter_points(points, [{"set": 19, "kind": "tpc", "region": "APAC",
                                     "events": [{"champion": "A"}]}], 19)
        self.assertEqual(list(points), ["S18|APAC"])

    def test_never_replace_newer_games(self):
        day = datetime.now(timezone(timedelta(hours=9))).date().isoformat()
        event = {"start": day, "end": day, "slug": "tpc1", "stages": []}
        data = {"tournaments": [{"region": "APAC", "kind": "tpc", "set": 19, "events": [event]}]}
        cache = {"19/tpc1": {"stages": [{"table": [{"g": 6}]}]}}
        with patch.object(apac, "collect", return_value=[{"table": [{"g": 5}]}]):
            apac.refresh(data, cache)
        self.assertEqual(cache["19/tpc1"]["stages"][0]["table"][0]["g"], 6)


if __name__ == "__main__":
    unittest.main()
