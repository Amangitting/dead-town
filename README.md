# Dead Town: 4-player co-op zombie survival (Stage 1 prototype)

Browser game: Three.js (3D) + Rapier (physics) + PeerJS/WebRTC (online play and voice chat).
No build step and no server of our own; the static files can be hosted on GitHub Pages.

## Run locally
    python -m http.server 8766 --directory G:/games/zombie-coop
Open http://localhost:8766. Mic and online play need http://localhost or https:// (not file://).

## Play
- **Create room** → you land in the squad lobby → share the invite link (`#room=CODE`) → friends **Join** and tap **READY** → host taps **START**.
- After a match everyone sees the results; the host taps **Back to lobby** for the next round.
- Phones: **⚙** (in game or in the lobby) lets you drag, resize and fade every button; the layout is saved on the phone.
- **Practice solo** plays with 3 AI bots.
- WASD move, Shift sprint, Space jump, mouse aim and shoot, R reload, 1/2 rifle/pistol,
  E (hold) revive a downed teammate, M mute, V push-to-talk.
- Voice is proximity chat: teammates get quieter and pan left/right with distance and direction.
- Shoot red barrels to explode them. Yellow crates refill ammo. Downed players bleed out in 30 s
  unless a teammate revives them; dead players return when the wave is cleared.

Test options: `?fakemic=1` (test tone instead of a microphone), `?bots=N` (host adds N bots).

## How it works
- The **host's browser** runs the zombies, health, waves and props, and sends snapshots 20×/s.
- Each player moves their own character locally (no input lag) and reports shots; the host applies damage.
- Zombie ragdolls are cosmetic: every browser simulates its own.
- PeerJS's free public server only introduces the browsers; game data and voice go directly between them.
  Very strict networks (some offices/colleges) may block direct connections and would need a TURN relay.

## Code layout
- `src/sim/`: physics, town data, zombies + pathfinding, bots, host rules, ragdolls, weapons (no rendering)
- `src/net/`: room (PeerJS), host/client sessions, snapshot interpolation
- `src/voice/`: voice chat
- `src/render/`: Three.js scene, town meshes, characters, effects, camera
- `src/ui/`, `src/input/`, `src/game/`: lobby/HUD, controls, the per-player game loop
- `vendor/`: pinned three 0.187.0, rapier3d-compat 0.21.0, peerjs 1.5.5

## Next stages
2. Roles (medic, engineer, soldier, scout), looting, day/night, bigger hordes.
3. More town, drivable car, barricades, generator and radio-tower missions.
4. Open-world areas, boss zombies, saved progress.
