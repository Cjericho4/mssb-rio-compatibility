#ifndef MSSB_LINEUP_H
#define MSSB_LINEUP_H

#include "mssb.h"

typedef struct {
    unsigned char character, battingIndex, position, captain;
} MssbPlayer;

typedef struct {
    MssbPlayer players[2][9];
} MssbLineup;

typedef struct {
    unsigned revision, conflict;
    MssbLineup lineup;
} MssbRoster;

typedef enum { MSSB_READY = 1, MSSB_RESUMED = 2 } MssbPhase;
enum { MSSB_ASSIGNED = 1, MSSB_BATTING_MOVED = 2, MSSB_FIELD_MOVED = 4 };

typedef struct {
    unsigned side, slot, changes;
    MssbPhase phase;
    MssbPlayer before, after;
} MssbPlayerEvent;

static int mssb_read_lineup(MssbLineup *lineup, MssbPhase phase);

#define MSSB_LINEUP(handler) \
    void mssb_lineup(volatile ModState *state) { \
        MssbLineup next; \
        if (mssb_read_lineup(&next, MSSB_READY)) handler(state, &next); \
    }

#define MSSB_DEFENSE(handler) \
    void mssb_defense(volatile ModState *state) { \
        MssbLineup next; \
        if (mssb_read_lineup(&next, MSSB_RESUMED)) handler(state, &next); \
    }

/* Validate both clubs before publishing the first change from either club. */
static inline unsigned mssb_diff(volatile MssbRoster *roster, const MssbLineup *next) {
    if (roster->conflict) return 0;
    if (!roster->revision) return (1u << 18) - 1;
    unsigned mask = 0;
    for (unsigned side = 0; side < 2; side++) {
        for (unsigned slot = 0; slot < 9; slot++) {
            const volatile MssbPlayer *old = &roster->lineup.players[side][slot];
            const MssbPlayer *p = &next->players[side][slot];
            if (old->character != p->character || old->captain != p->captain) {
                roster->conflict = 1;
                return 0;
            }
            if (old->battingIndex != p->battingIndex || old->position != p->position)
                mask |= 1u << (side * 9 + slot);
        }
    }
    return mask;
}

static inline void mssb_update_players(volatile MssbRoster *r, MssbPhase phase, volatile void *state,
                                       void (*notify)(volatile void *, const MssbPlayerEvent *)) {
    MssbLineup next;
    if (!mssb_read_lineup(&next, phase)) return;
    if (!r->revision && phase != MSSB_READY) {
        r->conflict = 1;
        return;
    }
    unsigned mask = mssb_diff(r, &next);
    if (!mask) return;
    for (unsigned side = 0; side < 2; side++) {
        for (unsigned slot = 0; slot < 9; slot++) {
            if (!(mask & (1u << (side * 9 + slot)))) continue;
            MssbPlayer old = r->lineup.players[side][slot];
            MssbPlayer p = next.players[side][slot];
            unsigned changes = (old.battingIndex != p.battingIndex ? MSSB_BATTING_MOVED : 0) |
                               (old.position != p.position ? MSSB_FIELD_MOVED : 0);
            MssbPlayerEvent event = {side, slot, r->revision ? changes : MSSB_ASSIGNED, phase, old, p};
            notify(state, &event);
            r->lineup.players[side][slot] = p;
        }
    }
    r->revision++;
}

#define MSSB_PLAYERS(member, handler) \
    static void mssb_notify(volatile void *state, const MssbPlayerEvent *event) { \
        handler((volatile ModState *)state, event); \
    } \
    void mssb_lineup(volatile ModState *state) { \
        mssb_update_players(&state->member, MSSB_READY, state, mssb_notify); \
    } \
    void mssb_defense(volatile ModState *state) { \
        mssb_update_players(&state->member, MSSB_RESUMED, state, mssb_notify); \
    }

#endif
