#include "observer.h"
#include "game/replay/replay_inputs.h"
#include "main/team_management/roster_data.h"

static void emit(ObsWord kind) {
    volatile ObsTrace *t = &mssbTrace;
    ObsWord next = t->sequence + 1;
    volatile ObsEvent *e = &t->events[(next - 1) % OBS_CAPACITY];
    int side = g_GameLogic.fieldingTeamIsHome;
    int team = g_GameLogic.teamFielding;
    int live = kind == OBS_PITCH || kind == OBS_CONTACT;
    int valid = live && (unsigned)side < 2 && (unsigned)team < 2;
    int pitcher = valid ? g_GameLogic.battingOrderAndPositionMapping[side][0][0] : -1;
    int i;

    e->sequence = 0;
    e->generation = t->generation;
    e->kind = kind;
    e->pitch = t->pitch;
    e->fieldingSide = valid ? (ObsWord)side : ~0u;
    e->pitcher = (ObsWord)pitcher;
    e->batter = live ? (ObsWord)g_Batter.rosterID : ~0u;
    e->pitchesThrown = (unsigned)pitcher < 9 ? PitcherStats_P1_P2[team][pitcher].pitchesThrown : 0;
    e->away = (ObsWord)g_Scores.scores[0].total;
    e->home = (ObsWord)g_Scores.scores[1].total;
    e->rng1 = kind == OBS_CONTACT ? (u16)g_Ball.StaticRandomInt1 : 0;
    e->rng2 = kind == OBS_CONTACT ? (u16)g_Ball.StaticRandomInt2 : 0;
    e->frames = kind == OBS_CONTACT ? (u16)g_Ball.totalFramesAtPlay : 0;
    for (i = 0; i < 9; ++i) {
        int slot = valid ? g_GameLogic.battingOrderAndPositionMapping[side][i+1][0] : -1;
        int pos = valid ? g_GameLogic.battingOrderAndPositionMapping[side][i+1][1] : -1;
        e->pairs[i] = (unsigned)slot < 9 && (unsigned)pos < 9 ?
            ((ObsWord)slot << 16) | (ObsWord)pos : ~0u;
    }
    /* Sample only while the emulated CPU is stopped. Publish the sequence last. */
    e->sequence = next;
    t->sequence = next;
}

void obsBegin(void) {
    volatile ObsTrace *t = &mssbTrace;
    t->magic = 0;
    t->version = OBS_VERSION;
    t->bytes = sizeof(ObsTrace);
    t->generation = t->generation + 1;
    t->sequence = 0;
    t->active = 1;
    t->pitch = 0;
    t->contacted = 0;
    emit(OBS_BEGIN);
    t->magic = OBS_MAGIC;
}

void obsPitch(void) {
    if (!mssbTrace.active || g_Stats.replayInd) return;
    mssbTrace.pitch++;
    mssbTrace.contacted = 0;
    emit(OBS_PITCH);
}

void obsContact(void) {
    if (!mssbTrace.active || !mssbTrace.pitch || mssbTrace.contacted ||
        g_Stats.replayInd || !g_Batter.contactMadeInd) return;
    mssbTrace.contacted = 1;
    emit(OBS_CONTACT);
}

void obsExit(void) {
    if (!mssbTrace.active) return;
    mssbTrace.active = 0;
    emit(g_GameLogic.EventTriggers_EndOfGame ? OBS_END_SIGNAL : OBS_UNFINISHED);
}
