# FortressBuild

[Demo Website](https://6g9427jttj.github.io/FortressBuild/)

A 3D HTML5 siege game for phone and PC browsers. Build a fortress around your treasure,
hire an army, and have a swordsman carry the enemy treasure back to your keep.

## Play

- Locally: `npm start`, then open http://localhost:8000 (opening `index.html` as a file does not work).
- Online: enable GitHub Pages (Settings → Pages → Deploy from a branch → `main`, `/root`).

## HTML5 features

Canvas with WebGL (via Three.js, included in `vendor/`), Web Audio (all sounds are generated in code), Web Storage (saved fortress and settings), Pointer Events for touch and mouse, ES modules.

## Controls for a shared keyboard

| | Swords | Archers | Breakers | Cannon | In the cannon |
|---|---|---|---|---|---|
| Blue | A | S | D | F | A/D turn, W/S up and down, F fire, Q leave |
| Red | H | J | K | L | H/L turn, K/J up and down, Enter fire, Backspace leave |

When publishing changes, raise the `?v=` number in `index.html` and the imports in `js/`, so browsers load the new files.

## Files

| File | Contents |
|---|---|
| `index.html`, `css/style.css` | Page and interface |
| `js/config.js` | All prices and balancing numbers |
| `js/sim.js` | Game rules, with no graphics |
| `js/ai.js` | Computer opponent |
| `js/render.js` | 3D scene, cameras and effects |
| `js/models.js`, `js/scenery.js` | 3D models and landscape |
| `js/audio.js` | Sound effects |
| `js/main.js` | Screens, input, game loop |

`npm test` runs the game-rule tests.

## Not built yet

Online multiplayer.
