#include "mssb.h"

typedef struct {
    unsigned live[2][9];
    unsigned replays[2][9];
} ModState;

static void count(volatile ModState *state, MssbPitch p) {
    if (p.replay)
        state->replays[p.side][p.pitcher]++;
    else
        state->live[p.side][p.pitcher]++;
}

MSSB_PITCH(count)
