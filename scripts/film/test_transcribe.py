"""python -m unittest discover scripts/film"""

import unittest

from transcribe import clock, merge, split_requests, track_problem


class Transcript(unittest.TestCase):
    def test_clock(self):
        self.assertEqual(clock(0), "00:00:00")
        self.assertEqual(clock(2476.9), "00:41:16")
        self.assertEqual(clock(7322), "02:02:02")

    def test_requests_land_after_the_line_they_are_about(self):
        film = [(10.0, "He gave them the slip."), (20.5, "Where is he?")]
        me = [(13.2, "Parrot, save slip."), (20.1, "Parrot, save he.")]
        self.assertEqual(
            merge(film, me),
            "[00:00:10] FILM: He gave them the slip.\n"
            "[00:00:13] ME: Parrot, save slip.\n"
            "[00:00:20] FILM: Where is he?\n"
            "[00:00:20] ME: Parrot, save he.\n",
        )

    def test_requests_far_apart_become_separate_lines(self):
        words = [(45.8, 46.2, " let's"), (46.2, 46.5, " save"), (48.2, 49.0, " slip,"), (175.0, 175.5, " save"), (175.5, 176, " ruse.")]
        self.assertEqual(split_requests(words), [(45.8, "let's save slip,"), (175.0, "save ruse.")])
        self.assertEqual(split_requests([]), [])

    def test_a_recording_set_up_wrong_is_named(self):
        self.assertIn("one audio track", track_problem(1, 1, 0))
        self.assertIn("Track 1", track_problem(2, 0, 1))
        self.assertIn("Track 2", track_problem(2, 1, 0))
        self.assertIsNone(track_problem(2, 0.5, 0.5))


if __name__ == "__main__":
    unittest.main()
