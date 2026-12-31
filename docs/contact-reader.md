# Read contact data from the loaded game module

See the [measurements](rio-2.3.2.md). This is a private offline experiment for the US game on Project Rio 2.3.2. The reader replaces one input to Rio. It keeps the existing pitch logic, scoreboard, HUD files and final report format. It does not supply player identities across games.

## Select a source

Use the normal client for ordinary play. The research build also uses the normal path by default. For an isolated game with the [instrumented REL](https://github.com/Cjericho4/mssb-rio-compatibility/tree/3e3e29202b83c5e853862e41e850e7094de35077), set `MSSB_OFFLINE_REL_PROBE=1` for that process only. Start a fresh profile. Disable network access. Use only a local game that you own. Never send practice reports to a server.

The private client omits the built-in Store Random Batting Ints code for this offline test. The contact reader uses the record in the REL. It never reads the three scratch words in this mode. A missing or invalid record stops consumption for that match. Reject the entire run if the client reports an invalid contact, or the accepted count differs from the observer. The prototype leaves default values in the affected report. Production needs an explicit invalid-report state.

The probe switch returns false for NetPlay. No online path has been tested. Keep the feature out of distributed builds.

## Find the record

The reader runs on the emulated CPU thread. Use the [Dolphin SDK module queue](https://github.com/ProjectRio/mssb-dtk/blob/653c8512ef44a32147ca7622671e17da012cd668/libs/Dolphin/src/os/OSLink.c#L230-L259) at the platform address `0x800030C8`. Follow at most 64 module nodes. For game module ID 3, walk the linked section table. Check alignment and the full range of each read in cached GameCube memory. Find one data section with the MSOB signature. Reject a duplicate or unsupported signature. Resolve it again for each contact. Do not retain a guest pointer across a module unload.

The SDK queue address and module ID are still platform and title assumptions. Rio still reads other game fields through its current tracker. The change removes the fixed addresses for contact delivery only.

## MSOB version 1

Use unsigned 32-bit big-endian words. Read a complete snapshot while the emulated CPU is stopped. The producer publishes each sequence number last. A concurrent reader needs a separate synchronization contract.

| Offset in section | Bytes | Meaning |
| --- | ---: | --- |
| 0 | 12 | Magic 0x4D534F42, version 1, record area size 736 |
| 12 | 20 | Generation, last published sequence, active flag, pitch number, contact flag |
| 32 | 704 | Eight events of 88 bytes. Index is (sequence − 1) modulo 8. |

The optional lineup record follows the event area. The contact reader ignores it.

| Offset in event | Bytes | Meaning |
| --- | ---: | --- |
| 0 | 16 | Sequence, generation, kind, pitch number |
| 16 | 16 | Fielding side, pitcher slot, batter slot, pitcher pitch count |
| 32 | 8 | Away and home scores |
| 40 | 12 | First and second random values and frames at play. Each must fit 16 bits. |
| 52 | 36 | Nine pairs in batting order. The high 16 bits hold the roster slot. The low 16 bits hold the fielding position. |

Kinds 1 to 5 mean start, pitch, contact, finish signal and interrupted exit. Use zero for away and one for home. Slot and position values run from zero through eight. The pitcher plays position zero. A match slot identifies one player on one side for one game. A league must bind that slot to a permanent draft ID outside this protocol.

## Accept a contact

1. Count each real pitch once. Ignore pickoffs. Start a fresh reader session for each match.
2. Require an active observer with a contact for the current pitch. Expect one start record, one record per pitch and one per contact. Reject a sequence gap, duplicate or generation change.
3. Check the latest contact and its previous pitch. Match the side, pitcher, batter, sequence and pitch count. Require the same nine slot and position pairs on both records. Each column must be a permutation. Check the pitcher against position zero.
4. Check the three contact values. Check the publication header again. Send the values to Rio only after all checks pass.

## Verify a change

Build the MSB_FieldingTest and MSB_RelContactTest targets. Run the HUD loader, roster, new match and Gecko suites too. Compare same-disc games with the probe disabled and enabled. Require identical gameplay, player rows, HUD phases and reports after removing only run IDs and dates. In the probe game, verify the original contact instruction remains in place. Verify the old scratch words stay zero. Compare every accepted contact with the observer and the control.

The next gates include module reload and interrupted games on real clients, replay and reset behavior, a version negotiation policy, both PRSH outputs and private NetPlay. Treat integrity metadata as evidence. Preserve the actual values. Do not infer online compatibility from equal gameplay.
