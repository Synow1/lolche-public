import base64
import struct
import unittest

from synth_bar_race_audio import encoded_sounds, plan_audio, sound_bank


def score(*rows):
    events = [dict(t=t, pid=pid, tier=tier, score=lp, g=i, pl=pl)
              for i, (t, pid, tier, lp, pl) in enumerate(rows)]
    return plan_audio(dict(duration=3, hold=2, time_map=[[0, 0], [3, 3000]],
                           players=[dict(name="A"), dict(name="B")], events=events))


class RaceAudioTest(unittest.TestCase):
    def test_preview_pcm_matches_offline_audio(self):
        preview = encoded_sounds()["pcm"]
        self.assertEqual(set(preview), {"lift", "rest", "pass", "join", "tierup", "end"})
        for name, samples in sound_bank().items():
            self.assertGreater(max(samples), 0)
            self.assertEqual(base64.b64decode(preview[name]), struct.pack(f"<{len(samples)}h", *samples))

    def test_same_sound_across_tiers_and_top_two(self):
        def run(start, end, place):
            return score((0, 0, start, 350, 2), (500, 0, start, 390, place),
                         (1000, 0, end, 420, 3))
        self.assertEqual(run("IRON", "BRONZE", 1), run("MASTER", "GRANDMASTER", 2))

    def test_close_passes_use_last_crossing(self):
        notes = score((0, 0, "GOLD", 50, 1), (300, 1, "GOLD", 35, 2),
                      (900, 0, "GOLD", 55, 4), (1000, 1, "GOLD", 60, 3),
                      (1100, 0, "GOLD", 75, 3), (1180, 0, "GOLD", 80, 4))
        self.assertEqual([round(n["time"], 3) for n in notes if n["kind"] == "pass"], [1.1])
        self.assertEqual([round(n["time"], 3) for n in notes if n["kind"] == "tick"], [0.9])

    def test_promotion_has_space_before_ending(self):
        notes = score((0, 0, "GOLD", 390, 3), (2999, 0, "PLATINUM", 410, 2))
        ending = next(n for n in notes if n["kind"] == "end")
        self.assertGreaterEqual(ending["time"] - 2.999, 0.4)


if __name__ == "__main__":
    unittest.main()
