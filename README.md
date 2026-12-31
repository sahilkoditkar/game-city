# Townwright

A 3D city builder that runs in the browser. Lay roads, zone land, keep the lights on and the traffic moving, and grow a homestead into a metropolis.

![A riverside town with towers, two bridges and suburbs beyond](docs/town.jpg)

It is an original game in the spirit of modern city builders, with its own name, art, maps and rules. There is nothing to install, no account and no build step.

## Play

Host the folder on any static server and open `index.html`. To play on your own machine you need [Node.js](https://nodejs.org) 20 or later:

```bash
npm start
```

Then open <http://localhost:8080>. Opening `index.html` straight from disk will not work, because browsers block JavaScript modules on `file://` pages.

### Host it on GitHub Pages

1. Open the repository's **Settings**, then **Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Pick `main` and `/ (root)`, then **Save**.

The game appears at `https://<owner>.github.io/<repository>/` a minute or two later. Every path is relative, so it works from a sub-folder.

## What is in it

- **Roads:** seven types, drawn straight, curved, flowing or as a grid. Roads split into junctions where they cross, climb onto bridges over water, and can be raised over one another.
- **Zones:** homes, shops, industry and offices in low and high density. Buildings go through five levels as land value and services improve.
- **Services:** power, water, sewage, waste, health, fire, police, education and parks. Coverage travels along the streets, and fire engines and bin lorries have to drive there.
- **Traffic:** each vehicle plans a route, keeps its lane, waits at lights and gets stuck in jams.
- **Public transport:** bus routes you draw stop by stop, and metro lines between stations.
- **Money:** taxes, service budgets, loans and town-wide ordinances.
- **Landscape:** raise, lower, level and soften the ground, and plant or clear trees.
- **Four maps**, nine milestones, day and night, seasons, 3 speeds, map views, statistics, and a sandbox mode with no limits.

Towns save in the browser. Export one to a file from the menu to back it up or move it to another device.

## Controls

| Action | Mouse and keyboard | Touch |
|---|---|---|
| Move | `W` `A` `S` `D`, or drag empty ground | Drag with one finger |
| Turn | Right-drag sideways, `Q` `E` | Twist with two fingers |
| Tilt | Right-drag up and down, `T` `Y` | Slide two fingers up or down |
| Face north | `N`, or the compass | The compass |
| Zoom | Wheel, `C` `F` | Pinch |
| Build | Click | Tap to preview, then **Build** |
| Cancel | Right-click or `Esc` | **Undo** or **Done** |
| Pause and speed | `Space`, `1` `2` `3` | Buttons at the top |
| Roads, zones, bulldoze, upgrade | `X`, `Z`, `B`, `U` | Buttons along the bottom |
| Raise or lower a road | `Page Up`, `Page Down` | Plus and minus in the road options |
| Save | `Ctrl` `S` | Menu |

The buttons at the lower left also turn, tilt and zoom. Tap for a step, or hold to keep going.

## Under the hood

Plain JavaScript modules drawn with [three.js](https://threejs.org). All buildings, vehicles, terrain and sound are generated in code.

| Folder | Holds |
|---|---|
| `js/sim` | The town itself: terrain, roads, lots, traffic, transit, economy. No browser code, so it also runs in Node. |
| `js/render` | Everything drawn in 3D |
| `js/ui` | Menus, tools, input and panels |
| `js/core` | Sound, storage and helpers |
| `assets` | The icon and the sample town |
| `scripts` | Local server, plus the scripted players that test the balance and build the sample town |
| `tests` | Simulation tests |

```bash
npm test
```

`node scripts/automayor.mjs valley 12 2` plays a map without graphics for 12 months and prints the town's progress every 2. `node scripts/sample.mjs` rebuilds the sample town.

## Credits

- [three.js](https://threejs.org), MIT licence, in `vendor/`
- [Overpass](https://github.com/RedHatOfficial/Overpass) typeface, SIL Open Font Licence 1.1, in `fonts/`
