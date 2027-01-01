#include "mssb.h"
#include "game/replay/replay_inputs.h"

_Static_assert(sizeof(ModState) > 0 && _Alignof(ModState) <= 4, "Use a nonempty word-aligned ModState");
unsigned char mssb_state_size[sizeof(ModState)];

static inline int mssb_read_pitch(MssbPitch *pitch) {
    unsigned side = g_GameLogic.fieldingTeamIsHome;
    if (side >= 2) return 0;
    unsigned slot = g_GameLogic.battingOrderAndPositionMapping[side][0][0];
    if (slot >= 9) return 0;
    *pitch = (MssbPitch){side, slot, g_Stats.replayInd != 0};
    return 1;
}

static inline int mssb_read_contact(MssbContact *contact) {
    if (!g_Batter.contactMadeInd || g_Stats.replayInd) return 0;
    *contact = (MssbContact){(unsigned short)g_Ball.StaticRandomInt1,
                             (unsigned short)g_Ball.StaticRandomInt2,
                             (unsigned short)g_Ball.totalFramesAtPlay};
    return 1;
}
