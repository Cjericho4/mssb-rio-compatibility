"""Resolve observed game slots against one trusted, frozen matchup. No file or network I/O."""

from __future__ import annotations

from dataclasses import dataclass
from typing import NamedTuple

SIDES = ("away", "home")
POSITIONS = ("P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def identifier(value):
    require(
        isinstance(value, str) and value and value.strip() == value and value.isprintable(),
        "missing or invalid identifier",
    )
    return value


def index(value, limit=9):
    require(type(value) is int and 0 <= value < limit, "invalid slot or field")
    return value


class Player(NamedTuple):
    team_id: str
    player_id: str
    character: int
    captain: bool
    starting_position: int


class Placement(NamedTuple):
    player: Player
    batting_index: int
    position: int


class PitchRoles(NamedTuple):
    batter: Player
    defense: tuple[Player, ...]
    runners: tuple[Player | None, ...]
    board_has_runner_slots: bool

    @property
    def pitcher(self):
        return self.defense[0]


@dataclass(frozen=True)
class Matchup:
    game: str
    slots: tuple[Player, ...]

    def __post_init__(self):
        identifier(self.game)
        require(all(c in "0123456789abcdefABCDEF" for c in self.game), "expected a hexadecimal game ID")
        require(type(self.slots) is tuple and len(self.slots) == 18, "expected two complete teams")
        require(len({identifier(p.player_id) for p in self.slots}) == 18, "duplicate player ID")
        for start in (0, 9):
            club = self.slots[start : start + 9]
            require(len({identifier(p.team_id) for p in club}) == 1, "inconsistent team")
            require(
                {index(p.starting_position) for p in club} == set(range(9)), "invalid starting field"
            )
            require(
                all(type(p.captain) is bool for p in club) and sum(p.captain for p in club) == 1,
                "invalid captain",
            )
            for player in club:
                index(player.character, 54)
        require(self.slots[0].team_id != self.slots[9].team_id, "same club on both sides")

    @classmethod
    def from_lineup(cls, confirmed, *, book_id, scheduled_game, start_id, live_game):
        """Use a lineup already checked and locked by the league manager."""
        require(
            confirmed.get("format") == "mssb-stock-lineup-v1" and confirmed.get("confirmed") is True,
            "use a confirmed stock lineup",
        )
        for key, expected in (
            ("bookId", book_id),
            ("gameId", scheduled_game),
            ("startGameId", start_id),
        ):
            require(confirmed.get(key) == identifier(expected), "wrong matchup or stale start")
        slots = []
        for side in SIDES:
            club = confirmed[side]
            require(len(club["players"]) == 9, "expected nine starters per team")
            for p in club["players"]:
                slots.append(
                    Player(
                        club["teamId"],
                        p["playerId"],
                        p["sourceCharId"],
                        p["captain"],
                        p["fieldingPosition"],
                    )
                )
        return cls(live_game, tuple(slots))

    def snapshot(self, game, packed, *, opening):
        """Read a complete 72-byte MssbLineup after a callback has returned."""
        require(game == self.game, "different game")
        require(type(opening) is bool, "specify the observation phase")
        require(isinstance(packed, bytes) and len(packed) == 72, "expected one packed lineup")
        result = []
        for i, player in enumerate(self.slots):
            char, bat, pos, captain = packed[4 * i : 4 * i + 4]
            require((char, captain) == (player.character, player.captain), "identity conflict")
            require(not opening or pos == player.starting_position, "opening field differs")
            result.append(Placement(player, index(bat), index(pos)))
        for side in (result[:9], result[9:]):
            require(
                len({p.batting_index for p in side}) == len({p.position for p in side}) == 9,
                "incomplete batting or field map",
            )
        return tuple(result)

    def roles(self, raw, board, *, decoded=None):
        """Cross-check one raw Rio pitch start and the corresponding PRSH score state."""
        require(
            raw["GameID"] == self.game and board["game_id"] == str(int(self.game, 16)), "different game"
        )
        event = raw["Event Num"]
        require(event.endswith("a") and event[:-1].isdecimal(), "expected a pitch start")
        require(board.get("game_over") is False, "board is not live")
        half = index(raw["Half Inning"], 2)
        pitcher = index(raw["Pitcher Roster Loc"])
        require(board["half_inning"] == ("Top", "Bottom")[half], "wrong half inning")
        for live, shown in (
            ("Inning", "inning"),
            ("Outs", "outs"),
            ("Balls", "balls"),
            ("Strikes", "strikes"),
            ("Away Score", "score_left"),
            ("Home Score", "score_right"),
            ("Batter Roster Loc", "batter_roster_index"),
            ("Pitcher Roster Loc", "pitcher_roster_index"),
        ):
            require(type(board[shown]) is int and raw[live] == board[shown], "board differs from pitch")
        positions = []
        for i, player in enumerate(self.slots):
            row = raw[f"{SIDES[i // 9].title()} Roster {i % 9}"]
            require(
                index(row["RosterID"]) == i % 9
                and index(row["CharID"], 54) == player.character
                and index(row["Captain"], 2) == player.captain,
                "identity conflict",
            )
            if "Player ID" in row:
                require(row["Player ID"] == player.player_id, "player ID differs")
            pos = index(row["Fielding Position"])
            if event == "0a":
                require(pos == player.starting_position, "opening field differs")
            positions.append(pos)
        require(len(set(positions[:9])) == len(set(positions[9:])) == 9, "incomplete field map")
        active = (1 - half) * 9 + pitcher
        require(positions[active] == 0, "pitcher and diamond disagree")
        batting = self.slots[half * 9 : half * 9 + 9]
        fielding = self.slots[(1 - half) * 9 : (2 - half) * 9]
        defense = tuple(
            fielding[i] for i in sorted(range(9), key=lambda s: positions[(1 - half) * 9 + s])
        )
        batter = index(raw["Batter Roster Loc"])
        seen = {batter}
        runners = []
        fields = [f"runner{base}_roster_index" for base in range(1, 4)]
        count = sum(field in board for field in fields)
        require(count in (0, 3), "incomplete runner fields")
        for base, field in enumerate(fields, 1):
            key = f"Runner {base}B"
            runner = raw.get(key)
            require(
                type(board[f"cbRioRunnerOn{base}"]) is bool
                and board[f"cbRioRunnerOn{base}"] == (key in raw),
                "base occupancy differs",
            )
            slot = -1
            if key in raw:
                require(isinstance(runner, dict), "missing runner")
                slot = index(runner["Runner Roster Loc"])
                require(slot not in seen, "same player on two bases or at bat")
                require(
                    index(runner["Runner Initial Base"], 4) == base
                    and index(runner["Runner Char Id"], 54) == batting[slot].character,
                    "runner differs from roster",
                )
                seen.add(slot)
            if count:
                require(type(board[field]) is int and board[field] == slot, "runner slot differs")
            runners.append(batting[slot] if slot >= 0 else None)
        roles = PitchRoles(batting[batter], defense, tuple(runners), bool(count))
        if decoded is not None:
            self._check_display(event, decoded, board, roles, positions)
        return roles

    def _check_display(self, event, decoded, board, roles, positions):
        require(
            decoded["Event Num"] == event and decoded["GameID"] == self.game, "different decoded event"
        )
        labels = {}
        for i, player in enumerate(self.slots):
            row = decoded[f"{SIDES[i // 9].title()} Roster {i % 9}"]
            require(
                index(row["RosterID"]) == i % 9
                and row["Fielding Position"] == POSITIONS[positions[i]]
                and index(row["Captain"], 2) == player.captain,
                "decoded field differs",
            )
            if "Player ID" in row:
                require(row["Player ID"] == player.player_id, "decoded player ID differs")
            labels[player] = identifier(row["CharID"])
        require(
            board["batter"] == labels[roles.batter] and board["pitcher"] == labels[roles.pitcher],
            "board player differs",
        )
        require(
            board["field"] == {position: labels[p] for position, p in zip(POSITIONS, roles.defense)},
            "board field differs",
        )
        for i, p in enumerate(roles.runners, 1):
            require(board[f"runner{i}Name"] == (labels[p] if p else ""), "board runner differs")
