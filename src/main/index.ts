import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs/promises'
import { XMLBuilder, XMLParser } from 'fast-xml-parser'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

type SnCredentials = {
  instanceUrl: string
  username: string
  password: string
}

type TableRow = {
  name: string
  label: string
  scopeKey: string
}

type DisplayValueMode = 'value' | 'display' | 'all'
type ExportFormat = 'json' | 'xml'

type DownloadPayload = SnCredentials & {
  tableName: string
  limit: number
  encodedQuery: string
  outputDir: string
  displayValueMode: DisplayValueMode
  includeReferenceLink: boolean
  exportFormat: ExportFormat
}

function sysparmDisplayValue(mode: DisplayValueMode): string {
  if (mode === 'value') return 'false'
  if (mode === 'display') return 'true'
  return 'all'
}

const MAX_INSTANCE_URL_LEN = 2048
const MAX_ENCODED_QUERY_LEN = 100_000
const MAX_CREDENTIAL_FIELD = 2048

function normalizeInstanceUrl(raw: string): string {
  let u = raw.trim().replace(/\/$/, '')
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`
  return u.replace(/\/$/, '')
}

/** Rejects dangerous protocols, trivial file:// SSRF, and credentials embedded in the URL. */
function assertInstanceApiBaseUrl(base: string): void {
  if (base.length > MAX_INSTANCE_URL_LEN) {
    throw new Error('Instance URL exceeds the maximum allowed length.')
  }
  let u: URL
  try {
    u = new URL(base)
  } catch {
    throw new Error('Invalid instance URL.')
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new Error('Instance URL must use http or https only.')
  }
  if (!u.hostname) throw new Error('Instance hostname is required (e.g. dev12345.service-now.com).')
  if (u.username || u.password) {
    throw new Error('Do not put username or password in the URL; use the form fields.')
  }
  const pathOnly = u.pathname.replace(/\/$/, '') || ''
  if (pathOnly !== '') {
    throw new Error('Use the instance root URL only, with no path (e.g. https://dev.service-now.com).')
  }
}

function assertValidServiceNowTableName(name: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_]*$/.test(name) || name.length > 120) {
    throw new Error('Invalid table name.')
  }
}

function assertEncodedQueryLength(encodedQuery: string): void {
  if (encodedQuery.length > MAX_ENCODED_QUERY_LEN) {
    throw new Error('Encoded query is too long.')
  }
}

function assertTrimmedNonEmptyString(v: unknown, max: number, label: string): string {
  if (typeof v !== 'string') throw new Error(`${label} is invalid.`)
  const s = v.trim()
  if (!s) throw new Error(`${label} is required.`)
  if (s.length > max) throw new Error(`${label} is too long.`)
  return s
}

function assertResolvedOutputRoot(raw: string): string {
  const s = assertTrimmedNonEmptyString(raw, 4096, 'Destination folder')
  return path.resolve(s)
}

/** Prevents path traversal when writing under the chosen folder (including another drive on Windows). */
function assertPathInsideRoot(root: string, targetPath: string): void {
  const resolvedRoot = path.resolve(root)
  const resolvedTarget = path.resolve(targetPath)
  const rel = path.relative(resolvedRoot, resolvedTarget)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Refusing to write outside the destination folder.')
  }
}

function fieldToString(v: unknown): string {
  if (v == null || v === '') return ''
  if (typeof v === 'string') return v
  if (typeof v === 'object' && v !== null) {
    const o = v as { display_value?: string; value?: string; '#text'?: string }
    if (o.display_value != null && o.display_value !== '') return String(o.display_value)
    if (o.value != null && o.value !== '') return String(o.value)
    if (o['#text'] != null && o['#text'] !== '') return String(o['#text'])
  }
  return String(v)
}

const WIN_INVALID_FILE_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g

/** Windows-safe directory name (no path separators). */
function sanitizeWindowsPathSegment(raw: string, maxLen = 100): string {
  let s = String(raw ?? '').normalize('NFKC')
  s = s.replace(/[\u200B-\u200D\uFEFF]/g, '')
  s = s.replace(/\u202E|\u202D/g, '_')
  s = s.replace(WIN_INVALID_FILE_CHARS, '_')
  s = s.replace(/[/\\]+/g, '_')
  s = s.replace(/\s+/g, '_').trim()
  s = s.replace(/[._]+$/g, '')
  s = s.replace(/_+/g, '_').replace(/^\.+/, '_')
  if (!s) s = 'unknown'
  let base = s.slice(0, maxLen)
  if (isWindowsReservedBaseName(base)) base = `_${base}`
  return base
}

/** Prefer display_value (ServiceNow Table API with sysparm_display_value=all). */
function recordFieldDisplay(v: unknown): string {
  return fieldToString(v).trim()
}

function rawSysId(row: Record<string, unknown>): string {
  const v = row.sys_id
  if (typeof v === 'string') return v.trim()
  if (v && typeof v === 'object') {
    const o = v as { value?: string; '#text'?: string }
    return String(o.value ?? o['#text'] ?? '').trim()
  }
  return ''
}

const TITLE_FIELD_KEYS = [
  'number',
  'name',
  'u_number',
  'title',
  'u_name',
  'sys_name',
  'short_description',
  'u_short_description',
] as const

function recordDisplayTitle(row: Record<string, unknown>): string {
  for (const k of TITLE_FIELD_KEYS) {
    if (!(k in row)) continue
    const t = recordFieldDisplay(row[k])
    if (t) return t
  }
  const sid = rawSysId(row)
  if (sid) return sid
  return 'record'
}

function isWindowsReservedBaseName(stem: string): boolean {
  const n = stem.split('.')[0].toLowerCase()
  if (n === 'con' || n === 'prn' || n === 'aux' || n === 'nul') return true
  if (/^com[1-9]$/.test(n)) return true
  if (/^lpt[1-9]$/.test(n)) return true
  return false
}

/** Windows-safe file base name (no path characters). */
function sanitizeWindowsFileBaseName(raw: string): string {
  let s = String(raw || '').normalize('NFKC')
  s = s.replace(/[\u200B-\u200D\uFEFF]/g, '')
  s = s.replace(/\u202E|\u202D/g, '_')
  s = s.replace(WIN_INVALID_FILE_CHARS, '_')
  s = s.replace(/\s+/g, ' ').trim()
  s = s.replace(/[.\s]+$/g, '')
  s = s.replace(/_+/g, '_').replace(/^\.+/, '_')
  if (!s) s = 'record'
  let base = s.slice(0, 120)
  if (isWindowsReservedBaseName(base)) base = `_${base}`
  return base
}

async function snRequestText(
  url: string,
  username: string,
  password: string,
  accept: 'application/json' | 'application/xml',
): Promise<string> {
  const token = Buffer.from(`${username}:${password}`).toString('base64')
  const res = await fetch(url, {
    headers: {
      Accept: accept,
      Authorization: `Basic ${token}`,
    },
  })
  const text = await res.text()
  if (!res.ok) {
    let msg = text.slice(0, 2000)
    try {
      const j = JSON.parse(text) as { error?: { message?: string; detail?: string } }
      msg = j.error?.message || j.error?.detail || msg
    } catch {
      /* ignore */
    }
    throw new Error(`HTTP ${res.status}: ${msg}`)
  }
  return text
}

async function snRequest<T>(url: string, username: string, password: string): Promise<T> {
  const text = await snRequestText(url, username, password, 'application/json')
  return JSON.parse(text) as T
}

function coerceToObjectArray(v: unknown): Record<string, unknown>[] {
  if (v == null) return []
  if (Array.isArray(v)) {
    return v.filter((x): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x))
  }
  if (typeof v === 'object') return [v as Record<string, unknown>]
  return []
}

function collapseXmlJsValue(v: unknown): unknown {
  if (Array.isArray(v)) {
    if (v.length === 1) return collapseXmlJsValue(v[0])
    return v.map(collapseXmlJsValue)
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const keys = Object.keys(o).filter((k) => !k.startsWith('@_'))
    const hasStruct = o.value !== undefined || o.display_value !== undefined
    if (!hasStruct && keys.length === 1 && keys[0] === '#text') return o['#text']
    if (!hasStruct && keys.every((k) => k === '#text' || k.startsWith('@_'))) {
      return o['#text'] ?? v
    }
    const out: Record<string, unknown> = {}
    for (const [ck, cv] of Object.entries(o)) {
      out[ck] = collapseXmlJsValue(cv)
    }
    return out
  }
  return v
}

function normalizeXmlRecord(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(row)) {
    const c = collapseXmlJsValue(val)
    out[k] = c as unknown
  }
  return out
}

function extractRowsFromTableApiXml(parsed: unknown, tableName: string): Record<string, unknown>[] {
  if (!parsed || typeof parsed !== 'object') return []
  const root = parsed as Record<string, unknown>
  const tryResult = (node: unknown): Record<string, unknown>[] => {
    const arr = coerceToObjectArray(node)
    return arr.map(normalizeXmlRecord)
  }

  if (root.result !== undefined) {
    const rows = tryResult(root.result)
    if (rows.length) return rows
  }
  if (root.response && typeof root.response === 'object') {
    const r = root.response as Record<string, unknown>
    if (r.result !== undefined) {
      const rows = tryResult(r.result)
      if (rows.length) return rows
    }
  }
  const tn = tableName.toLowerCase()
  for (const key of [tableName, tn]) {
    if (root[key] !== undefined) {
      const rows = tryResult(root[key])
      if (rows.length) return rows
    }
  }
  for (const v of Object.values(root)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const sub = v as Record<string, unknown>
      if (sub.result !== undefined) {
        const rows = tryResult(sub.result)
        if (rows.length) return rows
      }
    }
  }
  return []
}

const xmlRecordParser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  isArray: (tagName) => tagName === 'result',
})

const xmlRecordBuilder = new XMLBuilder({
  format: true,
  ignoreAttributes: false,
  suppressEmptyNode: true,
  attributeNamePrefix: '@_',
})

function rowToXmlFileContent(row: Record<string, unknown>): string {
  const body = xmlRecordBuilder.build({ record: row })
  return `<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`
}

function buildUrl(
  instanceUrl: string,
  table: string,
  params: Record<string, string | number | undefined>,
): string {
  const base = normalizeInstanceUrl(instanceUrl)
  const search = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === '') continue
    search.set(k, String(v))
  }
  return `${base}/api/now/table/${encodeURIComponent(table)}?${search.toString()}`
}

ipcMain.handle('sn:list-tables', async (_evt, cred: SnCredentials): Promise<TableRow[]> => {
  const instanceUrl = assertTrimmedNonEmptyString(cred.instanceUrl, MAX_INSTANCE_URL_LEN, 'Instance URL')
  const username = assertTrimmedNonEmptyString(cred.username, MAX_CREDENTIAL_FIELD, 'Username')
  const password = assertTrimmedNonEmptyString(cred.password, MAX_CREDENTIAL_FIELD, 'Password')
  const base = normalizeInstanceUrl(instanceUrl)
  assertInstanceApiBaseUrl(base)
  const pageSize = 10000
  const rows: TableRow[] = []
  let offset = 0
  for (;;) {
    const url = `${base}/api/now/table/sys_db_object?${new URLSearchParams({
      sysparm_fields: 'name,label,sys_scope',
      sysparm_query: 'ORDERBYname',
      sysparm_limit: String(pageSize),
      sysparm_offset: String(offset),
      sysparm_display_value: 'all',
    }).toString()}`
    const data = await snRequest<{ result: Record<string, unknown>[] }>(url, username, password)
    const batch = data.result ?? []
    for (const r of batch) {
      const name = fieldToString(r.name)
      if (!name) continue
      const label = fieldToString(r.label) || name
      const scopeRaw = fieldToString(r.sys_scope)
      const scopeKey = scopeRaw || 'global'
      rows.push({ name, label, scopeKey })
    }
    if (batch.length < pageSize) break
    offset += pageSize
  }
  return rows
})

ipcMain.handle('sn:pick-folder', async (): Promise<string | null> => {
  const r = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
  })
  if (r.canceled || !r.filePaths[0]) return null
  return r.filePaths[0]
})

ipcMain.handle(
  'sn:download',
  async (_evt, payload: DownloadPayload): Promise<{ root: string; count: number }> => {
    const instanceUrl = assertTrimmedNonEmptyString(
      payload.instanceUrl,
      MAX_INSTANCE_URL_LEN,
      'Instance URL',
    )
    const username = assertTrimmedNonEmptyString(payload.username, MAX_CREDENTIAL_FIELD, 'Username')
    const password = assertTrimmedNonEmptyString(payload.password, MAX_CREDENTIAL_FIELD, 'Password')
    const tableName = assertTrimmedNonEmptyString(payload.tableName, 120, 'Table')
    assertValidServiceNowTableName(tableName)
    const encodedQuery =
      typeof payload.encodedQuery === 'string' ? payload.encodedQuery : String(payload.encodedQuery ?? '')
    assertEncodedQueryLength(encodedQuery)
    const displayValueMode = payload.displayValueMode
    const includeReferenceLink = Boolean(payload.includeReferenceLink)
    const exportFormat = payload.exportFormat === 'xml' ? 'xml' : 'json'
    if (displayValueMode !== 'value' && displayValueMode !== 'display' && displayValueMode !== 'all') {
      throw new Error('Invalid display value mode.')
    }

    const limit = Number(payload.limit)
    const cap = Math.min(Math.max(1, Number.isFinite(limit) ? limit : 1), 10000)

    assertInstanceApiBaseUrl(normalizeInstanceUrl(instanceUrl))
    const url = buildUrl(instanceUrl, tableName, {
      sysparm_limit: cap,
      sysparm_query: encodedQuery.trim() || undefined,
      sysparm_display_value: sysparmDisplayValue(displayValueMode),
      sysparm_exclude_reference_link: includeReferenceLink ? 'false' : 'true',
    })
    const root = assertResolvedOutputRoot(payload.outputDir)

    let rows: Record<string, unknown>[]
    if (exportFormat === 'json') {
      const data = await snRequest<{ result: Record<string, unknown>[] }>(url, username, password)
      rows = data.result ?? []
    } else {
      const xmlText = await snRequestText(url, username, password, 'application/xml')
      const parsed = xmlRecordParser.parse(xmlText)
      rows = extractRowsFromTableApiXml(parsed, tableName)
      if (!rows.length && xmlText.replace(/\s/g, '').length > 40) {
        throw new Error(
          'XML response contained no recognizable records (unexpected shape). Try JSON or another instance.',
        )
      }
    }

    const ext = exportFormat === 'json' ? 'json' : 'xml'
    const tableSeg = sanitizeWindowsPathSegment(tableName, 120)
    const usedFileNamesByScope = new Map<string, Set<string>>()

    for (const row of rows) {
      const scopeLabel = recordFieldDisplay(row.sys_scope) || 'global'
      const scopeSeg = sanitizeWindowsPathSegment(scopeLabel, 120)
      const scopeDir = path.join(root, tableSeg, scopeSeg)
      assertPathInsideRoot(root, scopeDir)
      await fs.mkdir(scopeDir, { recursive: true })

      const parentKey = scopeDir.toLowerCase()
      let usedLower = usedFileNamesByScope.get(parentKey)
      if (!usedLower) {
        usedLower = new Set()
        usedFileNamesByScope.set(parentKey, usedLower)
      }

      const baseTitle = recordDisplayTitle(row)
      const sysId = rawSysId(row)
      let stem = sanitizeWindowsFileBaseName(baseTitle)
      let fileName = `${stem}.${ext}`
      let lower = fileName.toLowerCase()
      if (usedLower.has(lower)) {
        const idPart = sysId.replace(/[^a-fA-F0-9]/g, '').slice(0, 32) || 'dup'
        stem = sanitizeWindowsFileBaseName(`${baseTitle}_${idPart}`)
        fileName = `${stem}.${ext}`
        lower = fileName.toLowerCase()
        let n = 2
        while (usedLower.has(lower)) {
          fileName = `${stem}_${n}.${ext}`
          lower = fileName.toLowerCase()
          n += 1
        }
      }
      usedLower.add(lower)

      const filePath = path.join(scopeDir, fileName)
      assertPathInsideRoot(root, filePath)
      const body =
        exportFormat === 'json' ? JSON.stringify(row, null, 2) + '\n' : rowToXmlFileContent(row)
      await fs.writeFile(filePath, body, 'utf8')
    }

    return { root, count: rows.length }
  },
)

function createWindow(): void {
  const win = new BrowserWindow({
    width: 960,
    height: 820,
    show: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
    if (process.env.ELECTRON_OPEN_DEVTOOLS === '1') {
      win.webContents.openDevTools({ mode: 'detach' })
    }
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
