import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from player_events import POSITIONS, Matchup


class IdentityTest(unittest.TestCase):
    def setUp(self):
        self.game = "abcd"
        self.lineup = {
            "format": "mssb-stock-lineup-v1",
            "confirmed": True,
            "bookId": "season",
            "gameId": "fixture",
            "startGameId": "ace",
        }
        self.raw = {
            "GameID": self.game,
            "Event Num": "0a",
            "Inning": 1,
            "Half Inning": 0,
            "Outs": 0,
            "Balls": 0,
            "Strikes": 0,
            "Away Score": 0,
            "Home Score": 0,
            "Batter Roster Loc": 0,
            "Pitcher Roster Loc": 0,
        }
        self.board = {
            "game_over": False,
            "cbRioRunnerOn1": False,
            "cbRioRunnerOn2": False,
            "cbRioRunnerOn3": False,
            "game_id": str(int(self.game, 16)),
            "inning": 1,
            "half_inning": "Top",
            "outs": 0,
            "balls": 0,
            "strikes": 0,
            "score_left": 0,
            "score_right": 0,
            "batter_roster_index": 0,
            "pitcher_roster_index": 0,
        }
        for team in ["home", "away"]:
            players = []
            for i in range(9):
                players.append(
                    {
                        "playerId": f"{team}-{i}",
                        "captain": i == 0,
                        "fieldingPosition": i,
                        "sourceCharId": 2,
                    }
                )
                self.raw[f"{team.title()} Roster {i}"] = {
                    "RosterID": i,
                    "Captain": int(i == 0),
                    "Fielding Position": i,
                    "CharID": 2,
                }
            self.lineup[team] = {"teamId": team, "players": players}
        self.packed = bytes(b for side in range(2) for i in range(9) for b in (2, i, i, int(i == 0)))

    def bind(self):
        return Matchup.from_lineup(
            self.lineup, book_id="season", scheduled_game="fixture", start_id="ace", live_game=self.game
        )

    def test_trade_cannot_rewrite_the_previous_game(self):
        before = self.bind()
        a, b = (self.lineup[side]["players"][2] for side in ("away", "home"))
        a["playerId"], b["playerId"] = b["playerId"], a["playerId"]
        after = Matchup.from_lineup(
            dict(self.lineup, gameId="later", startGameId="def"),
            book_id="season",
            scheduled_game="later",
            start_id="def",
            live_game="abc1",
        )
        self.assertEqual(before.slots[2].player_id, after.slots[11].player_id)
        self.assertNotEqual(before.slots[2].team_id, after.slots[11].team_id)
        with self.assertRaises(ValueError):
            after.snapshot(self.game, self.packed, opening=True)

    def test_native_duplicate_order_and_defense(self):
        game = self.bind()
        start = game.snapshot(self.game, self.packed, opening=True)
        payload = bytearray(self.packed)
        payload[1], payload[9] = 2, 0
        payload[2], payload[10] = 2, 0
        later = game.snapshot(self.game, bytes(payload), opening=False)
        self.assertEqual(start[0].player, later[0].player)
        self.assertEqual(later[0][1:], (2, 2))
        self.assertEqual(later[2].player.player_id, "away-2")
        with self.assertRaises(ValueError):
            game.snapshot(self.game, bytes(payload), opening=True)
        payload[1] = 0
        with self.assertRaises(ValueError):
            game.snapshot(self.game, bytes(payload), opening=False)

    def test_stale_and_duplicate_bindings(self):
        for key, value in [
            ("confirmed", False),
            ("bookId", "other"),
            ("gameId", "other"),
            ("startGameId", "old"),
        ]:
            old = self.lineup[key]
            self.lineup[key] = value
            with self.assertRaises(ValueError):
                self.bind()
            self.lineup[key] = old
        self.lineup["away"]["players"][2]["playerId"] = "home-2"
        with self.assertRaises(ValueError):
            self.bind()

    def test_two_identical_pitchers_and_stale_diamond(self):
        game = self.bind()
        self.assertEqual(game.roles(self.raw, self.board).pitcher.player_id, "home-0")
        self.raw.update({"Event Num": "2a", "Pitcher Roster Loc": 2})
        self.board["pitcher_roster_index"] = 2
        with self.assertRaisesRegex(ValueError, "disagree"):
            game.roles(self.raw, self.board)
        self.raw["Home Roster 0"]["Fielding Position"] = 2
        self.raw["Home Roster 2"]["Fielding Position"] = 0
        self.assertEqual(game.roles(self.raw, self.board).pitcher.player_id, "home-2")
        for field, value in (
            ("game_id", "9"),
            ("pitcher_roster_index", 0),
            ("half_inning", "Bottom"),
            ("outs", 2),
        ):
            with self.assertRaises(ValueError):
                game.roles(self.raw, {**self.board, field: value})
        broken = copy.deepcopy(self.raw)
        broken["Away Roster 4"]["Player ID"] = "away-3"
        with self.assertRaisesRegex(ValueError, "player ID"):
            game.roles(broken, self.board)

    def test_two_runners_with_the_same_character(self):
        game = self.bind()
        for base, slot in ((1, 2), (3, 0)):
            self.raw[f"Runner {base}B"] = {
                "Runner Initial Base": base,
                "Runner Roster Loc": slot,
                "Runner Char Id": 2,
            }
            self.board[f"cbRioRunnerOn{base}"] = True
        self.raw["Batter Roster Loc"] = self.board["batter_roster_index"] = 3
        roles = game.roles(self.raw, self.board)
        self.assertFalse(roles.board_has_runner_slots)
        self.assertEqual([p and p.player_id for p in roles.runners], ["away-2", None, "away-0"])
        self.assertEqual(roles.batter.player_id, "away-3")
        self.assertEqual(len(set(roles.defense)), 9)
        for base, slot in enumerate((2, -1, 0), 1):
            self.board[f"runner{base}_roster_index"] = slot
        self.assertTrue(game.roles(self.raw, self.board).board_has_runner_slots)
        self.board["runner1_roster_index"] = 0
        with self.assertRaisesRegex(ValueError, "runner slot"):
            game.roles(self.raw, self.board)
        self.raw["Runner 1B"]["Runner Roster Loc"] = 0
        with self.assertRaisesRegex(ValueError, "two bases"):
            game.roles(self.raw, self.board)

    def test_reject_mixed_rio_files_and_stale_board(self):
        decoded = copy.deepcopy(self.raw)
        for side in ("Home", "Away"):
            for i, pos in enumerate(POSITIONS):
                row = decoded[f"{side} Roster {i}"]
                row.update({"CharID": "DK", "Fielding Position": pos})
        board = dict(
            self.board,
            batter="DK",
            pitcher="DK",
            field=dict.fromkeys(POSITIONS, "DK"),
            runner1Name="",
            runner2Name="",
            runner3Name="",
        )
        game = self.bind()
        self.assertEqual(game.roles(self.raw, board, decoded=decoded).pitcher.player_id, "home-0")
        board["field"]["SS"] = "Other"
        with self.assertRaisesRegex(ValueError, "board field differs"):
            game.roles(self.raw, board, decoded=decoded)
        decoded["Event Num"] = "1a"
        with self.assertRaisesRegex(ValueError, "different decoded event"):
            game.roles(self.raw, board, decoded=decoded)
