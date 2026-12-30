#include "observer.h"
#include "game/replay/replay_inputs.h"

#include "main/team_management/roster_data.h"

typedef struct {
    ObsWord magic, version, generation, team0IsHome;
    ObsWord captains[2], characters[2][9];
} ObsLineup;
typedef char LineupSize[sizeof(ObsLineup) == 96 ? 1 : -1];
extern volatile ObsLineup mssbLineup;

static void lineup(void) {
    int home = g_GameLogic.team0IsHome;
    int side, slot;
    if ((unsigned)home > 1) return;
    mssbLineup.magic = 0;
    mssbLineup.version = 1;
    mssbLineup.generation = mssbTrace.generation + 1;
    mssbLineup.team0IsHome = home;
    for (side = 0; side < 2; ++side) {
        int team = side ^ home;
        mssbLineup.captains[side] = g_GameLogic.Team_CaptainRosterLoc[team];
        for (slot = 0; slot < 9; ++slot)
            mssbLineup.characters[side][slot] = inMemRoster[team][slot].stats.CharID;
    }
    mssbLineup.magic = 0x4D534C55;
}

void obsNewPitch(void) {
    if (!mssbTrace.active && g_GameLogic.gameStartBannerShownInd &&
        !g_GameLogic.freeFieldingPracticeInd && !g_Stats.replayInd &&
        !g_GameLogic.EventTriggers_EndOfGame) {
        lineup();
        obsBegin();
    }
}

void obsCheckEnd(void) {
    if (g_GameLogic.EventTriggers_EndOfGame && !g_Stats.replayInd) {
        obsExit();
    }
}
