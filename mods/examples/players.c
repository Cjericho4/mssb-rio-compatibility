#include "mssb_lineup.h"

typedef struct {
    MssbRoster roster;
    unsigned assignments, battingMoves, fieldMoves, resumes;
    unsigned pitches[2][9];
} ModState;

static void changed(volatile ModState *state, const MssbPlayerEvent *event) {
    unsigned bit = 1u << (9 * event->side + event->slot);
    if (event->changes & MSSB_ASSIGNED) state->assignments++;
    if (event->changes & MSSB_BATTING_MOVED) state->battingMoves |= bit;
    if (event->changes & MSSB_FIELD_MOVED) state->fieldMoves |= bit;
    if (event->phase == MSSB_RESUMED) state->resumes++;
}

static void pitch(volatile ModState *state, MssbPitch p) {
    if (p.replay || !state->roster.revision || state->roster.conflict) return;
    if (state->roster.lineup.players[p.side][p.pitcher].position != 0) {
        state->roster.conflict = 1;
        return;
    }
    state->pitches[p.side][p.pitcher]++;
}

MSSB_PLAYERS(roster, changed)
MSSB_PITCH(pitch)
