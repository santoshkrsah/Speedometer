# Speedometer

**Live (test site):** <https://tools.infy.click/Speedometer/> · [How to use it](https://tools.infy.click/help.html#Speedometer)

GPS speedometer that runs in the browser: live speed, top speed, average while
moving, distance, trip time, a speed alert and a mirrored HUD view for the
windshield. Part of [Jugaad Box](https://github.com/santoshkrsah/Jugaad-Box).

## Screenshots

The page on a computer, with sample numbers.

**Light mode**

![Speedometer in light mode](screenshots/light.png)

**Dark mode**

![Speedometer in dark mode](screenshots/dark.png)

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page and its styles |
| `speedo.js` | GPS readings, trip numbers, speed alert and HUD |
| `ride.js` | The 3D ride under the dial: walker, bike, car, bus, train and plane (own designs) |
| `man/` | The person for standing, walking and jogging: videos from 8 sides and photos for turning, dark and light (rendered in Blender) |
| `three.js` | three.js r160 (MIT, `LICENSE-three.txt`), wrapped as a plain script that sets `window.THREE` |
| `favicon.svg` | Icon for the tab and the home page card |
| `tool.json` | Name and description for the Jugaad Box home page |

## Notes

- Uses the browser's location API (`watchPosition` with high accuracy). The
  location never leaves the device; the trip and the settings are kept in
  `localStorage`.
- The phone's own speed value is used when it gives one. Otherwise the speed is
  worked out from the positions of the last 5 seconds.
- Limits are in `GPS` at the top of `speedo.js`: what counts as good or fair
  accuracy, standing still (under about 2 km/h), a lost signal, a break that is
  not counted, and a jump that is ignored.
- Units, dial ranges and default alert limits are in `UNITS`.
- The screen is kept on with the Screen Wake Lock API where the browser has it.
- Needs an `https` page: browsers give no location to plain `http`.
- The dark/light button and footer come from `../theme.js` in the Jugaad Box repo.
- The 3D ride is drawn with [three.js](https://threejs.org) (MIT licence, in
  `LICENSE-three.txt`). The figures and vehicles are our own, made in code. It
  stops drawing while it is off the screen, under the HUD or switched off.
- The person on film is made with [MakeHuman](https://static.makehumancommunity.org) and moves
  from Quaternius's [Universal Animation Library](https://quaternius.com), both CC0 (see
  `LICENSE-man.txt`), and rendered in Blender. Until a video loads, or without internet, the
  drawn walker shows instead.
