/* Synthetic fields for the standalone compiler tests. No game data. */
enum { GAME_STATUS_DEFAULT = 0, GAME_STATUS_PAUSED = 11, GAME_STATUS_VS_SCREEN = 22 };
extern struct {
    int team0IsHome;
    unsigned char gap[12];
    int fieldingTeamIsHome;
    unsigned char gap2[40];
    int battingOrderAndPositionMapping[2][10][2];
    unsigned char gap3[0xf4 - 0xdc];
    int Team_CaptainRosterLoc[2];
    unsigned char gap4[0x11e - 0xfc], gameStatus, gap5[2], secondaryGameMode;
    unsigned char gap6[5], EventTriggers_EndOfGame, gap7, gameStartBannerShownInd;
    unsigned char gap8, playersResetPending, gap9[0x14f - 0x12c], freeFieldingPracticeInd;
} g_GameLogic;
extern struct {
    unsigned char gap[54], replayInd;
} g_Stats;
extern struct {
    unsigned char gap[145], contactMadeInd;
} g_Batter;
extern struct {
    unsigned char gap[0x1b4c];
    int StaticRandomInt1, StaticRandomInt2;
    unsigned char gap2[16];
    short totalFramesAtPlay;
} g_Ball;
