# Outbreak

An isometric zombie-city simulation that runs in the browser. A seeded city of homes, shops, offices, farms and
services goes about its day: people sleep, commute, work, eat, pay rent and post on their phones. Then you drop
a zombie in and watch what the police, the medics, the fire brigade and, in the end, the army make of it.

**Play it:** https://outbreak.runfridge.dev

You do not play a character. You hold a few tools (a zombie, a fire, a hammer) and a clock.

## Run it

Needs a Node that runs TypeScript directly (tested on Node 24).

```bash
npm install
```

```bash
npm run dev
```

Then open the address Vite prints. `npm run build` type-checks and writes the static site to `dist/`;
`npm test` runs the simulation's tests.

## What is in it

- **A city that works in peace.** Wages, rent, shops, a treasury, shifts for the emergency services, canteens,
  rich suburbs and a poor downtown, fires, heart attacks and builders who mend what breaks.
- **An outbreak that spreads.** Bites, strains you can mutate, panic, looting, onlookers who film it and run
  when it gets bad, police with pistols and shotguns, a prison that may not hold, and an army you can send.
- **A city that talks.** A news window and a phone feed ("Zomstagram") report what people actually saw, in
  English or Korean.
- **Quality settings** from Low (people drawn as dots) to Ultra.

## Keys

| Key | Does |
| --- | --- |
| `W` `A` `S` `D` | Move the camera |
| `Q` `E` | Rotate |
| `H` `Z` `F` `X` | Hand, zombie, fire, hammer |
| `1` `2` `3` `4` | Speed 1×, 2×, 4×, 8× |
| `P` | Pause |
| `G` `I` `N` `L` | Strains, Zomstagram, news, legend |
| `K` `M` | Death report, military dispatch |
| `Esc` | Close the front window, or open the menu |

## How it is laid out

- `src/sim/` is the simulation: plain TypeScript over flat typed arrays, no rendering, fully testable in Node.
- `src/view/` draws it with Three.js (instanced meshes throughout).
- `src/game.ts` and `index.html` are the page and its HUD; `src/i18n.ts` holds the Korean.
- `blender/make_assets.py` generates every model in `assets/`. To rebuild them, with Blender installed:

```bash
blender --background --factory-startup --python-expr "ROOT='$PWD'; exec(open(ROOT + '/blender/make_assets.py').read())"
```

- `docs/spec.md` is the original design.

## Credits

- [three.js](https://threejs.org/) (MIT)
- [Lucide](https://lucide.dev) icons (ISC), and the menu's from Lucid Icons by Midhil M (Leo Red), CC0
- [boring-avatars-vanilla](https://github.com/hustcc/boring-avatars-vanilla) (MIT), after
  [Boring Avatars](https://boringavatars.com/)
- [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans) and
  [NeoDunggeunmo](https://github.com/neodgm/neodgm) fonts (SIL Open Font License 1.1)
- Models made with [Blender](https://www.blender.org/); built with [Vite](https://vite.dev/) and
  [TypeScript](https://www.typescriptlang.org/)

## License

[MIT](LICENSE)
