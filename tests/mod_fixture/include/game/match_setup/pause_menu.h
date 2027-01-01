enum { PAUSE_SCREEN_FIELDING_RESUME = 3, RESUME_LINEUP_STATE_DONE = 3 };
extern struct {
    unsigned char pad[0x1d1], screen, state, gap[0x260 - 0x1d3], lineupChanged;
} pauseControl;
