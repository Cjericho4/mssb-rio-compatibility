#include "mssb_lineup.h"

typedef struct {
    MssbLineup current;
} ModState;

static void save(volatile ModState *state, const MssbLineup *lineup) {
    for (unsigned side = 0; side < 2; side++)
        for (unsigned slot = 0; slot < 9; slot++)
            state->current.players[side][slot] = lineup->players[side][slot];
}

MSSB_DEFENSE(save)
