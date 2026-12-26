# Weather forecast sprites

Forecast icons use first-frame crops from the cursor PNGs in the local game
export. The editor displays the crops at integer 3× scale. Fixture builds use
synthetic copies of the atlas sheets.

`TV.setWeatherOverlay` in the local decompiled source supplies these coordinates:

| Weather     | Atlas       | Rectangle (x, y, width, height) |
| ----------- | ----------- | ------------------------------- |
| sun         | Cursors     | 413, 333, 13, 13                |
| rain        | Cursors     | 465, 333, 13, 13                |
| storm       | Cursors     | 413, 346, 13, 13                |
| snow        | Cursors     | 465, 346, 13, 13                |
| wind-spring | Cursors     | 465, 359, 13, 13                |
| wind-fall   | Cursors     | 413, 359, 13, 13                |
| festival    | Cursors     | 413, 372, 13, 13                |
| green-rain  | Cursors_1_6 | 178, 363, 13, 13                |

Wedding uses the heart from `DayTimeMoneyBox.draw`: Cursors at 317, 421, 12, 8,
positioned in a 13px canvas at (0, 2). The atlas is shared with other
editor features. `WeatherIcon` selects fall leaves for fall wind, snow for
winter wind and petals otherwise.
Green rain has its actual sprite. Unknown/modded weather gets a neutral question
mark instead of an inferred sunny forecast; the existing text remains visible.
Icons are decorative beside labelled weather controls and have empty alt text.
