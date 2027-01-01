enum { TEAMS_PER_GAME = 2, PLAYERS_PER_TEAM = 9, NUM_CHOOSABLE_CHARACTERS = 54 };
typedef struct {
    struct {
        unsigned char gap[0x24];
        unsigned short CharID;
    } stats;
    unsigned char tail[0xa0 - 0x26];
} CharacterStats;
