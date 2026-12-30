#ifndef MSSB_OBSERVER_H
#define MSSB_OBSERVER_H

typedef unsigned int ObsWord;
typedef char ObsWordIs32Bits[sizeof(ObsWord) == 4 ? 1 : -1];

enum { OBS_CAPACITY = 8, OBS_VERSION = 1, OBS_MAGIC = 0x4D534F42 };
enum { OBS_BEGIN = 1, OBS_PITCH, OBS_CONTACT, OBS_END_SIGNAL, OBS_UNFINISHED };

typedef struct {
    ObsWord sequence, generation, kind, pitch;
    ObsWord fieldingSide, pitcher, batter, pitchesThrown;
    ObsWord away, home, rng1, rng2, frames;
    ObsWord pairs[9];
} ObsEvent;

typedef struct {
    ObsWord magic, version, bytes, generation, sequence, active, pitch, contacted;
    ObsEvent events[OBS_CAPACITY];
} ObsTrace;

extern volatile ObsTrace mssbTrace;
void obsBegin(void);
void obsPitch(void);
void obsContact(void);
void obsExit(void);

#endif
