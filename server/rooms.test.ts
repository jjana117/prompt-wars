import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { normalizeRoomCode, sanitizeNickname } from '../shared/protocol.ts'
import { DEFAULT_LOOK, isRobotLook, randomLook } from '../shared/robots.ts'
import { RoomError, RoomManager } from './rooms.ts'

const look = DEFAULT_LOOK

describe('RoomManager', () => {
  it('creates a room with the creator as host', () => {
    const rooms = new RoomManager()
    const { room, player } = rooms.createRoom('Ana', look)
    assert.match(room.code, /^[A-Z2-9]{4}$/)
    assert.equal(room.hostId, player.id)
    assert.equal(rooms.toPublic(room).players.length, 1)
  })

  it('never exposes player tokens publicly', () => {
    const rooms = new RoomManager()
    const { room, player } = rooms.createRoom('Ana', look)
    assert.ok(!JSON.stringify(rooms.toPublic(room)).includes(player.token))
  })

  it('joins by code, case-insensitively', () => {
    const rooms = new RoomManager()
    const { room } = rooms.createRoom('Ana', look)
    rooms.joinRoom(room.code.toLowerCase(), 'Bob', look)
    assert.equal(room.players.size, 2)
  })

  it('rejects unknown rooms, duplicate nicknames, full rooms and started games', () => {
    const rooms = new RoomManager({ maxPlayers: 2 })
    const { room, player: host } = rooms.createRoom('Ana', look)
    assert.throws(() => rooms.joinRoom('ZZZZ', 'Bob', look), RoomError)
    assert.throws(() => rooms.joinRoom(room.code, ' ana ', look), /nickname/)
    const { player: bob } = rooms.joinRoom(room.code, 'Bob', look)
    assert.throws(() => rooms.joinRoom(room.code, 'Cid', look), /full/)
    rooms.removePlayer(room, bob.id)
    rooms.joinRoom(room.code, 'Bob', look).player.ready = true
    rooms.startGame(room, host.id)
    assert.throws(() => rooms.joinRoom(room.code, 'Dee', look), /already started/)
  })

  it('validates nickname and look', () => {
    const rooms = new RoomManager()
    assert.throws(() => rooms.createRoom('', look), /nickname/)
    assert.throws(() => rooms.createRoom('x'.repeat(17), look), /nickname/)
    assert.throws(() => rooms.createRoom('Ana', { ...look, hair: 'unknown' }), /robot/)
    assert.throws(() => rooms.createRoom('Ana', { ...look, accessory: 'unknown' }), /robot/)
    assert.throws(() => rooms.createRoom('Ana', null), /robot/)
  })

  it('enforces the room limit', () => {
    const rooms = new RoomManager({ maxRooms: 1 })
    rooms.createRoom('Ana', look)
    assert.throws(() => rooms.createRoom('Bob', look), /full/)
  })

  it('only lets the host start once everyone is ready', () => {
    const rooms = new RoomManager()
    const { room, player: host } = rooms.createRoom('Ana', look)
    assert.match(rooms.startBlocker(room)!, /at least 2/)
    const { player: bob } = rooms.joinRoom(room.code, 'Bob', look)
    assert.match(rooms.startBlocker(room)!, /Bob to be ready/)
    rooms.setReady(room, bob, true)
    assert.throws(() => rooms.startGame(room, bob.id), /Only the host/)
    bob.connected = false
    assert.match(rooms.startBlocker(room)!, /reconnect/)
    bob.connected = true
    rooms.startGame(room, host.id)
    assert.equal(room.phase, 'in-game')
  })

  it('transfers host to a connected player and deletes empty rooms', () => {
    const rooms = new RoomManager()
    const { room, player: host } = rooms.createRoom('Ana', look)
    const { player: bob } = rooms.joinRoom(room.code, 'Bob', look)
    const { player: cid } = rooms.joinRoom(room.code, 'Cid', look)
    bob.connected = false
    rooms.removePlayer(room, host.id)
    assert.equal(room.hostId, cid.id)
    rooms.removePlayer(room, bob.id)
    assert.equal(rooms.removePlayer(room, cid.id), null)
    assert.equal(rooms.rooms.size, 0)
  })

  it('authenticates sessions by token', () => {
    const rooms = new RoomManager()
    const { room, player } = rooms.createRoom('Ana', look)
    assert.equal(rooms.authenticate(room.code, player.id, player.token).player, player)
    assert.throws(() => rooms.authenticate(room.code, player.id, 'wrong'), RoomError)
    assert.throws(() => rooms.authenticate(room.code, 'nobody', player.token), RoomError)
  })

  it('updates looks only in the lobby and keeps nicknames unique', () => {
    const rooms = new RoomManager()
    const { room, player: host } = rooms.createRoom('Ana', look)
    const { player: bob } = rooms.joinRoom(room.code, 'Bob', look)
    const customized = { palette: 'ocean', hair: 'quiff', accessory: 'glasses' } as const
    rooms.updatePlayer(room, bob, { look: customized })
    assert.deepEqual(rooms.toPublic(room).players.find((p) => p.id === bob.id)?.look, customized)
    assert.throws(() => rooms.updatePlayer(room, bob, { nickname: 'ANA' }), /nickname/)
    rooms.setReady(room, bob, true)
    rooms.startGame(room, host.id)
    assert.throws(() => rooms.updatePlayer(room, bob, { look }), /lobby/)
  })

  it('lets only the host kick, and only other players', () => {
    const rooms = new RoomManager()
    const { room, player: host } = rooms.createRoom('Ana', look)
    const { player: bob } = rooms.joinRoom(room.code, 'Bob', look)
    assert.throws(() => rooms.kick(room, bob.id, host.id), /Only the host/)
    assert.throws(() => rooms.kick(room, host.id, host.id), RoomError)
    rooms.kick(room, host.id, bob.id)
    assert.equal(room.players.size, 1)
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
