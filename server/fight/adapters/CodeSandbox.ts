// Runs robot code written by Junie in a QuickJS sandbox (a separate JavaScript engine compiled to WebAssembly).
// The code has no access to Node, files, the network or the game objects: each beat it receives a plain JSON copy
// of the situation and returns an action, which the game validates. Every call has a time limit (endless loops are
// interrupted) and each robot's sandbox has a memory limit. Code is compiled in memory: no files, no restart.

import { getQuickJS, shouldInterruptAfterDeadline, type QuickJSContext, type QuickJSRuntime, type QuickJSWASMModule } from 'quickjs-emscripten'

export const MAX_CODE_LENGTH = 4000
const CALL_TIME_LIMIT_MS = 25
const COMPILE_TIME_LIMIT_MS = 100
const MEMORY_LIMIT_BYTES = 8 * 1024 * 1024
/** After this many failed calls the robot stops using its code for the rest of the match. */
const MAX_FAILURES = 3

let quickjs: QuickJSWASMModule | null = null

/** Loads the WebAssembly sandbox engine. Call once at startup (and before compiling code in tests). */
export async function initSandbox(): Promise<void> {
  quickjs ??= await getQuickJS()
}

/** Language features the robot code must not use. The sandbox has none of the dangerous ones anyway; this keeps
 * generated code simple and rejects anything that looks like an escape attempt before it is even loaded. */
const FORBIDDEN =
  /\b(eval|Function|constructor|prototype|__proto__|__defineGetter__|import|require|process|globalThis|global|window|self|this|fetch|XMLHttpRequest|WebAssembly|setTimeout|setInterval|queueMicrotask|Promise|async|await|yield|Proxy|Reflect|Symbol|Atomics|SharedArrayBuffer|with|debugger|std|os)\b/

/** Why the code isn't acceptable, or null if it passes the static checks. */
export function checkCode(code: string): string | null {
  if (code.length === 0) return 'no code'
  if (code.length > MAX_CODE_LENGTH) return `code is longer than ${MAX_CODE_LENGTH} characters`
  if (!/\bfunction\s+decide\s*\(/.test(code)) return 'code must define function decide(state)'
  // Only real code counts: words inside comments and text strings (e.g. "attack with bomb") are fine.
  const codeOnly = code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, '""')
  if (codeOnly.includes('`')) return 'code may not use template strings'
  const forbidden = FORBIDDEN.exec(codeOnly)
  if (forbidden) return `code uses "${forbidden[1]}", which robot code may not use`
  return null
}

export interface CodeBehavior {
  /** Calls decide(state) with a JSON copy of the state. Returns its (unvalidated) result, or null on any failure. */
  decide(state: unknown): unknown
  /** Whether the code failed too often and is no longer used. */
  readonly broken: boolean
  dispose(): void
}

/** Compiles robot code in its own sandbox. Throws if the code fails the checks or doesn't compile. */
export function compileBehavior(code: string): CodeBehavior {
  if (!quickjs) throw new Error('Sandbox not initialized: call initSandbox() first')
  const problem = checkCode(code)
  if (problem) throw new Error(problem)

  const runtime: QuickJSRuntime = quickjs.newRuntime()
  runtime.setMemoryLimit(MEMORY_LIMIT_BYTES)
  runtime.setMaxStackSize(256 * 1024)
  const context: QuickJSContext = runtime.newContext()
  let disposed = false
  let failures = 0

  const run = (source: string, limitMs: number): string | null => {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + limitMs))
    const result = context.evalCode(source)
    if (result.error) {
      result.error.dispose()
      return null
    }
    const value = context.typeof(result.value) === 'string' ? context.getString(result.value) : ''
    result.value.dispose()
    return value
  }

  // Strict mode, and the robot code can't replace JSON (which the game uses to talk to it).
  if (run(`"use strict";\n${code}\n;typeof decide === "function" ? "ok" : "missing"`, COMPILE_TIME_LIMIT_MS) !== 'ok') {
    context.dispose()
    runtime.dispose()
    throw new Error('code does not compile or does not define decide(state)')
  }

  return {
    get broken() {
      return failures >= MAX_FAILURES
    },
    decide(state) {
      if (disposed || failures >= MAX_FAILURES) return null
      const output = run(`JSON.stringify(decide(${JSON.stringify(state)}))`, CALL_TIME_LIMIT_MS)
      if (output === null) {
        failures++
        return null
      }
      try {
        return JSON.parse(output) as unknown
      } catch {
        failures++
        return null
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      context.dispose()
      runtime.dispose()
    },
  }
}
