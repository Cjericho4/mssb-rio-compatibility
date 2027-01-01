#include "mssb.h"

typedef struct {
    unsigned rng1, rng2, frames;
} ModState;

static void record(volatile ModState *state, MssbContact c) {
    state->rng1 = c.rng1;
    state->rng2 = c.rng2;
    state->frames = c.frames;
}

MSSB_CONTACT(record)
