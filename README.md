# MathMaze

A flashlight maze game played in the dark. As you walk forward through a gate,
a number lights up on it, and you have to remember it. Gates are locked from
behind: to go back, you solve a problem about the number you saw. The exit door
asks for a code built from the gate numbers along the way.

Runs in the browser with no install. Works with a keyboard and mouse, or with touch on a phone.

## Features

- **Eight maze shapes**, all procedurally generated:
  - square halls
  - honeycomb (hex)
  - triangle caves
  - a round tower (polar rings)
  - a wild cave (crooked rooms on a jittered grid)
  - cube halls (rhombille: three rhombi per hexagon, shaded like cubes)
  - an octagon palace (4.8.8: big octagonal halls joined by small chambers)
  - pentagon houses (prismatic pentagonal tiling)

  Most shapes can also use circle or diamond masks, and a test checks that
  every doorway and room in every shape is wide enough for the traveller.
- **Real-time lighting**: the flashlight cone and the ambient glow are
  ray-cast against the walls, so you only see what the light actually reaches.
  Walls you have already passed stay faintly in memory.
- **Memory gates**: forward is free and shows the number; going back asks a
  question that gets harder with each tier (recall → ± → × → two-step).
- **Battery** drains while the light is on. Batteries are scattered through
  the maze, and shrines refill the light when you solve their problem.
- **Shadows** hunt you in the dark and flee from the light.
- **A drawn traveller**: a top-down figure with a coat, backpack, bedroll and
  flashlight. The legs follow a walk cycle driven by the distance actually
  covered (so the traveller back-pedals when moving away from where they aim),
  the arms swing, and boot prints fade on the floor behind them.
- **Wall torches**: iron brackets with layered, flickering flames and drifting
  embers. Each torch casts its own wall-occluded pool of warm light. Torchlight
  is a safe zone that shadows will not enter, and lighting a dark torch (E)
  also lets you remember the rooms it reveals.
- **Puddles and dust**: blobby water puddles gleam under the flashlight,
  reflect nearby torch flames and ripple from ceiling drips. Stepping in one
  splashes, leaves wet boot prints for a few steps, and the noise draws
  shadows from much further away. Dust hangs in the air and only shows inside
  light beams, swirling as the traveller walks through it.
- **Multi-floor towers**: some mazes have two or three floors joined by
  staircases. You enter on the ground floor and the exit is on the top floor.
  Each floor is its own maze, and the stairs are placed far apart so every
  floor has to be crossed. Stairs going up glow with light from the floor
  above; stairs going down drop into a dark pit behind a railing. Walking
  onto them changes floor with a short fade, and the HUD shows the current
  floor. Shadows can follow you up and down the stairs.
- **Daily challenge**: one maze and one set of numbers per date, the same for
  every player, with your best time saved.
- **Ambient music**: a generated drone with echoing bell notes, no audio files.
- 24 campaign levels that bring in every shape early, plus endless levels, star ratings and saved progress.
- Uzbek and English UI, an easy mode (seen numbers listed) and a hard mode (keep
  them in your head), and synthesized sound effects.

## Controls

| Action          | Keyboard / mouse       | Touch                   |
| --------------- | ---------------------- | ----------------------- |
| Move            | WASD / arrow keys      | Drag anywhere           |
| Aim flashlight  | Mouse                  | Follows movement        |
| Flashlight on/off | F                    | 🔦 button               |
| Open / interact | E, Space or walk into it | E button              |
| Pause           | Esc / P                | ⏸ button                |

## Development

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

`npm run build` type-checks and writes a static site to `dist/`. Open the game
with `?debug` to get `window.mathmaze` for automated play-testing.

## Code layout

```
src/
  core/   geometry, seeded RNG, i18n, storage, WebAudio synth
  maze/   shape polygons → generic cell layout (+ stacked floors) → carved maze, spatial indexes
  game/   levels, puzzles, world building, session (rules), lighting, renderer, input, game loop
  ui/     DOM menus, HUD, puzzle keypad, toasts
tests/    maze, puzzle and world-building tests (Vitest)
```

All maze shapes go through one path. Each shape only produces cell polygons.
`buildLayout` finds shared edges between them, and the same generator, renderer
and physics then work on any shape.

Floors use the same path. `buildFloors` lays copies of one floor side by side,
far apart in world space, and joins them with staircases: adjacencies with no
shared edge. A staircase is the only link between its two floors, so the maze
carver always keeps it open, and it never becomes a wall or a gate.
