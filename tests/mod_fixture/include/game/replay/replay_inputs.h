/* Synthetic fields for the standalone compiler tests. No game data. */
extern struct {
    unsigned char gap[16];
    int fieldingTeamIsHome;
    unsigned char gap2[40];
    int battingOrderAndPositionMapping[2][10][2];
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
