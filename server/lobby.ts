// Socket.IO wiring: host screen creates the room, players join from phones, customize, ready up and start;
// then a single prompting window on the phones, then the battle (beats played by the battle engine and drawn on the
// host screen) until one robot is left, pausing every few beats for the Brain Boost quiz.

import type { Server, Socket } from 'socket.io'
import type {
  ClientToServerEvents,
  JoinedPayload,
  Result,
  Role,
  RoomState,
  ServerToClientEvents,
} from '../shared/protocol.ts'
import { RoomError } from './errors.ts'
import type { JunieOutcome, JuniePlanRequest } from './fight/adapters/JuniePlanner.ts'
import { cleanOrders, strategyToPrompt } from '../shared/strategy.ts'
import { STARTING_HP } from './fight/domain/combatRules.ts'
import {
  applyJuniePlan,
  awardQuizReward,
  livingFighterIds,
  lockStrategy,
  lockDrafts,
  markPlanPending,
  plansPending,
  playBeat,
  readyForBattle,
  saveDraft,
  startBattle,
  wantsJunie,
} from './match.ts'
import type { Player, Room, RoomManager, Seat } from './rooms.ts'

export interface SocketData {
  roomCode?: string
  role?: Role
  /** Set for players only. */
  playerId?: string
}

export type GameServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>

export interface LobbyOptions {
  /** How long a disconnected player keeps their lobby seat. */
  lobbyGraceMs?: number
  /** How long a room stays open after the host screen disconnects. */
  hostGraceMs?: number
  /** Called once when players start a match. */
  onGameStart?: (room: RoomState) => void
  /** Called whenever a battle phase begins. */
  onBattleStart?: (room: RoomState) => void
  /**
   * Called when the battle pauses for the Brain Boost quiz. Call `resume` once the quiz is over.
   * Without this option the battle doesn't pause.
   */
  onQuizBreak?: (roomCode: string, playerIds: string[], resume: () => void) => void
  /** Called when a battle phase ends, the match ends, or the room closes. Must be idempotent. */
  onBattleEnd?: (roomCode: string) => void
  /** Called when the room is deleted so room-scoped state can be cleaned up. */
  onRoomClosed?: (roomCode: string) => void
  /**
   * Asks Junie to turn a player's prompt into a plan (called when they lock in). Resolve null to use the local
   * rules instead. Without this option every robot uses the local rules.
   */
  planWithJunie?: (request: JuniePlanRequest) => Promise<JunieOutcome | null>
  /** How long the battle may wait for Junie after the prompting window ends. */
  junieWaitMs?: number
}

export interface LobbyController {
  /** Applies the Brain Boost reward (bonus HP) to the first correct player. */
  awardQuizReward: (roomCode: string, quizRoundId: string, playerId: string) => void
}

export const channel = (code: string) => `room:${code}`

export function registerLobby(io: GameServer, rooms: RoomManager, options: LobbyOptions = {}): LobbyController {
  const lobbyGraceMs = options.lobbyGraceMs ?? 30_000
  const hostGraceMs = options.hostGraceMs ?? 60_000
  // Matches the Junie planner's own time limit, so code started at the deadline can still arrive.
  const junieWaitMs = options.junieWaitMs ?? 45_000
  const playerTimers = new Map<string, NodeJS.Timeout>() // playerId -> seat removal
  const hostTimers = new Map<string, NodeJS.Timeout>() // roomCode -> room closing
  const matchTimers = new Map<string, NodeJS.Timeout>() // roomCode -> next beat or phase change

  const clearTimer = (timers: Map<string, NodeJS.Timeout>, key: string) => {
    clearTimeout(timers.get(key))
    timers.delete(key)
  }
  /** Timers don't keep the process alive on their own (the HTTP server does). */
  const later = (fn: () => void, ms: number) => setTimeout(fn, ms).unref()
  const isLive = (room: Room) => rooms.getRoom(room.code) === room
  const broadcast = (room: Room) => io.to(channel(room.code)).emit('room:state', rooms.toPublic(room))
  const playerName = (room: Room) => (id: string) => rooms.nicknameOf(room, id)
  const socketById = (id: string | null) => (id ? io.sockets.sockets.get(id) : undefined)

  // ---------- Match loop ----------

  const rules = rooms.matchRules

  /** Runs `fn` after `delay` unless the room closed or the match ended. Replaces the room's pending match timer. */
  const scheduleMatch = (room: Room, delay: number, fn: () => void) => {
    clearTimer(matchTimers, room.code)
    const match = room.match
    matchTimers.set(
      room.code,
      later(() => {
        matchTimers.delete(room.code)
        if (isLive(room) && room.match && room.match === match) fn()
      }, Math.max(0, delay)),
    )
  }

  /** Strategy phase: players prompt on their phones; the battle starts when time is up (or everyone is ready). */
  const scheduleStrategyEnd = (room: Room) => {
    if (room.match) scheduleMatch(room, room.match.phaseEndsAt - rooms.now(), () => endPromptingWindow(room))
  }

  /** Time's up for prompting. If Junie is still planning someone's robot, give it a little longer. */
  const endPromptingWindow = (room: Room) => {
    const match = room.match
    if (!match || match.phase !== 'strategy') return
    // Whatever players had selected counts as locked in (and their orders still go to Junie).
    if (!match.waitingForJunie) for (const id of lockDrafts(match, playerName(room))) requestJuniePlan(room, id)
    if (plansPending(match) && !match.waitingForJunie) {
      match.waitingForJunie = true
      match.phaseEndsAt = rooms.now() + junieWaitMs
      broadcast(room)
      scheduleMatch(room, junieWaitMs, () => beginBattle(room))
      return
    }
    beginBattle(room)
  }

  /** Sends a locked-in prompt to Junie in the background; the answer becomes that robot's plan. */
  const requestJuniePlan = (room: Room, playerId: string) => {
    const match = room.match
    const fighter = match?.fighters.get(playerId)
    // Only players who wrote their own orders get a Junie plan; blocks alone use the local planner right away.
    if (!options.planWithJunie || !match || !fighter?.strategy || !wantsJunie(fighter)) return
    const robot = (r: (typeof match.battle.robots)[number]) => ({
      id: r.id,
      name: rooms.nicknameOf(room, r.id) ?? 'Robot',
      hp: r.hp,
      position: r.position,
    })
    const self = match.battle.robots.find((r) => r.id === playerId)
    if (!self) return
    markPlanPending(match, playerId)
    options
      .planWithJunie({
        prompt: strategyToPrompt({ ...fighter.strategy, customInstruction: '' }, playerName(room)),
        orders: cleanOrders(fighter.strategy.customInstruction),
        self: robot(self),
        opponents: match.battle.robots.filter((r) => r.id !== playerId).map(robot),
        arena: match.arena,
        arenaRows: match.arenaRows,
        maxHp: STARTING_HP,
      })
      .catch(() => null)
      .then((result) => {
        if (!isLive(room) || room.match !== match || match.phase !== 'strategy') {
          if (result?.kind === 'brain') result.brain.dispose()
          return
        }
        applyJuniePlan(match, playerId, result)
        if (readyForBattle(match) || (match.waitingForJunie && !plansPending(match))) beginBattle(room)
        else broadcast(room)
      })
  }

  const beginBattle = (room: Room) => {
    if (!room.match || room.match.phase !== 'strategy') return
    startBattle(room.match, rooms.now(), rules, playerName(room))
    broadcast(room)
    options.onBattleStart?.(rooms.toPublic(room))
    scheduleMatch(room, rules.beatMs, () => playNextBeat(room))
  }

  const playNextBeat = (room: Room) => {
    const match = room.match
    if (!match || match.phase !== 'battle') return
    const outcome = playBeat(match, rules)

    if (outcome === 'finished') {
      clearTimer(matchTimers, room.code)
      options.onBattleEnd?.(room.code)
      broadcast(room)
      return
    }

    if (outcome === 'quiz' && options.onQuizBreak) {
      match.pausedForQuiz = true
      broadcast(room)
      clearTimer(matchTimers, room.code)
      // Only players whose robot is still standing get the quiz.
      options.onQuizBreak(room.code, livingFighterIds(match), () => {
        if (!isLive(room) || room.match !== match || match.phase !== 'battle' || !match.pausedForQuiz) return
        match.pausedForQuiz = false
        match.phaseEndsAt = rooms.now() + Math.max(1, rules.beatLimit - match.battle.beat) * rules.beatMs
        broadcast(room)
        scheduleMatch(room, rules.beatMs, () => playNextBeat(room))
      })
      return
    }

    broadcast(room)
    scheduleMatch(room, rules.beatMs, () => playNextBeat(room))
  }

  const stopMatch = (room: Room) => {
    clearTimer(matchTimers, room.code)
    options.onBattleEnd?.(room.code)
  }

  /** Ends the match early if nobody is left to fight; starts the battle if everyone left has locked in. */
  const afterFighterLeft = (room: Room) => {
    if (room.phase !== 'in-game' || !room.match) return
    if (room.players.size === 0) {
      stopMatch(room)
      rooms.endMatch(room)
    } else if (room.match.phase === 'strategy' && readyForBattle(room.match)) {
      beginBattle(room)
    }
  }

  // ---------- Connection bookkeeping ----------

  const seatOf = (socket: GameSocket): Seat | null => {
    const { roomCode, playerId, role } = socket.data
    if (role !== 'player' || !roomCode || !playerId) return null
    const room = rooms.getRoom(roomCode)
    const player = room?.players.get(playerId)
    if (!room || !player || player.socketId !== socket.id) return null
    return { room, player }
  }

  const hostRoomOf = (socket: GameSocket): Room | null => {
    const { roomCode, role } = socket.data
    if (role !== 'host' || !roomCode) return null
    const room = rooms.getRoom(roomCode)
    return room && room.hostSocketId === socket.id ? room : null
  }

  const detach = (socket: GameSocket) => {
    if (socket.data.roomCode) void socket.leave(channel(socket.data.roomCode))
    socket.data = {}
  }

  const attachPlayer = (socket: GameSocket, room: Room, player: Player) => {
    clearTimer(playerTimers, player.id)
    player.socketId = socket.id
    player.connected = true
    socket.data = { roomCode: room.code, role: 'player', playerId: player.id }
    void socket.join(channel(room.code))
  }

  const attachHost = (socket: GameSocket, room: Room) => {
    clearTimer(hostTimers, room.code)
    room.hostSocketId = socket.id
    room.hostConnected = true
    socket.data = { roomCode: room.code, role: 'host' }
    void socket.join(channel(room.code))
  }

  /** Kicks out a previous connection that held the same seat (another tab/device). */
  const replacePrevious = (previousId: string | null, socket: GameSocket) => {
    const previous = previousId !== socket.id ? socketById(previousId) : undefined
    if (!previous) return
    detach(previous)
    previous.emit('session:ended', 'This game was opened in another tab or device.')
  }

  const closeRoom = (room: Room, reason: string) => {
    stopMatch(room)
    clearTimer(hostTimers, room.code)
    for (const player of room.players.values()) {
      clearTimer(playerTimers, player.id)
      const playerSocket = socketById(player.socketId)
      if (playerSocket) {
        detach(playerSocket)
        playerSocket.emit('session:ended', reason)
      }
    }
    const hostSocket = socketById(room.hostSocketId)
    if (hostSocket) detach(hostSocket)
    rooms.closeRoom(room)
    options.onRoomClosed?.(room.code)
  }

  const removePlayer = (room: Room, playerId: string) => {
    clearTimer(playerTimers, playerId)
    rooms.removePlayer(room, playerId)
    afterFighterLeft(room)
    broadcast(room)
  }

  const scheduleSeatRemoval = (room: Room, player: Player) => {
    clearTimer(playerTimers, player.id)
    playerTimers.set(
      player.id,
      later(() => {
        playerTimers.delete(player.id)
        if (isLive(room) && room.phase === 'lobby' && !player.connected && room.players.get(player.id) === player) {
          removePlayer(room, player.id)
        }
      }, lobbyGraceMs),
    )
  }

  /** Leaves whatever room this socket is in. A host leaving closes the room. */
  const leave = (socket: GameSocket) => {
    const hostRoom = hostRoomOf(socket)
    const seat = seatOf(socket)
    detach(socket)
    if (hostRoom) closeRoom(hostRoom, 'The host closed the room.')
    else if (seat) removePlayer(seat.room, seat.player.id)
  }

  const joinedPayload = (room: Room, session: JoinedPayload['session']): Result<JoinedPayload> => ({
    ok: true,
    data: { session, room: rooms.toPublic(room) },
  })

  io.on('connection', (socket) => {
    /** Runs a handler, turning RoomErrors into `{ ok: false }` acks. */
    const handle = <T>(ack: unknown, fn: () => Result<T>) => {
      let result: Result<T>
      try {
        result = fn()
      } catch (err) {
        if (!(err instanceof RoomError)) console.error('[lobby]', err)
        result = { ok: false, error: err instanceof RoomError ? err.message : 'Something went wrong.' }
      }
      if (typeof ack === 'function') ack(result)
    }

    const requireSeat = () => {
      const seat = seatOf(socket)
      if (!seat) throw new RoomError("You're not in a room.")
      return seat
    }

    const requireHostRoom = () => {
      const room = hostRoomOf(socket)
      if (!room) throw new RoomError('Only the host screen can do that.')
      return room
    }

    // ----- Host screen -----

    socket.on('host:create', (ack) =>
      handle(ack, () => {
        leave(socket)
        const room = rooms.createRoom(socket.id)
        attachHost(socket, room)
        return joinedPayload(room, { role: 'host', roomCode: room.code, token: room.hostToken })
      }),
    )

    socket.on('host:end-match', (ack) =>
      handle(ack, () => {
        const room = requireHostRoom()
        if (room.phase !== 'in-game') throw new RoomError('No match is running.')
        stopMatch(room)
        rooms.endMatch(room)
        for (const player of room.players.values()) if (!player.connected) scheduleSeatRemoval(room, player)
        broadcast(room)
        return { ok: true, data: null }
      }),
    )

    socket.on('room:kick', (targetId) => {
      const room = hostRoomOf(socket)
      if (!room || typeof targetId !== 'string') return
      try {
        const target = rooms.kick(room, targetId)
        clearTimer(playerTimers, target.id)
        const targetSocket = socketById(target.socketId)
        if (targetSocket) {
          detach(targetSocket)
          targetSocket.emit('session:ended', 'The host removed you from the room.')
        }
        broadcast(room)
      } catch (err) {
        if (!(err instanceof RoomError)) console.error('[lobby]', err)
      }
    })

    // ----- Players -----

    socket.on('room:join', (payload, ack) =>
      handle(ack, () => {
        leave(socket)
        const { room, player } = rooms.joinRoom(payload?.roomCode, payload?.nickname, payload?.look, socket.id)
        attachPlayer(socket, room, player)
        broadcast(room)
        return joinedPayload(room, { role: 'player', roomCode: room.code, playerId: player.id, token: player.token })
      }),
    )

    socket.on('player:update', (payload, ack) =>
      handle(ack, () => {
        const { room, player } = requireSeat()
        rooms.updatePlayer(room, player, { nickname: payload?.nickname, look: payload?.look })
        broadcast(room)
        return { ok: true, data: null }
      }),
    )

    socket.on('player:ready', (ready) => {
      const seat = seatOf(socket)
      if (!seat) return
      rooms.setReady(seat.room, seat.player, ready === true)
      broadcast(seat.room)
    })

    socket.on('game:start', (ack) =>
      handle(ack, () => {
        const { room, player } = requireSeat()
        rooms.startGame(room, player.id)
        scheduleStrategyEnd(room)
        const state = rooms.toPublic(room)
        io.to(channel(room.code)).emit('game:started', state)
        broadcast(room)
        options.onGameStart?.(state)
        return { ok: true, data: null }
      }),
    )

    socket.on('strategy:draft', (strategy) => {
      const seat = seatOf(socket)
      if (seat?.room.match) saveDraft(seat.room.match, seat.player.id, strategy)
    })

    socket.on('strategy:submit', (strategy, ack) =>
      handle(ack, () => {
        const { room, player } = requireSeat()
        if (room.phase !== 'in-game' || !room.match) throw new RoomError('No match is running.')
        lockStrategy(room.match, player.id, strategy, playerName(room))
        requestJuniePlan(room, player.id)
        if (readyForBattle(room.match)) beginBattle(room)
        else broadcast(room)
        return { ok: true, data: null }
      }),
    )

    // ----- Both -----

    socket.on('room:rejoin', (payload, ack) =>
      handle(ack, () => {
        if (payload?.role === 'host') {
          const room = rooms.authenticateHost(payload.roomCode, payload.token)
          if (hostRoomOf(socket) !== room) leave(socket)
          replacePrevious(room.hostSocketId, socket)
          attachHost(socket, room)
          broadcast(room)
          return joinedPayload(room, { role: 'host', roomCode: room.code, token: room.hostToken })
        }
        const seat = rooms.authenticate(payload?.roomCode, payload?.role === 'player' ? payload.playerId : null, payload?.token)
        if (seatOf(socket)?.player !== seat.player) leave(socket)
        replacePrevious(seat.player.socketId, socket)
        attachPlayer(socket, seat.room, seat.player)
        broadcast(seat.room)
        return joinedPayload(seat.room, {
          role: 'player',
          roomCode: seat.room.code,
          playerId: seat.player.id,
          token: seat.player.token,
        })
      }),
    )

    socket.on('room:leave', () => leave(socket))

    socket.on('disconnect', () => {
      const hostRoom = hostRoomOf(socket)
      if (hostRoom) {
        hostRoom.hostConnected = false
        hostRoom.hostSocketId = null
        broadcast(hostRoom)
        hostTimers.set(
          hostRoom.code,
          later(() => {
            hostTimers.delete(hostRoom.code)
            if (isLive(hostRoom) && !hostRoom.hostConnected) closeRoom(hostRoom, 'The host screen disconnected, so the room was closed.')
          }, hostGraceMs),
        )
        return
      }

      const seat = seatOf(socket)
      if (!seat) return
      seat.player.connected = false
      seat.player.socketId = null
      broadcast(seat.room)
      // Mid-match, disconnected players keep their character (and the last strategy) until the match ends.
      if (seat.room.phase === 'lobby') scheduleSeatRemoval(seat.room, seat.player)
    })
  })

  return {
    awardQuizReward: (roomCode, quizRoundId, playerId) => {
      const room = rooms.getRoom(roomCode)
      if (room?.match && awardQuizReward(room.match, quizRoundId, playerId, rooms.matchRules)) broadcast(room)
    },
  }
}
