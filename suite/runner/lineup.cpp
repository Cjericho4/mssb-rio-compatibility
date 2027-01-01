#include <iostream>
#include "Core/MSB_NewMatch.h"

int main() {
  const int characters[][9] = {{2, 2, 2, 32, 48, 24, 25, 23, 3},
                               {2, 26, 2, 35, 0, 36, 42, 43, 44}};
  const int positions[][9] = {{0, 5, 4, 2, 7, 6, 8, 3, 1},
                              {0, 5, 3, 4, 8, 2, 6, 1, 7}};
  MSBRoster::Roster clubs[2];
  for (int side = 0; side < 2; ++side) {
    clubs[side].name = side ? "Home" : "Away";
    for (int slot = 0; slot < 9; ++slot) {
      auto& player = clubs[side].players[slot];
      player.char_id = characters[side][slot];
      player.fielding_position = positions[side][slot];
      player.captain = slot == 0;
      player.batting_hand = 0;
      player.fielding_hand = 0;
    }
  }
  MSBNewMatch::Settings settings;
  settings.innings = 3;
  settings.mercy = false;
  settings.star_skills = false;
  const auto game = MSBNewMatch::Create(clubs[0], clubs[1], settings);
  if (!game)
    return 2;
  const auto setup = MSBQuickMatchCodeBuilder::MSB_GenerateQuickMatchSetupGeckoCode(*game);
  for (const auto& group : setup)
    for (const auto& code : group.codes)
      std::cout << code.original_line << '\n';
  return setup.empty();
}
