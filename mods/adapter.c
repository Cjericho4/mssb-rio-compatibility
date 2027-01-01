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

#ifdef MSSB_LINEUP_H
#include "game/match_setup/pause_menu.h"
#include "game/character_stats.h"

extern CharacterStats inMemRoster[TEAMS_PER_GAME][PLAYERS_PER_TEAM];

static int mssb_read_lineup(MssbLineup *next, MssbPhase phase) {
    if (g_Stats.replayInd || !g_GameLogic.gameStartBannerShownInd ||
        g_GameLogic.freeFieldingPracticeInd || g_GameLogic.secondaryGameMode ||
        g_GameLogic.EventTriggers_EndOfGame || (unsigned)g_GameLogic.team0IsHome > 1)
        return 0;
    if (phase == MSSB_RESUMED) {
        if (pauseControl.screen != PAUSE_SCREEN_FIELDING_RESUME || !pauseControl.lineupChanged ||
            pauseControl.state != RESUME_LINEUP_STATE_DONE || !g_GameLogic.playersResetPending ||
            (g_GameLogic.gameStatus != GAME_STATUS_DEFAULT && g_GameLogic.gameStatus != GAME_STATUS_VS_SCREEN))
            return 0;
    } else if (g_GameLogic.gameStatus == GAME_STATUS_PAUSED) return 0;

    for (unsigned side = 0; side < 2; side++) {
        unsigned team = side ^ g_GameLogic.team0IsHome;
        unsigned captain = g_GameLogic.Team_CaptainRosterLoc[team];
        unsigned pitcher = g_GameLogic.battingOrderAndPositionMapping[side][0][0];
        unsigned slots = 0, positions = 0;
        if (pitcher >= 9 || captain >= 9) return 0;
        for (unsigned i = 0; i < 9; i++) {
            unsigned slot = g_GameLogic.battingOrderAndPositionMapping[side][i+1][0];
            unsigned pos = g_GameLogic.battingOrderAndPositionMapping[side][i+1][1];
            if (slot >= 9 || pos >= 9 || (slots & (1u << slot)) || (positions & (1u << pos)) ||
                (pos == 0 && slot != pitcher)) return 0;
            unsigned character = inMemRoster[team][slot].stats.CharID;
            if (character >= NUM_CHOOSABLE_CHARACTERS) return 0;
            slots |= 1u << slot;
            positions |= 1u << pos;
            next->players[side][slot] = (MssbPlayer){character, i, pos, slot == captain};
        }
    }
    return 1;
}
#endif
