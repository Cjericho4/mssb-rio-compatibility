#include "mssb.h"

typedef struct {
    unsigned pitches, lastContact, side, pitcher;
    unsigned contacts[2][9];
} ModState;

static void begin(volatile ModState *state, MssbPitch p) {
    if (p.replay) return;
    state->side = p.side;
    state->pitcher = p.pitcher;
    state->pitches++;
}

static void record(volatile ModState *state, MssbContact c) {
    (void)c;
    if (state->lastContact != state->pitches) {
        state->contacts[state->side][state->pitcher]++;
        state->lastContact = state->pitches;
    }
}

MSSB_PITCH(begin)
MSSB_CONTACT(record)
