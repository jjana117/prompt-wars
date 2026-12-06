// One-click start for whoever hosts the game (`npm run host`, or double-click "Start Prompt Wars").
// Installs dependencies and builds the game when needed, starts the server with a Cloudflare tunnel so phones
// on any network can join, and opens the host screen with a new room. No .env editing needed.
// Plain JavaScript on purpose: it must run (and explain the problem) even on a Node version that is too old.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const REQUIRED_NODE = [22, 18]

function fail(message) {
  console.error(`\n  ${message}\n`)
  process.exit(1)
}

function step(message) {
  console.log(`\n> ${message}`)
}

/** Newest modification time of a file, or of any file inside a folder. */
function newest(path) {
  if (!existsSync(path)) return 0
  const stats = statSync(path)
  if (!stats.isDirectory()) return stats.mtimeMs
  return Math.max(0, ...readdirSync(path).map((name) => newest(join(path, name))))
}

function run(command, args, label) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) fail(`${label} failed. See the messages above.`)
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const probe = createServer()
      .once('error', () => resolve(false))
      .once('listening', () => probe.close(() => resolve(true)))
      .listen(port)
  })
}

async function findPort(start) {
  for (let port = start; port < start + 50; port++) if (await isPortFree(port)) return port
  fail(`No free port found between ${start} and ${start + 49}.`)
}

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < REQUIRED_NODE[0] || (major === REQUIRED_NODE[0] && minor < REQUIRED_NODE[1])) {
  fail(`Prompt Wars needs Node.js ${REQUIRED_NODE.join('.')} or newer (you have ${process.versions.node}). Get it from https://nodejs.org/`)
}

console.log('\n  PROMPT WARS: starting the game server…')

// 1. Dependencies: install on the first run, and again whenever package-lock.json changed (e.g. after git pull).
if (newest(join(root, 'package-lock.json')) > newest(join(root, 'node_modules', '.package-lock.json'))) {
  step('Installing dependencies (first start or after an update, this takes a minute)…')
  // npm is a script (npm.cmd on Windows), so it has to go through the shell; one fixed command string, no user input.
  const result = spawnSync('npm install --no-audit --no-fund', { cwd: root, stdio: 'inherit', shell: true })
  if (result.status !== 0) fail('Installing dependencies failed. See the messages above.')
}

// 2. Build the game page if it is missing or older than the source code.
const sources = ['src', 'shared', 'public', 'index.html', 'vite.config.ts'].map((path) => newest(join(root, path)))
if (Math.max(...sources) > newest(join(root, 'dist', 'index.html'))) {
  step('Building the game…')
  run(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'error'], 'Building the game')
}

// 3. Start the server: serves the game, opens the tunnel and the host screen.
const port = process.env.PORT ? Number(process.env.PORT) : await findPort(3001)
step('Starting the server and the tunnel for players on other networks…')
console.log('  Keep this window open while you play. Close it (or press Ctrl+C) to stop the game.\n')
// Settings from .env still apply if someone made one, but nobody has to.
const envFile = existsSync(join(root, '.env')) ? ['--env-file=.env'] : []
const server = spawn(
  process.execPath,
  [...envFile, join('server', 'index.ts'), '--production', '--tunnel', '--open'],
  { cwd: root, stdio: 'inherit', env: { ...process.env, PORT: String(port) } },
)
server.on('exit', (code) => process.exit(code ?? 0))
// Ctrl+C and closing the window reach the server directly, and it shuts the tunnel down itself; just wait for it.
for (const signal of ['SIGINT', 'SIGHUP']) process.on(signal, () => {})
process.on('SIGTERM', () => server.kill('SIGTERM'))
