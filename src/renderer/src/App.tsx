import { useCallback, useMemo, useState } from 'react'
import type { SnCredentials, TableRow } from './snapi'

function readCred(): SnCredentials {
  return {
    instanceUrl: (document.getElementById('f-instance') as HTMLInputElement).value,
    username: (document.getElementById('f-user') as HTMLInputElement).value,
    password: (document.getElementById('f-pass') as HTMLInputElement).value,
  }
}

const PREVIEW_WITHOUT_FILTER = 200
const MAX_FILTER_RESULTS = 500

function matchesTableFilter(t: TableRow, q: string): boolean {
  const n = t.name.toLowerCase()
  const l = t.label.toLowerCase()
  const s = t.scopeKey.toLowerCase()
  return n.includes(q) || l.includes(q) || s.includes(q)
}

export default function App(): JSX.Element {
  const [tables, setTables] = useState<TableRow[]>([])
  const [loadingTables, setLoadingTables] = useState(false)
  const [tableFilter, setTableFilter] = useState('')
  const [selectedName, setSelectedName] = useState('')
  const [limit, setLimit] = useState(100)
  const [encodedQuery, setEncodedQuery] = useState('')
  const [outputDir, setOutputDir] = useState('')
  const [displayValueMode, setDisplayValueMode] = useState<'value' | 'display' | 'all'>('all')
  const [includeReferenceLink, setIncludeReferenceLink] = useState(false)
  const [exportFormat, setExportFormat] = useState<'json' | 'xml'>('json')
  const [downloading, setDownloading] = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const selected = useMemo(
    () => tables.find((t) => t.name === selectedName) ?? null,
    [tables, selectedName],
  )

  const { tableRows, tableListHint } = useMemo(() => {
    if (!tables.length) {
      return { tableRows: [] as TableRow[], tableListHint: '' }
    }
    const q = tableFilter.trim().toLowerCase()
    if (!q) {
      const rows = tables.slice(0, PREVIEW_WITHOUT_FILTER)
      const hint =
        tables.length > PREVIEW_WITHOUT_FILTER
          ? `Showing the first ${PREVIEW_WITHOUT_FILTER} of ${tables.length} tables. Type to filter.`
          : `${tables.length} table(s).`
      return { tableRows: rows, tableListHint: hint }
    }
    const matched = tables.filter((t) => matchesTableFilter(t, q))
    const rows = matched.slice(0, MAX_FILTER_RESULTS)
    let hint = ''
    if (!matched.length) hint = 'No tables match the filter.'
    else if (matched.length > MAX_FILTER_RESULTS)
      hint = `Showing ${MAX_FILTER_RESULTS} of ${matched.length} matches. Narrow the filter.`
    else hint = `${matched.length} match(es).`
    return { tableRows: rows, tableListHint: hint }
  }, [tables, tableFilter])

  const loadTables = useCallback(async () => {
    setMessage(null)
    setLoadingTables(true)
    try {
      const cred = readCred()
      if (!cred.instanceUrl.trim() || !cred.username.trim()) {
        throw new Error('Enter instance URL and username.')
      }
      const list = await window.snapi.listTables(cred)
      setTables(list)
      setSelectedName((prev) => {
        if (!list.length) return ''
        if (list.some((t) => t.name === prev)) return prev
        return list[0].name
      })
      setMessage({ type: 'ok', text: `${list.length} table(s) loaded from sys_db_object.` })
    } catch (e) {
      setTables([])
      setSelectedName('')
      setTableFilter('')
      setMessage({ type: 'err', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setLoadingTables(false)
    }
  }, [])

  const pickFolder = useCallback(async () => {
    setMessage(null)
    const p = await window.snapi.pickFolder()
    if (p) setOutputDir(p)
  }, [])

  const download = useCallback(async () => {
    setMessage(null)
    if (!selected) {
      setMessage({ type: 'err', text: 'Select a table.' })
      return
    }
    if (!outputDir.trim()) {
      setMessage({ type: 'err', text: 'Choose a destination folder.' })
      return
    }
    setDownloading(true)
    try {
      const cred = readCred()
      const { root, count } = await window.snapi.download({
        ...cred,
        tableName: selected.name,
        limit,
        encodedQuery,
        outputDir: outputDir.trim(),
        displayValueMode,
        includeReferenceLink,
        exportFormat,
      })
      setMessage({
        type: 'ok',
        text: `${count} record(s) saved as ${exportFormat.toUpperCase()} (layout: table/scope/title.${exportFormat}) under:\n${root}`,
      })
    } catch (e) {
      setMessage({ type: 'err', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setDownloading(false)
    }
  }, [
    selected,
    limit,
    encodedQuery,
    outputDir,
    displayValueMode,
    includeReferenceLink,
    exportFormat,
  ])

  return (
    <div className="app">
      <h1>SNScrapper</h1>
      <p className="sub">
        Lists tables from <code>sys_db_object</code>, applies an encoded query, and writes{' '}
        <code>folder/&lt;table&gt;/&lt;scope&gt;/&lt;title&gt;.json</code> or <code>.xml</code> — one file per
        record (scope from <code>sys_scope</code>; file name from the record title, Windows-safe).
      </p>

      <section className="panel">
        <h2>ServiceNow</h2>
        <div className="grid2">
          <div>
            <label htmlFor="f-instance">Instance URL</label>
            <input
              id="f-instance"
              type="text"
              placeholder="https://dev12345.service-now.com"
              autoComplete="url"
            />
          </div>
          <div>
            <label htmlFor="f-user">Username</label>
            <input id="f-user" type="text" autoComplete="username" />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="f-pass">Password</label>
            <input id="f-pass" type="password" autoComplete="current-password" />
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-primary" disabled={loadingTables} onClick={loadTables}>
            {loadingTables ? 'Loading…' : 'Load tables'}
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>Export</h2>
        <div className="grid2">
          <div style={{ gridColumn: '1 / -1' }} className="table-picker">
            <label htmlFor="f-table-filter">Table — filter by name, label, or scope</label>
            <input
              id="f-table-filter"
              type="search"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              disabled={!tables.length}
              placeholder={tables.length ? 'e.g. incident, task, x_snc_' : 'Load tables first'}
              autoComplete="off"
              spellCheck={false}
            />
            {tableListHint ? <p className="hint table-picker__hint">{tableListHint}</p> : null}
            <div
              className="table-picker__list"
              role="listbox"
              aria-label="Tables"
              aria-activedescendant={
                selectedName && tableRows.some((r) => r.name === selectedName)
                  ? `tbl-${selectedName}`
                  : undefined
              }
            >
              {!tables.length ? (
                <div className="table-picker__empty">Load tables in the section above.</div>
              ) : !tableRows.length ? (
                <div className="table-picker__empty">Nothing to show.</div>
              ) : (
                tableRows.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    id={`tbl-${t.name}`}
                    role="option"
                    aria-selected={t.name === selectedName}
                    className={`table-picker__row${t.name === selectedName ? ' table-picker__row--active' : ''}`}
                    onClick={() => setSelectedName(t.name)}
                  >
                    <span className="table-picker__label">{t.label}</span>
                    <span className="table-picker__meta">
                      <code>{t.name}</code>
                      <span className="table-picker__scope">{t.scopeKey}</span>
                    </span>
                  </button>
                ))
              )}
            </div>
            {selected ? (
              <p className="hint table-picker__selected">
                Selected: <strong>{selected.label}</strong> (<code>{selected.name}</code>)
              </p>
            ) : null}
            <p className="hint">
              Destination: <code>{outputDir.trim() || '…'}</code>
              {selected ? (
                <>
                  {' '}
                  + <code>{selected.name}</code> / <code>&lt;scope (sys_scope)&gt;</code> /{' '}
                  <code>&lt;title&gt;.json</code> or <code>.xml</code>
                </>
              ) : null}
            </p>
          </div>
          <div>
            <label htmlFor="f-limit">Row limit (max 10000)</label>
            <input
              id="f-limit"
              type="number"
              min={1}
              max={10000}
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value) || 1)}
            />
          </div>
          <div>
            <label htmlFor="f-fmt">File format</label>
            <select
              id="f-fmt"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as 'json' | 'xml')}
            >
              <option value="json">JSON (one file per record)</option>
              <option value="xml">XML (Table API with Accept: application/xml)</option>
            </select>
          </div>
          <div>
            <label htmlFor="f-dv">API field shape (sysparm_display_value)</label>
            <select
              id="f-dv"
              value={displayValueMode}
              onChange={(e) => setDisplayValueMode(e.target.value as 'value' | 'display' | 'all')}
            >
              <option value="value">Value only (raw values / sys_ids)</option>
              <option value="display">Display value only (where applicable)</option>
              <option value="all">Both value and display_value</option>
            </select>
            <p className="hint">Controls how fields appear in the Table API JSON response.</p>
          </div>
          <div className="field-check">
            <label className="field-check__label">
              <input
                type="checkbox"
                checked={includeReferenceLink}
                onChange={(e) => setIncludeReferenceLink(e.target.checked)}
              />
              Include reference <code>link</code> on reference fields
            </label>
            <p className="hint">
              Off = <code>sysparm_exclude_reference_link=true</code> (previous default).
            </p>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="f-query">Encoded query (optional)</label>
            <textarea
              id="f-query"
              value={encodedQuery}
              onChange={(e) => setEncodedQuery(e.target.value)}
              placeholder="e.g. active=true^ORDERBYsys_created_on"
              spellCheck={false}
            />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="f-out">Destination folder</label>
            <div className="row">
              <input id="f-out" type="text" readOnly value={outputDir} placeholder="Click Browse…" />
              <button type="button" className="btn btn-secondary" onClick={pickFolder}>
                Browse…
              </button>
            </div>
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-primary" disabled={downloading} onClick={download}>
            {downloading ? 'Downloading…' : 'Download'}
          </button>
        </div>
        {message ? (
          <div className={`msg ${message.type === 'ok' ? 'ok' : 'err'}`} style={{ whiteSpace: 'pre-wrap' }}>
            {message.text}
          </div>
        ) : null}
      </section>
    </div>
  )
}
