# FortressBuild

[Play it: demo website](https://6g9427jttj.github.io/FortressBuild/)

A 3D HTML5 siege game for phone and PC browsers. Build a fortress around your treasure, hire an
army, and have a swordsman carry the enemy treasure back to your keep. Play against the computer,
share one device, or play online with a friend. On a phone you can aim the cannon by **pointing
the phone** at the target.

<p>
  <img src="docs/img/menu-phone.png" alt="Menu on a phone" width="19%">
  <img src="docs/img/build-phone.png" alt="Build phase on a phone" width="19%">
  <img src="docs/img/battle-phone.png" alt="Battle on a phone" width="19%">
  <img src="docs/img/cannon-phone.png" alt="First-person cannon with tilt to aim" width="19%">
  <img src="docs/img/build-tablet.png" alt="Build phase on a tablet" width="19%">
</p>
<p>
  <img src="docs/img/menu-laptop.png" alt="Menu on a laptop" width="48%">
  <img src="docs/img/battle-laptop.png" alt="Battle on a laptop" width="48%">
</p>
<p>
  <img src="docs/img/build-landscape.png" alt="Build phase on a phone held sideways" width="70%">
</p>

## Contents

- [HTML5 and web APIs used](#html5-and-web-apis-used)
- [Play](#play)
- [Rules in short](#rules-in-short)
- [Every round is different](#every-round-is-different)
- [Responsive design](#responsive-design)
- [Project structure](#project-structure)
- [Code style, tests and documentation](#code-style-tests-and-documentation)
- [Publishing changes](#publishing-changes)

## HTML5 and web APIs used

| Feature | What it does in the game | File |
|---|---|---|
| **Canvas with WebGL** (via Three.js) | The whole 3D battlefield, units, shadows and effects | `js/render.js`, `js/models.js`, `js/scenery.js` |
| **WebRTC data channels** (via PeerJS) | Online play: the two browsers talk directly | `js/net.js`, `js/online.js` |
| **Device Orientation** (motion sensor) | **Tilt to aim:** point the phone to steer the cannon | `js/sensors.js` |
| **Web Audio** | Every sound is synthesised in code, no audio files | `js/audio.js` |
| **Vibration** | Haptic feedback for shots, explosions and the end of a match | `js/device.js` |
| **Fullscreen** | Fullscreen button for a bigger battlefield | `js/device.js` |
| **Screen Wake Lock** | The screen stays on during a match | `js/device.js` |
| **Service Worker and Web App Manifest** | Installable on the home screen, starts offline | `sw.js`, `manifest.webmanifest` |
| **Web Storage** | Saved fortress, difficulty and sound setting | `js/main.js`, `js/audio.js` |
| **Pointer Events** | One code path for mouse, touch, pinch zoom and drag | `js/main.js` |
| **Web Share and Clipboard** | Share or copy the invitation link | `js/online.js` |
| **ES modules, CSS custom properties, `<details>`** | Structure without a build step | everywhere |

Features that a device does not have (for example vibration on iPhone, or a motion sensor on a
laptop) are detected and simply not offered. The game plays the same without them.

## Play

- **Locally:** serve this folder with any static file server and open it in a browser (opening
  `index.html` as a file does not work, because browsers block ES modules from `file://`). For
  example: `python3 -m http.server 8000 --bind 127.0.0.1`, then open http://localhost:8000.
- **Hosting:** it is a static site with no build step. Publish it with GitHub Pages
  (Settings → Pages → Deploy from a branch → `main`, `/root`).
- **Phone:** open the page, and add it to your home screen to play fullscreen and offline.

### Play online

1. Press **Play online → Create game**.
2. Your friend scans the QR code, opens the link, or presses **Join with a code**.
3. Both build at the same time. The battle starts when both press **Ready**.

The creator plays Blue and their browser runs the match; the friend plays Red. The two
browsers connect directly with WebRTC, so each player can see the other's IP address:
play with people you know. Opening the menu or switching to another app pauses the match
for both. A lost connection ends the match; there is no rejoining.

The free [PeerJS](https://peerjs.com/) server introduces the browsers.

### Tilt to aim

Enter your cannon, then press **Tilt to aim** (shown on touch devices that have a motion sensor). Point the phone at
the target: turning it left or right turns the cannon, tilting it up raises the barrel. It works
in portrait and landscape. On iPhone the browser asks for permission to use the motion sensor.
Dragging with a finger still works at the same time.

## Rules in short

- Each side has gold, a keep with a treasure, and a build phase with blocks (wood or stone,
  stacked up to 3 high), guards and cannons.
- The battle starts when both are ready. Gold comes in over time; spend it on swordsmen, archers
  and breakers.
- A swordsman who reaches the enemy treasure carries it home to win. Late in the match, sudden
  death doubles siege damage and triples income; at the time limit the match is a draw.
- Against the computer you pick easy, normal or hard. Your fortress is saved in the browser and
  can be reloaded.

### Controls for a shared keyboard

| | Swords | Archers | Breakers | Cannon | In the cannon |
|---|---|---|---|---|---|
| Blue | A | S | D | F | A/D turn, W/S up and down, F fire, Q leave |
| Red | H | J | K | L | H/L turn, K/J up and down, Enter fire, Backspace leave |

Touch: tap to build, drag to turn the camera, pinch to zoom, two fingers to move.

## Every round is different

Each round gets a new battlefield (river crossing, highlands or dark forest, mirrored so it is fair)
and one twist (bonus gold, cheaper wood or stone, gold rush, fog, forced march), shown at the top
while you build. Soldiers cannot cross deep water: they use the bridges or the slow ford, and a
cannonball can destroy a bridge. Hills slow soldiers down but give archers range, and forests slow
everyone. Neutral mines in the middle pay gold to whoever holds them: stand next to one to capture
it. Archers go for them by themselves. Online, the host picks a seed and both browsers build the
same field from it.

## Responsive design

One layout system covers every screen, from a small phone to a large monitor:

| Screen | What changes |
|---|---|
| Phone, portrait | Bottom panels, 3-column tool grid, thumb-sized buttons (at least 44px) |
| Phone, landscape | Build and battle panels move to the right edge so the field stays visible; the menu becomes two columns |
| Tablet | Wider panels, all six tools in one row, interface scales up with the screen |
| Laptop and desktop | Two-column menu with the rules open, keyboard hints on the buttons |

It is built with CSS custom properties (design tokens), a fluid root font size and `rem` units,
safe-area insets for notches, and `prefers-reduced-motion`. Details are in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#responsive-design).

## Project structure

| File | Contents |
|---|---|
| `index.html` | Page structure: HUD, build and battle panels, cannon view, menu |
| `css/tokens.css` | Design tokens: colours, radii, spacing, timings |
| `css/base.css` | Reset, page, buttons, shared components |
| `css/hud.css` | Top bar, build and battle panels, cannon view, toast |
| `css/menu.css` | Menu and message screens |
| `css/responsive.css` | Breakpoints for tablet, desktop and phone in landscape |
| `js/config.js` | All prices and balancing numbers |
| `js/sim.js` | Game rules, with no graphics |
| `js/ai.js` | Computer opponent |
| `js/render.js` | 3D scene, cameras and effects |
| `js/models.js`, `js/scenery.js` | 3D models, textures and landscape |
| `js/audio.js` | Sound effects |
| `js/sensors.js` | Tilt to aim (motion sensor maths and listener) |
| `js/device.js` | Vibration, fullscreen, wake lock, service worker registration |
| `js/online.js` | Online lobby and match |
| `js/net.js`, `js/net-config.js` | WebRTC connection and server settings |
| `js/protocol.js` | Messages between the two browsers |
| `js/main.js` | Screens, input, game loop |
| `sw.js`, `manifest.webmanifest` | Offline play and installing the game |
| `tests/` | Automated tests |
| `docs/ARCHITECTURE.md` | How the pieces fit together, with diagrams |

The game is about 4,200 lines of JavaScript (a quarter of them comments), 900 lines of CSS and
470 lines of tests, not counting third-party code. Third-party code is copied into `vendor/`
(Three.js 180, PeerJS 1.5.5, qrcode-generator 2.0.4; licences next to them), so there is no
package manager and nothing is downloaded when the game runs.

## Code style, tests and documentation

- **Structure:** HTML, CSS and JavaScript are separate. Rules (`sim.js`), drawing (`render.js`) and
  input (`main.js`) do not depend on each other's internals.
- **Formatting:** two-space indentation, single quotes, semicolons, `.editorconfig` for editors.
  CSS uses custom properties instead of repeated values.
- **Documentation:** every module starts with a header explaining what it does and does not do,
  and functions have JSDoc comments with units and return values.
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the diagrams.
- **Tests:** `node tests/run-all.js` (Node 22 or newer, nothing to install). They play complete
  computer-vs-computer matches on every kind of field, and check the protocol and the tilt maths.
  GitHub Actions runs them on every push.

## Publishing changes

When publishing changes, raise the `?v=` number so browsers load the new files:
`grep -rl 'v=10' index.html js tests | xargs sed -i 's/v=10/v=11/g'` (the current number is 10).
The service worker always asks the network first, so it never serves an outdated copy while online.

## Not built yet

Rejoining a dropped online match.
