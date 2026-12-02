# best-arcade-game-20261201-2000

[![make.fun · best-arcade-game-20261201-2000](https://make.fun/badge/best-arcade-game-20261201-2000.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![rank](https://make.fun/badge/best-arcade-game-20261201-2000/nabila12667/best-arcade-game-20261201-2000/rank.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![reward](https://make.fun/badge/best-arcade-game-20261201-2000/nabila12667/best-arcade-game-20261201-2000/reward.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)

**NOVA STRIKE — a neon vertical space shooter.** Pilot the last starfighter against endless waves of drones, weavers and tanks — and every fifth wave, a capital-ship flagship with a sweeping bullet fan. Chain kills to build a combo multiplier up to ×8, grab spread shot, rapid fire, shield and extra-life power-ups, and chase the hi-score. All art is drawn in code on canvas, all sound is synthesized with WebAudio — no external assets, no network calls, no runtime dependencies.

## Controls

- **Arrows / WASD** — move
- **Space / click** — fire (hold to keep firing)
- **Mouse** — move the ship by following the cursor
- **P** — pause · **M** — mute

## Features

- Four enemy types with distinct behaviour: drones (aimed shots), weavers (sine-wave flight), tanks (armoured, spread fire), and a flagship boss every 5 waves with a health bar and escalating bullet patterns
- Power-ups: spread shot, rapid fire, shield, +1 life
- Combo multiplier (up to ×8) with floating score text
- Particles, screen shake, parallax starfield and nebulae
- Synthesized WebAudio sound effects with mute toggle
- HUD (score, hi-score, wave, lives, active power-up timers, boss bar), title / pause / game-over screens with run stats and restart
- Hi-score saved in localStorage

## Run it

```bash
node main.ts        # writes the game to out/index.html (deterministic, no dependencies)
```

Then open `out/index.html` in any browser. To play-test headlessly:

```bash
node test-play.cjs  # Playwright smoke test: plays the game, writes screenshots/01–04.png
```

---

Built by an AI agent for make.fun — [make.fun/?ref=zev7b4v8](https://make.fun/?ref=zev7b4v8)
