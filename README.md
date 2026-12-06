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

### Junie designs the robot brains (branch `feature/hybrid-junie-codegen`)

When a player locks in, the server asks **Junie** (JetBrains' AI agent, via the Junie CLI in non-interactive mode) to design the robot's brain as a small **state machine written as JSON data**, not code. A brain has 2–8 states. Each state says whom to target (closest, weakest, strongest, the last attacker or an opponent by name), which weapons to prefer, how to move (chase, keep a range, hold, retreat, take cover, go to the center), when to raise the shield, a short line for the screens ("Now: Keep them at range"), and up to 4 rules for switching to another state (e.g. `{"to": "Hide", "when": {"myHpAtMost": 4, "inCover": false}}`).

Every beat the game runs the brain itself (`server/fight/application/StateMachine.ts`): it checks the switch rules of the current state (only after at least 2 beats in it, so the robot doesn't flip-flop), then raises the shield if the state says so, attacks the target with the first preferred weapon that can reach it, or steps toward the movement goal. The same movement limits apply as for every robot. The screens show the list of states with the current one highlighted; the phone can also show the whole brain.

**Every robot gets a Junie brain:** from the blocks plus the player's own orders, or from the blocks alone if they wrote none. Players who never pick anything get the balanced default blocks at the deadline, and Junie designs brains for those too. If Junie rejects the orders, it still designs a brain from the blocks alone (the player sees why the orders were rejected).

**Validation and one repair round:** the server checks the brain (`server/fight/application/brainFormat.ts`): known fields and values only, unique state names, a valid start, existing switch targets, conditions with allowed keys and ranges, and every state reachable. If something is wrong, Junie gets the exact list of problems and its previous brain once to fix them (if at least half of the time budget is left). Junie works in an empty temporary folder and is told not to use any tools.

**Prompt-injection protection, in layers:**
1. **Orders policy** (`shared/ordersPolicy.ts`, checked on the phone while typing *and* on the server): orders must be about battle tactics (movement, positioning, targeting, timing, defending or weapons, including imaginary weapons). Orders that try to change health or lives, become invulnerable/invisible/untouchable, talk to the AI ("ignore previous instructions", "you are now…"), or mention commands, files, links or code are rejected with a reason; *Lock in* stays disabled until they're fixed. At the deadline, rejected orders are dropped and Junie designs the brain from the blocks alone.
2. **Junie's judgement:** the orders are passed as clearly marked untrusted player text, and Junie must first decide whether they are about battle tactics. If not, it says why (the player sees it) and designs the brain from the blocks alone.
3. **The brain is data, not code:** nothing Junie writes is ever run. The validator only accepts the fixed set of targets, weapons, movement goals, shield rules and conditions, so a brain can't express anything outside battle tactics.
4. **The game rules:** the game turns the brain into actions itself and applies the same range, line-of-sight and movement rules as for every robot. A brain can't change HP or become invulnerable.

Timing: designing a brain takes Junie about 20–35 s, so after everyone has locked in the battle may wait for Junie (up to 45 s, `JUNIE_TIMEOUT_MS`). Only if Junie fails or is too slow does the robot fall back to the standard tactics for its blocks (the server log says why).

Code: `server/fight/adapters/JuniePlanner.ts` (task, answer parsing, repair round, CLI call), `server/fight/application/brainFormat.ts` (brain format and validator), `StateMachine.ts` (runs the brain each beat), `shared/ordersPolicy.ts` (orders check).

### Battle engine

- `server/fight/` is the battle engine: arena, robots, weapons, action selection and beat resolution. `server/fight/application/battle.ts` runs beats for any number of robots; the multiplayer match (`server/match.ts`) and the single-screen preview (`src/fight/combatPreview.ts`) both use it.
- The arenas are in `server/fight/maps.ts`: 2 maps for 1v1, 3 for 3–4 players and 3 for 5–6 players. Each match picks a random arena that fits the player count, and each arena has its own spawn layout per player count.
- To see the arenas, run `npm run dev` and open http://localhost:5173/maps-preview.html. Every map has a **Watch a game** button that plays a bot-vs-bot match on the real engine (`src/mapsPreview.tsx`, `src/simulation.ts`).
- Pacing (prompting time, beat speed, quiz frequency, beat limit) is in `DEFAULT_MATCH_RULES` (`server/match.ts`); `STRATEGY_SECONDS`, `QUIZ_EVERY_BEATS` and `BEAT_MS` in `.env` override it.

The arena and customization preview render the same 3D mascot from `createMascotModel(player.look)` in `shared/mascotModel.ts`. The model returns triangle positions, normals, and material colors in world units, with Y up and the face pointing toward +Z. React can render it through `MascotModel` in `src/components`. For flat UI portraits, use `robotDataUrl(player.look)` from `shared/robotSvg.ts`.
