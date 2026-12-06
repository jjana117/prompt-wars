# JetBrains Prompt Wars

A multiplayer party game: players build natural-language strategies on their phones, and Junie turns them into tactical robot battles. See [specs.md](specs.md) for the full game design.

**Stack:** React + TypeScript + Vite (client) · Node + Express + Socket.IO (server). The server runs directly with Node's built-in TypeScript support. There's no build step for the server.

## Host a game (one click)

1. Install [Node.js](https://nodejs.org/) 22.18 or newer (once).
2. Double-click **`Start Prompt Wars.bat`** (Windows) or **`Start Prompt Wars.command`** (macOS; on Linux run it from a terminal). From a terminal, `npm run host` does the same.
3. A browser opens on the host screen with a new room and a QR code. Players scan it with their phones, **from any network**.

Keep the window open while you play; close it to stop the game. No `.env` editing: the first start installs everything it needs, and every start builds the game if the code changed and opens a free [Cloudflare Quick Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) so phones can reach your computer (the tunnel tool downloads itself the first time). The tunnel address changes each start. If the tunnel can't open (e.g. no internet), players on the same Wi-Fi can still join.

## Getting started (development)

Requires Node **22.18+**.

```bash
npm install
npm run dev      # starts the game server (port 3001) and Vite (port 5173) together
```

Open http://localhost:5173 on a laptop (or TV) and click **Host on this screen**. The laptop is the big screen: it shows the QR code, who joined, and later the battle. Players scan the QR code with their phones. To test alone, open extra browser tabs as players.

| Script | What it does |
|---|---|
| `npm run dev` | Game server (auto-restarts on change) + Vite dev server with hot reload |
| `npm run build` | Type-checks everything and builds the client into `dist/` |
| `npm run host` | One-click hosting: install/build if needed, start the server with a tunnel, open the host screen |
| `npm start` | Production mode: one server on `PORT` that serves `dist/` and the game |
| `npm test` | Server unit tests (`node --test`) |
| `npm run lint` | ESLint |

## Playing on phones

The server is the meeting point: every phone connects to it, and it relays messages between players. Players need to be able to reach that server:

- **Same Wi-Fi:** works out of the box. Open the game via `localhost` on the host computer. The QR code automatically uses the computer's local-network IP. If it picks the wrong network adapter, set `LAN_HOST`.
- **Different networks:** use the one-click start above (`npm run host`); it opens a tunnel and puts its address in the QR code. During development, set `PUBLIC_URL` in `.env` to your own tunnel or deployment address.

Some public, school and office Wi-Fi networks stop devices from seeing each other. Use a tunnel there.

Optional: copy `.env.example` to `.env` to change settings (`PORT`, `PUBLIC_URL`, `LAN_HOST`, `MIN_PLAYERS`, `MAX_PLAYERS`, `MAX_ROOMS`, `STRATEGY_SECONDS`, `QUIZ_EVERY_BEATS`, `BEAT_MS`).

## Project layout

```
scripts/host.mjs   One-click start (`npm run host`, used by the "Start Prompt Wars" files)
shared/            Code used by both server and client
  protocol.ts      Socket.IO event types, room/player/match shapes, validation helpers
  strategy.ts      Prompt Builder blocks, strategy validation, strategy → prompt sentence
  quiz.ts          Brain Boost quiz rules (+ quizQuestions.ts)
  robots.ts        Mascot cosmetics catalog (colors, hair, accessories)
  robotSvg.ts      Renders a robot look to an SVG string / data URL (React, Phaser, …)
server/
  index.ts         Express + Socket.IO entry point
  rooms.ts         RoomManager: rooms, players, ready state, starting/ending matches (pure logic, unit-tested)
  match.ts         Match state: prompting/battle phases, strategies, quiz rewards, results (pure logic, unit-tested)
  fight/           Battle engine (domain rules, action selection, beat simulation) and arena maps
  lobby.ts         Socket.IO handlers: host screen, players, match phase timers, reconnects
  quiz/            Brain Boost quiz timing and socket handlers
  network.ts       LAN IP detection and the public address (PUBLIC_URL or the tunnel)
  tunnel.ts        Cloudflare Quick Tunnel for `--tunnel` (downloads cloudflared on first use)
src/
  lobby/           Home screen, mascot customizer, useLobby hook (all client state + actions)
  host/            Big screen: lobby (QR code + players) and match (Phaser arena, HP, phase, quiz banner, results)
  fight/           Phaser battle canvas and arena art
  player/          Phone: lobby (customize, ready, start), prompt builder, battle HUD
  features/quiz/   Quiz overlay shown on phones
  components/      RobotAvatar, MascotModel, HealthBar, QrCode, countdown
  net/             Socket connection and browser storage
```

## How a game flows

1. **Host screen (laptop/TV)** creates the room. It is not a player: it shows the room code, the QR code and who has joined, and can remove players.
2. **Phones** join with the code, pick a nickname, customize their mascot and press **I'm ready!** Once everyone (at least 2) is ready, **any player** can press **Start game**.
3. **Prompting** (up to 3 minutes, once): each phone shows the Prompt Builder (playstyle, target, weapon, low-HP behavior, up to 2 movement preferences) plus an optional free-text **orders** box, combined into one sentence. Locking in is final, and the battle starts as soon as everyone has locked in. When time runs out, whatever each player has selected is locked in for them (the phone keeps the server up to date); players with nothing selected get a balanced default.
4. **Battle**: the battle engine (`server/fight`) plays one beat every 1.35 s on the server, and the host screen draws it in the Phaser arena with each player's mascot. Phones show your own health large and the others small. Every 6 beats the battle **pauses for a Brain Boost quiz** on the phones of players still standing (knocked-out players can't answer); the first correct answer heals 2 HP.
5. The battle ends when one robot is left (or after 60 beats, highest HP wins). Everyone sees the winner and final HP, and the host presses **Back to lobby** to play again (or **End match** at any time).

Other details:

- One server hosts many games at once. Each game is a **room** with a 4-character code (no `0/O/1/I`). Rooms hold 2–6 players by default.
- Every tab keeps a session token, so a page reload or a dropped connection reclaims the same place (host or player). Lobby seats are held for 30 s after a disconnect; mid-match, players keep their robot until the match ends. If the host screen is gone for 60 s, the room closes.
- Mascot looks and strategies are validated on the server. Strategies stay private: other players only see whether you have locked in.

### Junie plans the robots

When a player locks in **with their own orders**, the server sends their prompt sentence plus the arena, robot positions, HP and weapon stats to **Junie** (JetBrains' AI agent, via the Junie CLI in non-interactive mode). Junie answers with a plan (approach, weapon, target, low-HP behavior, movement), up to 4 "if → then" rules the robot checks every beat (e.g. "if my HP ≤ 4, take cover"; see `server/fight/application/TacticRules.ts`), and a one-line reason, which that robot fights with. The battle starts once everyone has locked in and Junie has answered (about 10–16 s; requests for all players run in parallel). If the prompting window ends first, the battle waits up to 25 s more for Junie (it starts as soon as Junie answers).

- **Blocks only:** players who didn't write orders don't wait for Junie; their robot follows the blocks with the local planner, as before.
- **Fallback:** if Junie isn't installed, isn't signed in, is too slow or returns something invalid, that robot uses the local rules (`LocalPlanner`), so the game always works, also offline.
- **Setup:** install the Junie CLI, run `junie` once and choose **Continue with JetBrains account** (free Junie Lite works). The server finds Junie automatically (standalone install, `PATH`, or the copy installed by a JetBrains IDE) and logs `[junie] Robots are planned by Junie` on start. `JUNIE_PATH` points to a specific executable; `JUNIE_ENABLED=false` turns Junie off.
- **Safety:** Junie runs in an empty temporary folder with instructions not to use tools, so it can't change project files.
- Code: `server/fight/adapters/JuniePlanner.ts` (task, CLI call, answer validation) and `requestJuniePlan` in `server/lobby.ts`.

### Battle engine

- `server/fight/` is the battle engine: arena, robots, weapons, action selection and beat resolution. `server/fight/application/battle.ts` runs beats for any number of robots; the multiplayer match (`server/match.ts`) and the single-screen preview (`src/fight/combatPreview.ts`) both use it.
- The arenas are in `server/fight/maps.ts`: 2 maps for 1v1, 3 for 3–4 players and 3 for 5–6 players. Each match picks a random arena that fits the player count, and each arena has its own spawn layout per player count.
- To see the arenas, run `npm run dev` and open http://localhost:5173/maps-preview.html. Every map has a **Watch a game** button that plays a bot-vs-bot match on the real engine (`src/mapsPreview.tsx`, `src/simulation.ts`).
- Pacing (prompting time, beat speed, quiz frequency, beat limit) is in `DEFAULT_MATCH_RULES` (`server/match.ts`); `STRATEGY_SECONDS`, `QUIZ_EVERY_BEATS` and `BEAT_MS` in `.env` override it.

The arena and customization preview render the same 3D mascot from `createMascotModel(player.look)` in `shared/mascotModel.ts`. The model returns triangle positions, normals, and material colors in world units, with Y up and the face pointing toward +Z. React can render it through `MascotModel` in `src/components`. For flat UI portraits, use `robotDataUrl(player.look)` from `shared/robotSvg.ts`.
