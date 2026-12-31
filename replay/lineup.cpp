#include <iostream>
#include "Core/MSB_GenerateQuickMatchSetupGeckoCode.h"

int main()
{
  MSBQuickMatchGameState state;
  state.stadium = 0;
  state.inningsSelected = 3;
  state.mercy = 0;
  state.starSkills = 0;
  state.firstBatter = 1;
  state.halfInning = 0;
  const int away[] = {2, 2, 2, 32, 48, 24, 25, 23, 3};
  const int home[] = {2, 26, 2, 35, 0, 36, 42, 43, 44};
  const int away_field[] = {0, 5, 4, 2, 7, 6, 8, 3, 1};
  const int home_field[] = {0, 5, 3, 4, 8, 2, 6, 1, 7};
  for (int slot = 0; slot < 9; ++slot)
  {
    state.charactersP1ByPosition[home_field[slot]] = home[slot];
    state.charactersP2ByPosition[away_field[slot]] = away[slot];
    state.homePositionByBattingOrder[slot] = home_field[slot];
    state.awayPositionByBattingOrder[slot] = away_field[slot];
  }
  state.captainPositionP1 = home_field[0];
  state.captainPositionP2 = away_field[0];
  const auto codes = MSBQuickMatchCodeBuilder::MSB_GenerateQuickMatchSetupGeckoCode(state);
  for (const auto& group : codes)
    for (const auto& code : group.codes)
      std::cout << code.original_line << '\n';
}
