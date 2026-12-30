"""Decode one paused-CPU snapshot of the observer ABI, never a running process."""
import struct

HEADER = struct.Struct(">8I")
EVENT = struct.Struct(">22I")
CAPACITY = 8
SIZE = HEADER.size + CAPACITY*EVENT.size
NAMES = ("sequence", "generation", "kind", "pitch", "side", "pitcher", "batter", "count",
         "away", "home", "rng1", "rng2", "frames")


def read(data, cursor=None):
    if len(data) != SIZE:
        raise ValueError("wrong byte length")
    magic, version, size, epoch, last, active, pitch, contacted = HEADER.unpack_from(data)
    if (magic, version, size) != (0x4D534F42, 1, SIZE):
        raise ValueError("unsupported schema")
    if not epoch or not last or active > 1 or contacted > 1:
        raise ValueError("invalid header")
    if cursor and (epoch < cursor[0] or epoch > cursor[0]+1):
        raise ValueError("unexpected generation change")
    saved = cursor[1] if cursor and cursor[0] == epoch else 0
    if not 0 <= saved <= last or last - saved > CAPACITY:
        raise ValueError("incomplete event sequence")
    events = []
    for seq in range(saved+1, last+1):
        row = EVENT.unpack_from(data, HEADER.size + ((seq-1) % CAPACITY)*EVENT.size)
        event = dict(zip(NAMES, row))
        if row[:2] != (seq, epoch) or row[2] not in range(1,6) or row[3] > pitch:
            raise ValueError("stale or partial event")
        if (seq == 1) != (row[2] == 1) or (row[2] in (4,5)) != (seq == last and not active):
            raise ValueError("invalid event order")
        if row[2] == 1 and row[3] != 0:
            raise ValueError("invalid initial pitch")
        if events:
            previous = events[-1]
            if row[3] != previous["pitch"] + int(row[2] == 2):
                raise ValueError("pitch sequence gap")
            if row[2] == 3 and previous["kind"] != 2:
                raise ValueError("contact without pitch")
        if row[2] in (2,3):
            if row[4] > 1 or row[5] > 8 or row[6] > 8 or not row[3]:
                raise ValueError("invalid actor")
            slots = [p >> 16 for p in row[13:]]
            positions = [p & 65535 for p in row[13:]]
            if sorted(slots) != list(range(9)) or sorted(positions) != list(range(9)):
                raise ValueError("ambiguous field map")
            event["positions"] = dict(zip(slots, positions))
            if event["positions"][row[5]] != 0:
                raise ValueError("pitcher mismatch")
        if row[2] == 3 and max(row[10:13]) > 65535:
            raise ValueError("contact value exceeds 16 bits")
        if row[2] != 3 and any(row[10:13]):
            raise ValueError("stale contact")
        events.append(event)
    if events and events[-1]["pitch"] != pitch:
        raise ValueError("header pitch mismatch")
    return events, (epoch, last)
