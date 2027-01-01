#include "mssb_lineup.h"

typedef struct {
    MssbLineup current;
} ModState;

static void save(volatile ModState *state, const MssbLineup *lineup) {
    for (unsigned side = 0; side < 2; side++) {
        volatile MssbPlayer *rows = state->current.players[side];
        int initialized = rows[0].position != rows[1].position;
        for (unsigned slot = 0; slot < 9; slot++) {
            unsigned owner = slot;
            if (initialized) {
                for (unsigned n = 0; n < 9; n++) {
                    if (lineup->players[side][n].position == rows[slot].position) {
                        owner = n;
                        break;
                    }
                }
            }
            rows[slot] = lineup->players[side][owner];
        }
    }
}

MSSB_LINEUP(save)
