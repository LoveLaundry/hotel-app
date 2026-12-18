#!/usr/bin/env node
/**
 * Contract check: every HTTP path this portal calls must exist in the backend
 * service that owns it.
 *
 * What it does
 * ------------
 * 1. Loads a snapshot of each FastAPI app's routes (tests/contracts/*.json,
 *    path -> allowed methods) generated from `app.openapi()`.
 * 2. Scans src/ for calls made through the axios instances in
 *    src/api/client.ts (`authApi` -> user-service, `dataApi` -> bill-service),
 *    the GET hooks built on them (useQuery / useCachedQuery), and URL
 *    constants such as LiveTag's identity base.
 * 3. Normalises FastAPI `{param}` and JS `${expr}` placeholders to `*`, drops
 *    query strings, and compares path + HTTP method.
 *
 * Base URLs: authApi is mounted at VITE_USER_API_URL (default `/api/user`) and
 * dataApi at VITE_BILL_URL / VITE_BILL_API_URL (default `/api/bills`). Those
 * prefixes are proxy mount points (nginx rewrite / Vercel rewrite), not part of
 * the service routes, so only the path after them is checked. The public
 * identity link is `/api/i/...` and really is a bill-service route (its router
 * carries the `/api` prefix).
 *
 * `--update` regenerates the snapshots by importing each FastAPI app in its own
 * .venv with placeholder (non-secret) JWT_SECRET/MASTER_KEY values. No database
 * connection is opened: `app.openapi()` only inspects registered routes.
 *
 * Usage: node scripts/contract-check.mjs [--update]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SRC_DIR = join(APP_ROOT, 'src')
const CONTRACT_DIR = join(APP_ROOT, 'tests', 'contracts')
const APP_NAME = basename(APP_ROOT)

/** Axios instances created in src/api/client.ts and the service each reaches. */
const INSTANCE_SERVICE = {
  authApi: 'user-service',
  dataApi: 'bill-service',
}

/** GET-only wrappers whose first argument is the path handed to dataApi.get. */
const QUERY_HOOKS = new Set(['useQuery', 'useCachedQuery', 'useFeatureQuery'])

const SERVICES = {
  'bill-service': {
    dir: process.env.CONTRACT_BILL_SERVICE_DIR ?? resolve(APP_ROOT, '..', 'bill-service'),
    pythonPackage: 'bill_service',
    /** Routes this app can legitimately call (used for the "unused" report). */
    portalPrefixes: ['/client-portal', '/api/i'],
  },
  'user-service': {
    dir: process.env.CONTRACT_USER_SERVICE_DIR ?? resolve(APP_ROOT, '..', 'user-service'),
    pythonPackage: 'user_service',
    portalPrefixes: ['/client', '/auth'],
  },
}

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']

/**
 * Paths the backend deliberately does not serve under the name the app uses.
 * Every entry must carry a reason and is still printed by the check.
 */
const ALLOWED_MISMATCHES = [
  // Example:
  // { service: 'bill-service', method: 'GET', path: '/api/i/*', reason: 'public identity router carries the /api prefix' },
]

const CONFIG_KEYS = ['loginPath', 'statusPath', 'authKind', 'clientType']

// ---------------------------------------------------------------------------
// Small source scanner (no dependencies)
// ---------------------------------------------------------------------------

/** Blank out comments while keeping strings, templates, regexes and offsets. */
function maskComments(source) {
  const out = source.split('')
  const blank = (from, to) => {
    for (let index = from; index < to; index += 1) {
      if (out[index] !== '\n') out[index] = ' '
    }
  }
  const modes = [{ kind: 'code', braceDepth: 0 }]
  let lastSignificant = ''
  let index = 0
  while (index < source.length) {
    const top = modes[modes.length - 1]
    const char = source[index]
    if (top.kind === 'code') {
      if (char === '/' && source[index + 1] === '/') {
        const start = index
        index += 2
        while (index < source.length && source[index] !== '\n') index += 1
        blank(start, index)
        continue
      }
      if (char === '/' && source[index + 1] === '*') {
        const start = index
        index += 2
        while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index += 1
        index = Math.min(source.length, index + 2)
        blank(start, index)
        continue
      }
      if (char === "'" || char === '"' || char === '`') {
        modes.push({ kind: char === '`' ? 'template' : char === "'" ? 'single' : 'double' })
        index += 1
        continue
      }
      if (char === '/' && regexAllowed(lastSignificant)) {
        index += 1
        let inClass = false
        while (index < source.length) {
          const current = source[index]
          if (current === '\\') {
            index += 2
            continue
          }
          if (current === '[') inClass = true
          else if (current === ']') inClass = false
          else if (current === '/' && !inClass) {
            index += 1
            break
          } else if (current === '\n') break
          index += 1
        }
        lastSignificant = 'regex'
        continue
      }
      if (top.braceDepth > 0) {
        if (char === '{') top.braceDepth += 1
        else if (char === '}') {
          top.braceDepth -= 1
          if (top.braceDepth === 0) {
            modes.pop()
            index += 1
            continue
          }
        }
      }
      if (!/\s/.test(char)) lastSignificant = char
      index += 1
      continue
    }
    if (top.kind === 'template') {
      if (char === '\\') {
        index += 2
        continue
      }
      if (char === '`') {
        modes.pop()
        index += 1
        continue
      }
      if (char === '$' && source[index + 1] === '{') {
        modes.push({ kind: 'code', braceDepth: 1 })
        index += 2
        continue
      }
      index += 1
      continue
    }
    if (char === '\\') {
      index += 2
      continue
    }
    if ((top.kind === 'single' && char === "'") || (top.kind === 'double' && char === '"')) {
      modes.pop()
    }
    index += 1
  }
  return out.join('')
}

function regexAllowed(previous) {
  if (!previous || previous === 'regex') return previous !== 'regex'
  return '(,=:[!&|?{};+-*%<>~^'.includes(previous)
}

/** Read a balanced (), [] or {} body starting at `start`; returns body + end. */
function readBalanced(source, start) {
  const open = source[start]
  const close = { '(': ')', '[': ']', '{': '}' }[open]
  if (!close) return { body: '', end: start }
  let index = start + 1
  let depth = 1
  let quote = null
  while (index < source.length) {
    const char = source[index]
    if (quote) {
      if (char === '\\') {
        index += 2
        continue
      }
      if (quote === '`') {
        if (char === '`') quote = null
      } else if (char === quote) {
        quote = null
      }
      index += 1
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
      index += 1
      continue
    }
    if (char === '(' || char === '[' || char === '{') depth += 1
    else if (char === ')' || char === ']' || char === '}') {
      depth -= 1
      if (depth === 0) return { body: source.slice(start + 1, index), end: index }
    }
    index += 1
  }
  return { body: source.slice(start + 1), end: source.length }
}

/** Index of the first top-level character matching `test`, ignoring strings. */
function topLevelIndex(text, test) {
  let depth = 0
  let quote = null
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (char === '\\') {
        index += 1
        continue
      }
      if (quote === '`') {
        if (char === '`') quote = null
      } else if (char === quote) {
        quote = null
      }
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
      continue
    }
    if ('([{'.includes(char)) {
      depth += 1
      continue
    }
    if (')]}'.includes(char)) {
      depth -= 1
      continue
    }
    if (depth === 0 && test(text, index)) return index
  }
  return -1
}

function splitTopLevel(text, separator) {
  const parts = []
  let from = 0
  for (;;) {
    const at = topLevelIndex(text.slice(from), (slice, index) => slice[index] === separator)
    if (at < 0) {
      parts.push(text.slice(from))
      return parts
    }
    parts.push(text.slice(from, from + at))
    from += at + 1
  }
}

function stripOuterParens(text) {
  let value = text.trim()
  while (value.startsWith('(') && value.endsWith(')')) {
    const { end } = readBalanced(value, 0)
    if (end !== value.length - 1) break
    value = value.slice(1, -1).trim()
  }
  return value
}

function unquote(text) {
  const quote = text[0]
  if ((quote !== "'" && quote !== '"') || text[text.length - 1] !== quote) return null
  const body = text.slice(1, -1)
  let out = ''
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]
    if (char !== '\\') {
      out += char
      continue
    }
    const next = body[index + 1]
    index += 1
    if (next === 'n') out += '\n'
    else if (next === 't') out += '\t'
    else if (next === 'r') out += '\r'
    else if (next === undefined) out += '\\'
    else out += next
  }
  return out
}

/** Split a template into literal chunks and ${expression} parts. */
function templateParts(raw) {
  const parts = []
  let literal = ''
  let index = 0
  while (index < raw.length) {
    const char = raw[index]
    if (char === '\\') {
      literal += raw[index + 1] ?? ''
      index += 2
      continue
    }
    if (char === '$' && raw[index + 1] === '{') {
      const { body, end } = readBalanced(raw, index + 1)
      parts.push({ literal })
      parts.push({ expression: body })
      literal = ''
      index = end + 1
      continue
    }
    literal += char
    index += 1
  }
  parts.push({ literal })
  return parts
}

function skipGenerics(source, start) {
  let index = start
  while (index < source.length && /\s/.test(source[index])) index += 1
  if (source[index] !== '<') return index
  let depth = 0
  let quote = null
  while (index < source.length) {
    const char = source[index]
    if (quote) {
      if (char === '\\') {
        index += 2
        continue
      }
      if (char === quote) quote = null
      index += 1
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
      index += 1
      continue
    }
    if (char === '<') depth += 1
    else if (char === '>') {
      depth -= 1
      if (depth === 0) return index + 1
    }
    index += 1
  }
  return index
}

/** Read one JS expression (assignment right-hand side) from `start`. */
function readExpression(source, start) {
  let index = start
  let depth = 0
  let quote = null
  while (index < source.length) {
    const char = source[index]
    if (quote) {
      if (char === '\\') {
        index += 2
        continue
      }
      if (char === quote) quote = null
      index += 1
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
      index += 1
      continue
    }
    if ('([{'.includes(char)) depth += 1
    else if (')]}'.includes(char)) depth -= 1
    else if (depth === 0 && char === ';') break
    else if (depth === 0 && char === '\n') {
      const sofar = source.slice(start, index).trimEnd()
      if (!/[?:+\-*/%&|,=<>]$/.test(sofar) && !sofar.endsWith('=>')) break
    }
    index += 1
  }
  return source.slice(start, index).trim()
}

// ---------------------------------------------------------------------------
// Path resolution
// ---------------------------------------------------------------------------

function resolveExpr(rawExpr, scope, config, seen = new Set()) {
  const expr = stripOuterParens(rawExpr)
  if (!expr || seen.has(expr)) return []
  const nextSeen = new Set(seen).add(expr)

  // `(...).replace(/\/+$/, '')` / `.trim()` / `.toString()`
  const dot = topLevelIndex(expr, (text, index) => text[index] === '.')
  if (dot > 0) {
    const tail = expr.slice(dot + 1)
    const call = /^(replace|replaceAll|trim|toString|toUpperCase|toLowerCase)\s*\(/.exec(tail)
    if (call) {
      return resolveExpr(expr.slice(0, dot), scope, config, nextSeen)
    }
  }

  const quoted = unquote(expr)
  if (quoted !== null) return [quoted]

  if (expr.startsWith('`') && expr.endsWith('`')) {
    const parts = templateParts(expr.slice(1, -1))
    let results = ['']
    for (const part of parts) {
      if (part.literal !== undefined) {
        results = results.map((value) => value + part.literal)
        continue
      }
      let values = resolveExpr(part.expression, scope, config, nextSeen)
      if (values.length === 0) values = ['*']
      const next = []
      for (const prefix of results) {
        for (const value of values) next.push(prefix + value)
      }
      results = next.slice(0, 50)
    }
    return results
  }

  const identifier = /^[A-Za-z_$][\w$]*$/.exec(expr)
  if (identifier) {
    const values = scope.get(expr) ?? []
    return values.flatMap((value) => resolveExpr(value, scope, config, nextSeen))
  }

  const member = /^appConfig\.(\w+)$/.exec(expr)
  if (member) return config.has(member[1]) ? [config.get(member[1])] : []

  // Ternary: pick a branch when the condition is a known appConfig flag.
  const question = topLevelIndex(
    expr,
    (text, index) => text[index] === '?' && text[index + 1] !== '?' && text[index + 1] !== '.',
  )
  if (question > 0) {
    let depth = 0
    let quote = null
    let colon = -1
    let nested = 0
    for (let index = question + 1; index < expr.length; index += 1) {
      const char = expr[index]
      if (quote) {
        if (char === '\\') index += 1
        else if (char === quote) quote = null
        continue
      }
      if (char === "'" || char === '"' || char === '`') {
        quote = char
        continue
      }
      if ('([{'.includes(char)) depth += 1
      else if (')]}'.includes(char)) depth -= 1
      else if (depth === 0 && char === '?') nested += 1
      else if (depth === 0 && char === ':') {
        if (nested === 0) {
          colon = index
          break
        }
        nested -= 1
      }
    }
    if (colon > 0) {
      const condition = expr.slice(0, question).trim()
      const whenTrue = expr.slice(question + 1, colon)
      const whenFalse = expr.slice(colon + 1)
      const flag = /^appConfig\.(\w+)\s*===\s*'([^']*)'$/.exec(condition)
      if (flag && config.has(flag[1])) {
        return resolveExpr(config.get(flag[1]) === flag[2] ? whenTrue : whenFalse, scope, config, nextSeen)
      }
      return [
        ...resolveExpr(whenTrue, scope, config, nextSeen),
        ...resolveExpr(whenFalse, scope, config, nextSeen),
      ]
    }
  }

  // `a ?? b` / `a || b`
  for (const operator of ['??', '||']) {
    const at = topLevelIndex(expr, (text, index) => text.startsWith(operator, index))
    if (at > 0) {
      return [
        ...resolveExpr(expr.slice(0, at), scope, config, nextSeen),
        ...resolveExpr(expr.slice(at + operator.length), scope, config, nextSeen),
      ]
    }
  }

  // String concatenation.
  const plus = topLevelIndex(expr, (text, index) => text[index] === '+')
  if (plus > 0) {
    const left = resolveExpr(expr.slice(0, plus), scope, config, nextSeen)
    const right = resolveExpr(expr.slice(plus + 1), scope, config, nextSeen)
    if (left.length && right.length) {
      const joined = []
      for (const a of left) for (const b of right) joined.push(a + b)
      return joined
    }
  }

  // Last resort: every string literal inside the expression.
  const literals = []
  let index = 0
  while (index < expr.length) {
    const char = expr[index]
    if (char !== "'" && char !== '"' && char !== '`') {
      index += 1
      continue
    }
    if (char === '`') {
      const end = expr.indexOf('`', index + 1)
      if (end < 0) break
      for (const part of templateParts(expr.slice(index + 1, end))) {
        if (part.literal) literals.push(part.literal)
      }
      index = end + 1
      continue
    }
    let end = index + 1
    while (end < expr.length) {
      if (expr[end] === '\\') {
        end += 2
        continue
      }
      if (expr[end] === char) break
      end += 1
    }
    const value = unquote(expr.slice(index, end + 1))
    if (value !== null) literals.push(value)
    index = end + 1
  }
  return literals
}

// ---------------------------------------------------------------------------
// Path normalisation and service ownership
// ---------------------------------------------------------------------------

function normalizePath(raw) {
  let path = String(raw).trim()
  path = path.replace(/^https?:\/\/[^/]+/i, '')
  path = path.split(/[?#]/)[0]
  path = path.replace(/\$\{[^}]*\}/g, '*')
  path = path.replace(/\{[^}/]+\}/g, '*')
  path = path.replace(/\/+/g, '/')
  if (path.length > 1) path = path.replace(/\/+$/, '')
  return path
}

/** Segment-wise comparison: `*` stands for a FastAPI `{param}` or a JS `${...}`. */
function pathMatches(called, backend) {
  const left = called.split('/')
  const right = backend.split('/')
  if (left.length !== right.length) return false
  return left.every((segment, index) => segment === right[index] || segment === '*' || right[index] === '*')
}

/**
 * Which service a bare path belongs to. `/api` is the same-origin proxy prefix:
 * `/api/i/*` is bill-service's public identity router (it carries /api itself),
 * while `/api/user` and `/api/bills` are only client mount points and are not
 * service routes.
 */
function serviceForPath(path) {
  if (path.startsWith('/client/auth')) return 'user-service'
  if (path.startsWith('/client-portal')) return 'bill-service'
  if (path.startsWith('/api/i')) return 'bill-service'
  return null
}

// ---------------------------------------------------------------------------
// Snapshot generation / loading
// ---------------------------------------------------------------------------

function pythonSnippet(packageName) {
  return [
    'import json, sys',
    `from ${packageName}.main import app`,
    'methods = {"get", "post", "put", "patch", "delete", "head", "options"}',
    'routes = {}',
    'for path, item in app.openapi()["paths"].items():',
    '    verbs = sorted(key.upper() for key in item if key in methods)',
    '    if verbs:',
    '        routes[path] = verbs',
    'with open(sys.argv[1], "w", encoding="utf-8") as handle:',
    '    json.dump(routes, handle, sort_keys=True)',
  ].join('\n')
}

function generateSnapshot(id) {
  const service = SERVICES[id]
  if (!existsSync(join(service.dir, 'src'))) {
    fail(`Cannot regenerate ${id}: ${service.dir} has no src directory (set CONTRACT_${id.toUpperCase().replace(/-/g, '_')}_DIR).`)
  }
  const venvPython = join(service.dir, '.venv', 'bin', 'python')
  const python = existsSync(venvPython) ? venvPython : 'python3'
  mkdirSync(CONTRACT_DIR, { recursive: true })
  const tmpFile = join(CONTRACT_DIR, `.tmp-${id}.json`)
  const result = spawnSync(python, ['-c', pythonSnippet(service.pythonPackage), tmpFile], {
    cwd: service.dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PYTHONPATH: 'src',
      // Placeholders only: importing the app must never need real secrets, and
      // no database connection is made just to read app.openapi().
      JWT_SECRET: process.env.JWT_SECRET || 'contract-check-placeholder',
      MASTER_KEY: process.env.MASTER_KEY || 'contract-check-placeholder',
    },
  })
  if (result.status !== 0 || !existsSync(tmpFile)) {
    if (existsSync(tmpFile)) unlinkSync(tmpFile)
    const detail = (result.stderr || result.stdout || `exit ${result.status}`).trim()
    fail(`Could not generate the ${id} snapshot:\n${detail}`)
  }
  const routes = JSON.parse(readFileSync(tmpFile, 'utf8'))
  unlinkSync(tmpFile)
  const snapshot = {
    service: id,
    source: 'FastAPI app.openapi() from src (placeholder env, no database connection)',
    routes,
  }
  writeFileSync(join(CONTRACT_DIR, `${id}.json`), `${JSON.stringify(snapshot, null, 2)}\n`)
  console.log(`  updated tests/contracts/${id}.json (${Object.keys(routes).length} routes)`)
}

function loadSnapshots() {
  const snapshots = new Map()
  for (const id of Object.keys(SERVICES)) {
    const file = join(CONTRACT_DIR, `${id}.json`)
    if (!existsSync(file)) fail(`Missing ${relative(APP_ROOT, file)}. Run: npm run contract:update`)
    const data = JSON.parse(readFileSync(file, 'utf8'))
    const routes = new Map()
    for (const [path, methods] of Object.entries(data.routes ?? {})) {
      const key = normalizePath(path)
      const verbs = routes.get(key) ?? new Set()
      for (const method of methods) verbs.add(String(method).toUpperCase())
      routes.set(key, verbs)
    }
    snapshots.set(id, routes)
  }
  return snapshots
}

function fail(message) {
  console.error(message)
  process.exit(2)
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------

function walk(directory) {
  const files = []
  for (const entry of readdirSync(directory).sort()) {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) files.push(...walk(path))
    else if (/\.(ts|tsx)$/.test(entry)) files.push(path)
  }
  return files
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length
}

function collectConsts(masked) {
  const scope = new Map()
  const pattern = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g
  let match
  while ((match = pattern.exec(masked))) {
    const name = match[1]
    const value = readExpression(masked, match.index + match[0].length)
    if (!value) continue
    const values = scope.get(name) ?? []
    if (!values.includes(value)) values.push(value)
    scope.set(name, values)
  }
  return scope
}

function collectConfig() {
  const file = join(SRC_DIR, 'config', 'app.ts')
  const config = new Map()
  if (!existsSync(file)) return config
  const source = readFileSync(file, 'utf8')
  for (const key of CONFIG_KEYS) {
    const match = new RegExp(`\\b${key}\\s*:\\s*'([^']*)'`).exec(source)
    if (match) config.set(key, match[1])
  }
  return config
}

function readFirstArgument(masked, openIndex) {
  const { body } = readBalanced(masked, openIndex)
  return splitTopLevel(body, ',')[0].trim()
}

function collectEntries(file, source, masked, scope, config) {
  const entries = []
  const origin = (index) => `${relative(APP_ROOT, file)}:${lineOf(source, index)}`
  const add = (entry) => {
    const path = normalizePath(entry.path)
    if (!path.startsWith('/') || path === '/') return
    entries.push({ ...entry, path })
  }

  const instances = Object.keys(INSTANCE_SERVICE).join('|')
  const clientCall = new RegExp(`(?<![\\w.$])(${instances})\\s*\\.\\s*(get|post|put|patch|delete|request)\\b`, 'g')
  let match
  while ((match = clientCall.exec(masked))) {
    const [, instance, verb] = match
    let index = skipGenerics(masked, match.index + match[0].length)
    while (index < masked.length && /\s/.test(masked[index])) index += 1
    if (masked[index] !== '(') continue
    const argument = readFirstArgument(masked, index)
    if (!argument) continue
    const service = INSTANCE_SERVICE[instance]
    if (verb === 'request') {
      // Only simple `{ url: '...', method: '...' }` configs are understood.
      const url = /\burl\s*:\s*([^,}]+)/.exec(argument)
      const method = /\bmethod\s*:\s*'([^']+)'/.exec(argument)
      if (!url) continue
      for (const path of resolveExpr(url[1], scope, config)) {
        add({ service, method: (method?.[1] ?? 'GET').toUpperCase(), path, origin: origin(match.index), via: `${instance}.request` })
      }
      continue
    }
    for (const path of resolveExpr(argument, scope, config)) {
      add({ service, method: verb.toUpperCase(), path, origin: origin(match.index), via: `${instance}.${verb}` })
    }
  }

  const hooks = [...QUERY_HOOKS].join('|')
  const hookCall = new RegExp(`(?<![\\w.$])(${hooks})\\b`, 'g')
  while ((match = hookCall.exec(masked))) {
    let index = skipGenerics(masked, match.index + match[0].length)
    while (index < masked.length && /\s/.test(masked[index])) index += 1
    if (masked[index] !== '(') continue
    const argument = readFirstArgument(masked, index)
    if (!argument) continue
    for (const path of resolveExpr(argument, scope, config)) {
      add({ service: 'bill-service', method: 'GET', path, origin: origin(match.index), via: match[1] })
    }
  }

  return entries
}

/** URL-ish constants (bases, hrefs) that are not already covered by a call. */
function collectConstantEntries(entries, scope, config) {
  const covered = new Set(entries.map((entry) => `${entry.service}|${entry.path}`))
  const extras = []
  for (const [name, expressions] of scope) {
    if (!/(base|url|href|src|path)$/i.test(name)) continue
    for (const expression of expressions) {
      for (const value of resolveExpr(expression, scope, config)) {
        const path = normalizePath(value)
        const service = serviceForPath(path)
        if (!service || path === '/' || path.endsWith('/')) continue
        if (covered.has(`${service}|${path}`)) continue
        extras.push({ service, method: 'GET', path, origin: `constant ${name}`, via: name })
      }
    }
  }
  return extras
}

function clientBasePaths(scope, config) {
  const bases = new Map()
  for (const name of Object.keys(INSTANCE_SERVICE)) {
    for (const expression of scope.get(name) ?? []) {
      if (!/^createApiClient\s*\(/.test(expression)) continue
      const open = expression.indexOf('(')
      const argument = readFirstArgument(expression, open)
      for (const value of resolveExpr(argument, scope, config)) {
        if (value.startsWith('/')) {
          bases.set(name, value)
          break
        }
      }
    }
  }
  return bases
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const update = process.argv.includes('--update')
  const list = process.argv.includes('--list')
  console.log(`Contract check for ${APP_NAME}`)

  if (update) {
    for (const id of Object.keys(SERVICES)) generateSnapshot(id)
  }

  const snapshots = loadSnapshots()
  const config = collectConfig()
  const entries = []
  const bases = new Map()

  for (const file of walk(SRC_DIR)) {
    const source = readFileSync(file, 'utf8')
    const masked = maskComments(source)
    const scope = collectConsts(masked)
    for (const [name, base] of clientBasePaths(scope, config)) bases.set(name, base)
    entries.push(...collectEntries(file, source, masked, scope, config))
    entries.push(...collectConstantEntries(entries, scope, config))
  }

  // Deduplicate identical path+method pairs while keeping every origin.
  const checked = new Map()
  for (const entry of entries) {
    const key = `${entry.service} ${entry.method} ${entry.path}`
    const existing = checked.get(key)
    if (existing) existing.origins.push(entry.origin)
    else checked.set(key, { ...entry, origins: [entry.origin] })
  }

  const missing = []
  const usedByService = new Map()
  for (const entry of checked.values()) {
    const routes = snapshots.get(entry.service)
    if (!routes) continue
    const candidates = [...routes.entries()].filter(([path]) => pathMatches(entry.path, path))
    const methods = candidates.length
      ? new Set(candidates.flatMap(([, verbs]) => [...verbs]))
      : null
    if (methods?.has(entry.method)) {
      if (list) console.log(`    ${entry.service} ${entry.method} ${entry.path}`)
      const used = usedByService.get(entry.service) ?? new Set()
      for (const [path, verbs] of candidates) if (verbs.has(entry.method)) used.add(path)
      usedByService.set(entry.service, used)
      continue
    }
    const allowed = ALLOWED_MISMATCHES.find(
      (item) => item.service === entry.service && item.method === entry.method && normalizePath(item.path) === entry.path,
    )
    if (allowed) {
      console.log(`  allowed ${entry.service} ${entry.method} ${entry.path} (${allowed.reason})`)
      continue
    }
    missing.push({ ...entry, methods })
  }

  const clientSummary = [...bases.entries()]
    .map(([name, base]) => `${name} -> ${base} (${INSTANCE_SERVICE[name]})`)
    .join(', ')
  const snapshotSummary = [...snapshots.entries()].map(([id, routes]) => `${id} ${routes.size} routes`).join(', ')

  console.log(`  clients   ${clientSummary || '(no client bases found)'}`)
  console.log(`  snapshots ${snapshotSummary} (tests/contracts)`)
  console.log(`  scanned   ${entries.length} request sites, ${checked.size} unique path+method pairs`)
  console.log(`  matched   ${checked.size - missing.length}`)
  console.log(`  missing   ${missing.length}`)

  for (const entry of missing) {
    const detail = entry.methods
      ? `method ${entry.method} not allowed (backend has ${[...entry.methods].join(', ')})`
      : 'path not found in backend'
    console.log(`    MISSING ${entry.service} ${entry.method} ${entry.path} [${detail}]`)
    for (const origin of entry.origins) console.log(`            at ${origin} via ${entry.via}`)
  }

  console.log('')
  console.log('  unused backend routes (not called by this app):')
  for (const [id, routes] of snapshots) {
    const used = usedByService.get(id) ?? new Set()
    const unused = [...routes.entries()].filter(([path]) => !used.has(path))
    console.log(`    ${id}: ${unused.length}/${routes.size}`)
    const portalPrefixes = SERVICES[id].portalPrefixes
    const portal = unused.filter(([path]) => portalPrefixes.some((prefix) => path.startsWith(prefix)))
    for (const [path, methods] of portal.slice(0, 100)) {
      console.log(`      ${[...methods].join(',')} ${path}`)
    }
    if (portal.length > 100) console.log(`      ... ${portal.length - 100} more`)
  }

  if (missing.length) {
    console.error(`\nContract check failed: ${missing.length} call(s) do not exist in the backend.`)
    process.exit(1)
  }
  console.log('\nContract check passed.')
}

main()
