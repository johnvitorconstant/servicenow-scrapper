import { contextBridge, ipcRenderer } from 'electron'

export type SnCredentials = {
  instanceUrl: string
  username: string
  password: string
}

export type TableRow = {
  name: string
  label: string
  scopeKey: string
}

/** Alinhado ao parâmetro `sysparm_display_value` da Table API. */
export type DisplayValueMode = 'value' | 'display' | 'all'

export type ExportFormat = 'json' | 'xml'

export type DownloadPayload = SnCredentials & {
  tableName: string
  limit: number
  encodedQuery: string
  outputDir: string
  displayValueMode: DisplayValueMode
  /** Se true, a API devolve o atributo `link` em campos de referência (`sysparm_exclude_reference_link=false`). */
  includeReferenceLink: boolean
  exportFormat: ExportFormat
}

const snapi = {
  listTables: (cred: SnCredentials): Promise<TableRow[]> =>
    ipcRenderer.invoke('sn:list-tables', cred),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('sn:pick-folder'),
  download: (payload: DownloadPayload): Promise<{ root: string; count: number }> =>
    ipcRenderer.invoke('sn:download', payload),
}

contextBridge.exposeInMainWorld('snapi', snapi)
