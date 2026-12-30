#include "observer.h"
#include "game/match_setup/pause_menu.h"
#include "game/match_setup/roster_init.h"
#include "main/team_management/team_management.h"
#include "game/replay/replay_inputs.h"
#include "game/match_setup/gameplay_tables.h"
#include "main/team_management/roster_data.h"

LineUpInfo lineUpInfoStruct[2][9];
PauseControl pauseControl;
void pauseMenu_applyFieldingPositions(void);
InMemPitcherType g_Pitcher;
InMemBallType g_Ball;
InMemBatterType g_Batter;
GameControlsStruct g_GameLogic;
g_Stats_s g_Stats;
GameScoresControlsStruct g_Scores;
StatisticsPitcher PitcherStats_P1_P2[2][9];
CharacterStats inMemRoster[2][9];
s16 hittableFrameInd[VIDEO_RATES][2][FRAME_COUNT_HIT_WINDOW];
BatNearFarReach batContactRange[2];

void incrementPitchCount(void);
void calculateIfHitBall(void);
#ifdef CONTROL
void _prolog(void) {}
void _epilog(void) {}
#else
void _prolog(void) { obsBegin(); }
void _epilog(void) { obsExit(); }
#endif
void _unresolved(void) {}

/* A permutation keeps batting rows, defensive positions and roster IDs independent. */
void setup(int side, int p1Home, int pitcher, int reorder) {
    int i, t;
    int team = side ^ p1Home;
    g_GameLogic.team0IsHome = p1Home;
    g_GameLogic.fieldingTeamIsHome = side;
    g_GameLogic.teamFielding = team;
    g_GameLogic.teamBatting = 1-team;
    g_GameLogic.battingTeamIsHome = 1-side;
    for (t=0; t<2; ++t) {
        for (i=0; i<9; ++i) {
            lineUpInfoStruct[t][i].rosterSlot = i;
            lineUpInfoStruct[t][i].battingOrder = i;
            lineUpInfoStruct[t][i].fieldingPosition = i;
        }
    }
    for (i=0; i<9; ++i) {
        int slot = reorder && (i==0 || i==2) ? 2-i : i;
        int pos = slot == 0 || slot == 2 ? (slot == pitcher ? 0 : 2) : slot;
        lineUpInfoStruct[team][slot].battingOrder = i;
        lineUpInfoStruct[team][slot].fieldingPosition = pos;
        inMemRoster[team][slot].stats.CharID = slot == 0 || slot == 2 ? 2 : slot+3;
    }
    initRosterForMatch();
    g_Batter.rosterID = 7;
    g_Pitcher.rosterID = pitcher;
    g_Pitcher.charID = inMemRoster[team][pitcher].stats.CharID;
    g_GameLogic.EventTriggers_EndOfGame = 0;
    g_Stats.replayInd = 0;
}

void swapPitcher(void) {
    int i;
    for (i=0; i<9; ++i) pauseControl.fieldingPositions[i] = i;
    pauseMenu_applyFieldingPositions();
    g_Pitcher.rosterID = g_GameLogic.battingOrderAndPositionMapping[g_GameLogic.fieldingTeamIsHome][0][0];
    g_Pitcher.charID = inMemRoster[g_GameLogic.teamFielding][g_Pitcher.rosterID].stats.CharID;
}

void setReplay(int flag) { g_Stats.replayInd = flag; }
void score(int away, int home, int end) {
    g_Scores.scores[0].total = away;
    g_Scores.scores[1].total = home;
    g_GameLogic.EventTriggers_EndOfGame = end;
}

void swing(int cross, int rand1, int rand2, int frames) {
    g_Batter.isBunting = 0;
    g_Batter.contactMadeInd = 0;
    g_Batter.hitGeneralType = BAT_CONTACT_TYPE_SLAP;
    g_Batter.framesSinceStartOfSwing = 3;
    hittableFrameInd[0][0][3] = 1;
    batContactRange[0].near = -1.0f;
    batContactRange[0].far = 1.0f;
    g_Ball.ballPosition.z = cross ? -1.0f : 1.0f;
    g_Ball.pastCoordinates[0].z = 1.0f;
    g_Ball.pastCoordinates[2].z = 3.0f;
    g_Ball.StaticRandomInt1 = rand1;
    g_Ball.StaticRandomInt2 = rand2;
    g_Ball.totalFramesAtPlay = frames;
    calculateIfHitBall();
}

unsigned int count(int team, int slot) { return PitcherStats_P1_P2[team][slot].pitchesThrown; }
unsigned int didHit(void) { return g_Batter.contactMadeInd; }
unsigned int character(void) { return g_Pitcher.charID; }
