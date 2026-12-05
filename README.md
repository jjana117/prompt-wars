# Prompt Wars

A multiplayer party game: players build natural-language strategies on their phones, and Junie turns them into tactical robot battles. See [specs.md](specs.md) for the full game design.

**Stack:** React + TypeScript + Vite (client) · Node + Express + Socket.IO (server). The server runs directly with Node's built-in TypeScript support. There's no build step for the server.

## Getting started

Requires Node **22.18+**.

```bash
npm install
npm run dev      # starts the game server (port 3001) and Vite (port 5173) together
```

Open http://localhost:5173, create a game and scan the QR code with a phone.

| Script | What it does |
|---|---|
| `npm run dev` | Game server (auto-restarts on change) + Vite dev server with hot reload |
| `npm run build` | Type-checks everything and builds the client into `dist/` |
| `npm start` | Production mode: one server on `PORT` that serves `dist/` and the game |
| `npm test` | Server unit tests (`node --test`) |
| `npm run lint` | ESLint |

## Playing on phones

The server is the meeting point: every phone connects to it, and it relays messages between players. Players need to be able to reach that server:

- **Same Wi-Fi:** works out of the box. Open the game via `localhost` on the host computer. The QR code automatically uses the computer's local-network IP. If it picks the wrong network adapter, set `LAN_HOST`.
- **Different networks:** expose the dev server with a tunnel or deploy it. For a temporary Cloudflare tunnel, install `cloudflared` on the host computer, then:
  1. Start `cloudflared tunnel --url http://localhost:5173` in a terminal and copy the HTTPS URL it prints.
  2. Copy `.env.example` to `.env` and set `PUBLIC_URL` to that URL, for example `PUBLIC_URL=https://example.trycloudflare.com`.
  3. Start `npm run dev`. Keep both the app and tunnel running, and share the room invite link with players.

A Cloudflare Quick Tunnel URL is temporary and may change each time the tunnel is started. Update `PUBLIC_URL` to the new URL before starting the app again; restarting the app clears in-memory rooms. For a stable URL, use a named tunnel or deploy the app instead. The tunnel tool is installed separately from the project dependencies; see [Cloudflare's installation guide](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).

Some public, school and office Wi-Fi networks stop devices from seeing each other. Use a tunnel there.

Copy `.env.example` to `.env` for all options (`PORT`, `PUBLIC_URL`, `LAN_HOST`, `MIN_PLAYERS`, `MAX_PLAYERS`, `MAX_ROOMS`).

## Project layout

```
shared/            Code used by both server and client
  protocol.ts      Socket.IO event types, room/player shapes, validation helpers
  robots.ts        Mascot cosmetics catalog (colors, hair, accessories)
  robotSvg.ts      Renders a robot look to an SVG string / data URL (React, Phaser, …)
server/
  index.ts         Express + Socket.IO entry point
  rooms.ts         RoomManager: rooms, players, host, ready state (pure logic, unit-tested)
  lobby.ts         Socket.IO handlers for the lobby, reconnects, disconnect grace periods
  network.ts       LAN IP detection and PUBLIC_URL handling
src/
  lobby/           Home screen, lobby screen, robot customizer, useLobby hook
  components/      RobotAvatar, QrCode
  net/             Socket connection and browser storage
```

## Lobby & multiplayer

- One server hosts many games at once. Each game is a **room** with a 4-character code (no `0/O/1/I`).
- The creator is the **host**. Rooms hold 2–4 players by default. The host can remove players and starts the match once everyone is ready.
- Each tab keeps a session token, so a page reload or a dropped connection reclaims the same seat. Lobby seats are held for 30 s after a disconnect. Mid-game rooms survive 2 min with nobody connected. If the host leaves, another player becomes host.
- Players customize the JetBrains mascot in the lobby with colors, hairstyles, and accessories. The server validates these cosmetic choices and shares them with the room.

### Hooking in the game logic

When the host starts a match, the server emits `game:started` to the room and calls `onGameStart(room)` in `server/index.ts`. That's where the battle engine takes over. On the client, `src/lobby/MatchPlaceholder.tsx` is what players see after the start; replace it with the arena / prompt builder.

To draw a player's robot anywhere, use `robotDataUrl(player.look)` from `shared/robotSvg.ts`. For example, in Phaser: `this.load.svg(key, robotDataUrl(look))`.
