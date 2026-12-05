import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { normalizeRoomCode, sanitizeNickname } from '../shared/protocol.ts'
import { DEFAULT_LOOK, isRobotLook, randomLook } from '../shared/robots.ts'
import { RoomError, RoomManager } from './rooms.ts'

const look = DEFAULT_LOOK

/** A room with two ready players. */
function readyRoom(rooms = new RoomManager()) {
  const room = rooms.createRoom()
  const { player: ana } = rooms.joinRoom(room.code, 'Ana', look)
  const { player: bob } = rooms.joinRoom(room.code, 'Bob', look)
  ana.ready = true
  bob.ready = true
  return { rooms, room, ana, bob }
}

describe('RoomManager', () => {
  it('creates a room owned by the host screen, with no players', () => {
    const rooms = new RoomManager()
    const room = rooms.createRoom()
    assert.match(room.code, /^[A-Z2-9]{4}$/)
    assert.equal(room.players.size, 0)
    assert.equal(rooms.toPublic(room).hostConnected, true)
  })

  it('never exposes player or host tokens publicly', () => {
    const rooms = new RoomManager()
    const room = rooms.createRoom()
    const { player } = rooms.joinRoom(room.code, 'Ana', look)
    const json = JSON.stringify(rooms.toPublic(room))
    assert.ok(!json.includes(player.token))
    assert.ok(!json.includes(room.hostToken))
  })

  it('joins by code, case-insensitively', () => {
    const rooms = new RoomManager()
    const room = rooms.createRoom()
    rooms.joinRoom(room.code.toLowerCase(), 'Bob', look)
    assert.equal(room.players.size, 1)
  })

  it('rejects unknown rooms, duplicate nicknames, full rooms and started games', () => {
    const rooms = new RoomManager({ maxPlayers: 2 })
    const room = rooms.createRoom()
    assert.throws(() => rooms.joinRoom('ZZZZ', 'Bob', look), RoomError)
    const { player: ana } = rooms.joinRoom(room.code, 'Ana', look)
    assert.throws(() => rooms.joinRoom(room.code, ' ana ', look), /nickname/)
    const { player: bob } = rooms.joinRoom(room.code, 'Bob', look)
    assert.throws(() => rooms.joinRoom(room.code, 'Cid', look), /full/)
    ana.ready = bob.ready = true
    rooms.startGame(room, ana.id)
    rooms.removePlayer(room, bob.id)
    assert.throws(() => rooms.joinRoom(room.code, 'Dee', look), /already started/)
  })

  it('validates nickname and look', () => {
    const rooms = new RoomManager()
    const room = rooms.createRoom()
    assert.throws(() => rooms.joinRoom(room.code, '', look), /nickname/)
    assert.throws(() => rooms.joinRoom(room.code, 'x'.repeat(17), look), /nickname/)
    assert.throws(() => rooms.joinRoom(room.code, 'Ana', { ...look, hair: 'mohawk' }), /character/)
    assert.throws(() => rooms.joinRoom(room.code, 'Ana', null), /character/)
  })

  it('enforces the room limit', () => {
    const rooms = new RoomManager({ maxRooms: 1 })
    rooms.createRoom()
    assert.throws(() => rooms.createRoom(), /full/)
  })

  it('lets any player start once everyone is ready and the host screen is connected', () => {
    const rooms = new RoomManager()
    const room = rooms.createRoom()
    const { player: ana } = rooms.joinRoom(room.code, 'Ana', look)
    assert.match(rooms.startBlocker(room)!, /at least 2/)
    const { player: bob } = rooms.joinRoom(room.code, 'Bob', look)
    rooms.setReady(room, ana, true)
    assert.match(rooms.startBlocker(room)!, /Bob to be ready/)
    rooms.setReady(room, bob, true)
    room.hostConnected = false
    assert.match(rooms.startBlocker(room)!, /host screen/)
    room.hostConnected = true
    bob.connected = false
    assert.match(rooms.startBlocker(room)!, /reconnect/)
    bob.connected = true
    assert.throws(() => rooms.startGame(room, 'not-a-player'), /not in this room/)
    rooms.startGame(room, bob.id)
    assert.equal(room.phase, 'in-game')
    assert.equal(room.match?.phase, 'strategy')
    assert.equal(room.match?.fighters.size, 2)
  })

  it('returns everyone to the lobby when the match ends', () => {
    const { rooms, room, ana } = readyRoom()
    rooms.startGame(room, ana.id)
    rooms.endMatch(room)
    assert.equal(room.phase, 'lobby')
    assert.equal(room.match, null)
    assert.ok([...room.players.values()].every((p) => !p.ready))
  })

  it('keeps the room when players leave, and removes them from the match', () => {
    const { rooms, room, ana, bob } = readyRoom()
    rooms.startGame(room, ana.id)
    rooms.removePlayer(room, bob.id)
    assert.equal(room.players.size, 1)
    assert.equal(room.match?.fighters.has(bob.id), false)
    rooms.removePlayer(room, ana.id)
    assert.equal(rooms.getRoom(room.code), room)
  })

  it('authenticates player and host sessions by token', () => {
    const rooms = new RoomManager()
    const room = rooms.createRoom()
    const { player } = rooms.joinRoom(room.code, 'Ana', look)
    assert.equal(rooms.authenticate(room.code, player.id, player.token).player, player)
    assert.throws(() => rooms.authenticate(room.code, player.id, 'wrong'), RoomError)
    assert.throws(() => rooms.authenticate(room.code, 'nobody', player.token), RoomError)
    assert.equal(rooms.authenticateHost(room.code, room.hostToken), room)
    assert.throws(() => rooms.authenticateHost(room.code, player.token), RoomError)
    assert.throws(() => rooms.authenticateHost(room.code, undefined), RoomError)
  })

  it('updates looks only in the lobby and keeps nicknames unique', () => {
    const { rooms, room, ana, bob } = readyRoom()
    rooms.updatePlayer(room, bob, { look: { ...look, accessory: 'crown' } })
    assert.equal(bob.look.accessory, 'crown')
    assert.throws(() => rooms.updatePlayer(room, bob, { nickname: 'ANA' }), /nickname/)
    rooms.startGame(room, ana.id)
    assert.throws(() => rooms.updatePlayer(room, bob, { look }), /lobby/)
  })

  it('kicks players only in the lobby', () => {
    const { rooms, room, ana, bob } = readyRoom()
    rooms.kick(room, bob.id)
    assert.equal(room.players.size, 1)
    assert.throws(() => rooms.kick(room, bob.id), /not in the room/)
    const { player: cid } = rooms.joinRoom(room.code, 'Cid', look)
    cid.ready = true
    rooms.startGame(room, ana.id)
    assert.throws(() => rooms.kick(room, cid.id), /lobby/)
  })
})

describe('shared validation', () => {
  it('normalizes room codes', () => {
    assert.equal(normalizeRoomCode(' ab2c '), 'AB2C')
    assert.equal(normalizeRoomCode('AB0C'), null) // 0 is not in the alphabet
    assert.equal(normalizeRoomCode('ABC'), null)
    assert.equal(normalizeRoomCode(42), null)
  })

  it('sanitizes nicknames', () => {
    assert.equal(sanitizeNickname('  Robo   Rita '), 'Robo Rita')
    assert.equal(sanitizeNickname('Ne​o'), 'Neo')
    assert.equal(sanitizeNickname('   '), null)
    assert.equal(sanitizeNickname({}), null)
  })

  it('accepts every random look', () => {
    for (let i = 0; i < 50; i++) assert.ok(isRobotLook(randomLook()))
  })
})
