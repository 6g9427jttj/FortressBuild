# Architecture

FortressBuild is a static website: HTML, CSS and ES modules, with no build step and no package
manager. This page explains how the pieces fit together and why they are split the way they are.

## The big idea: rules, drawing and input are separate

```mermaid
flowchart LR
    subgraph rules["Game rules (no DOM, no 3D)"]
        config[config.js<br/>all numbers]
        sim[sim.js<br/>the game]
        ai[ai.js<br/>computer player]
        protocol[protocol.js<br/>messages]
    end
    subgraph view["What you see and hear"]
        render[render.js<br/>3D scene]
        models[models.js<br/>models and textures]
        scenery[scenery.js<br/>sky, forests]
        audio[audio.js<br/>Web Audio]
    end
    subgraph io["Input, devices, network"]
        main[main.js<br/>screens, input, loop]
        sensors[sensors.js<br/>tilt to aim]
        device[device.js<br/>haptics, fullscreen]
        online[online.js<br/>lobby and match]
        net[net.js<br/>WebRTC link]
    end

    main --> sim
    main --> ai
    main --> render
    main --> audio
    main --> sensors
    main --> device
    main --> online
    main --> protocol
    ai --> sim
    sim --> config
    render --> sim
    render --> models
    render --> scenery
    scenery --> models
    online --> sim
    online --> net
    online --> protocol
    net --> protocol
    protocol --> config
```

- **`sim.js` has no graphics, no audio and no timers.** The whole game is plain functions over one
  state object, so the test suite plays complete matches in Node without a browser.
- **`render.js` only reads that state** and draws it. It never changes the game.
- **`main.js` connects the two:** it turns taps, keys and sensor readings into calls on `sim.js`
  and calls `render.js` once per frame.

All balance numbers (prices, hit points, speeds, timers) are in `config.js`, so tuning the game does
not mean searching through the rules.

## One frame

```mermaid
sequenceDiagram
    participant Loop as main.js frame()
    participant AI as ai.js
    participant Sim as sim.js
    participant View as render.js
    participant Out as audio.js / device.js

    Loop->>Loop: add elapsed time to an accumulator
    loop while accumulator >= 1/30 s
        Loop->>AI: think (computer opponent)
        Loop->>Sim: step(game, 1/30)
    end
    Sim-->>Loop: events (shot fired, wall broken, treasure stolen...)
    Loop->>Out: play sound, vibrate
    Loop->>View: draw(game, dt, camera options)
```

The simulation always advances in fixed steps of 1/30 s, whatever the frame rate. That keeps a
match identical on a slow phone and a fast laptop, and it is what makes online play possible.

## Online play: the host runs the game

```mermaid
sequenceDiagram
    participant G as Guest (Red)
    participant S as PeerJS server
    participant H as Host (Blue)

    H->>S: register game code
    G->>S: ask for the host with that code
    S-->>G: introduces the two browsers
    G->>H: hello (protocol version)
    H-->>G: welcome (seed of the field)
    Note over G,H: both build the same field from the seed
    G->>H: ready (fortress)
    loop about 15 times a second
        H-->>G: state snapshot + events
    end
    G->>H: deploy / fire commands
```

- After the introduction, the two browsers talk **directly** over a WebRTC data channel. The server
  never sees game traffic.
- Only the host runs `sim.step`, so the players can never disagree about what happened. The guest
  draws snapshots, and in between only moves shots along their path so they fly smoothly.
- Everything that arrives from the network is treated as untrusted: `protocol.js` checks every
  command and snapshot, and the guest's fortress goes through the normal build rules.

## Every round is different

`sim.createGame(seed)` generates the battlefield (river crossing, highlands or dark forest), places
the neutral gold mines and draws one round twist. It uses a seeded random generator and never
`Math.random`, so the same seed gives the same field everywhere. Online, only the seed is sent.

To add a twist: add an entry to `TWISTS` in `config.js` and read `g.twist` where it should have an
effect in `sim.js` (see `price`, `moveFactor` and `rangeOf` for the existing ones).

## Tilt to aim

`sensors.js` turns the `deviceorientation` event into cannon movement:

1. `pointingDirection` computes where the back of the phone points (a compass bearing and an angle
   above the horizon) from the three Euler angles of the sensor. Because it uses the back of the
   phone, it works the same in portrait and landscape.
2. `createTiltFilter` smooths the readings, ignores jitter below a dead zone and reports small
   turn steps, handling the 359 to 1 degree wrap-around.
3. `main.js` applies the steps to the cannon (`turnCannon`), which keeps them inside the aim limits.

The first two steps are pure functions with no browser access, so `tests/sensors.test.js` checks
them directly. iOS asks for permission before it gives out sensor data, so `start()` has to be
called from a tap.

## Responsive design

The interface scales in three ways, all in `css/`:

| Mechanism | Where | Effect |
|---|---|---|
| Design tokens | `tokens.css` | One place for colours, radii, spacing and timings |
| Fluid root size | `base.css` | `font-size: clamp(15px, 0.5vw + 13px, 19px)`. All sizes are in `rem`, so the whole interface grows from a phone to a large screen |
| Layout breakpoints | `responsive.css` | 600px: wider panels. 820px: two-column menu. Landscape phone: panels move to the right edge so the field stays visible |

Other details: touch targets are at least 44px (40px on a phone held sideways), `env(safe-area-inset-*)`
keeps controls clear of notches, hover styles apply only where a pointer can hover, and
`prefers-reduced-motion` switches animations off.

## Offline and installing

`sw.js` is a small service worker with a network-first strategy: online, files are always fetched
fresh (so a new release is never stuck behind an old cache), and each answer is copied into the
cache for offline use. Together with `manifest.webmanifest` this lets the game be installed on a
phone's home screen and started without a network. Only same-origin requests are handled, so the
PeerJS server and WebRTC traffic are not affected.

## Third-party code

Copied into `vendor/` with their licences, so nothing is downloaded when the game runs:
Three.js (3D), PeerJS (WebRTC introductions) and qrcode-generator (invitation QR codes).

## Tests

`node tests/run-all.js` runs all test files (Node 22+, nothing to install). They cover the rules
(including complete computer-vs-computer matches), field generation, the network protocol and the
tilt maths. GitHub Actions runs them on every push (`.github/workflows/test.yml`).
