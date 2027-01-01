#ifndef MSSB_H
#define MSSB_H

typedef struct {
    unsigned side;
    unsigned pitcher;
    unsigned replay;
} MssbPitch;

typedef struct {
    unsigned rng1, rng2, frames;
} MssbContact;

#define MSSB_PITCH(handler) \
    void mssb_pitch(volatile ModState *state) { \
        MssbPitch p; \
        if (mssb_read_pitch(&p)) handler(state, p); \
    }

#define MSSB_CONTACT(handler) \
    void mssb_contact(volatile ModState *state) { \
        MssbContact c; \
        if (mssb_read_contact(&c)) handler(state, c); \
    }

static inline int mssb_read_pitch(MssbPitch *pitch);
static inline int mssb_read_contact(MssbContact *contact);

#endif
