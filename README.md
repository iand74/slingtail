# Slingtail

A one-button neon comet duel. **Play: https://iand74.github.io/slingtail/**

- **Hold** to hook the nearest star and swing. **Let go** to fly.
- Let go while the charge ring is in its bright part to **blaze**: smash heads and slice tails.
- Hold too long and the line snaps. Touch a rival's tail when you aren't blazing and you burst.

## Modes

- **Solo**: hunter waves, a boss every fifth wave, an extra life every third.
- **One screen**: 2 to 4 players. Keys are A, L, V and Up, or touch, or gamepads.
- **Online**: up to 6 players with a 4-letter room code.

## How it is built

Plain HTML, CSS and JavaScript, with no build step. GitHub Pages serves the `main` branch as it is.
To run it locally: `python3 -m http.server`, then open http://localhost:8000.

| File | What it does |
| --- | --- |
| `js/main.js` | Game modes, menus, input, drawing |
| `js/sim.js` | Physics, collisions, arena layouts (speeds and timings are at the top) |
| `js/bots.js` | Computer players |
| `js/gfx.js` | WebGL 2 renderer, bloom, background |
| `js/net.js` | Online rooms |
| `js/audio.js` | Synthesised music and effects |

Online play connects players directly over WebRTC. The free public PeerJS server introduces them, so some work, school and mobile networks may block it.

Uses [PeerJS](https://peerjs.com) (MIT) and the Unbounded and Barlow fonts (OFL).
