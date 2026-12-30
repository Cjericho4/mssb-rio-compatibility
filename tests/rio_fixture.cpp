#include <array>
#include <cstdint>
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>
#include <optional>
#include <type_traits>
using u8 = uint8_t;
using u16 = uint16_t;
using u32 = uint32_t;

namespace Core { struct CPUThreadGuard {}; }
namespace PowerPC::MMU {
std::map<u32,u32> words;
u32 HostRead_U32(const Core::CPUThreadGuard&, u32 address) { return words.at(address); }
u16 HostRead_U16(const Core::CPUThreadGuard&, u32 address) { return words.at(address); }
u8 HostRead_U8(const Core::CPUThreadGuard&, u32 address) { return words.at(address); }
}

#include "tracker.inc"
#include "fielding.inc"

bool sample(const Core::CPUThreadGuard& guard, FielderTracker& f, unsigned side) {
    for (int i=0; i<40; ++i) {
        u32 value;
        if (!(std::cin >> value)) return false;
        PowerPC::MMU::words[0x808929C8 + i*4] = value;
    }
    if (!f.initialized) f.initTracker(guard,side);
    f.evaluateFielders(guard);
    std::cout << "positions";
    for (int i=0; i<9; ++i) std::cout << " " << int(f.fielder_map.at(i).current_pos);
    std::cout << "\n";
    return true;
}

int main() {
    Core::CPUThreadGuard guard;
    unsigned games;
    if (!(std::cin >> games)) return 1;
    if (games == 0) {
        std::array<FielderTracker,2> teams;
        unsigned side;
        while (std::cin >> side) {
            if (side > 1 || !sample(guard,teams[side],side)) return 2;
        }
        return std::cin.eof() ? 0 : 3;
    }
    if (games != 8) return 1;
    for (unsigned game=0; game<games; ++game) {
        FielderTracker f;
        unsigned side;
        for (int pitch=0; pitch<3; ++pitch) {
            if (!(std::cin >> side) || side>1 || !sample(guard,f,side)) return 2;
            if (pitch == 2) {
                f.incrementBatterOutForPosition(1);
                std::cout << "outs " << f.fielder_map.at(0).batter_outs_by_position[0]
                          << " " << f.fielder_map.at(2).batter_outs_by_position[0] << "\n";
                std::cout << "totals " << f.fielder_map.at(0).pitch_count_by_position[0]
                          << " " << f.fielder_map.at(2).pitch_count_by_position[0] << "\n";
            }
        }
    }
    struct { u32 StaticRandomInt1, StaticRandomInt2; int totalFramesAtPlay; } g_Ball;
    if (!(std::cin >> g_Ball.StaticRandomInt1 >> g_Ball.StaticRandomInt2 >> g_Ball.totalFramesAtPlay)) return 4;
    u16 BattingRandomInt1, BattingRandomInt2, BattingRandomInt3;
    #include "gecko.inc"
    PowerPC::MMU::words[0x802EC010] = BattingRandomInt1;
    PowerPC::MMU::words[0x802EC012] = BattingRandomInt2;
    PowerPC::MMU::words[0x802EC014] = BattingRandomInt3;
    #include "rng.inc"
    std::cout << "contact " << rng1.read_value(guard) << " " << rng2.read_value(guard)
              << " " << rng3.read_value(guard) << "\n";
}
