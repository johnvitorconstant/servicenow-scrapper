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

export type DisplayValueMode = 'value' | 'display' | 'all'
export type ExportFormat = 'json' | 'xml'

export type DownloadPayload = SnCredentials & {
  tableName: string
  limit: number
  encodedQuery: string
  outputDir: string
  displayValueMode: DisplayValueMode
  includeReferenceLink: boolean
  exportFormat: ExportFormat
}

declare global {
  interface Window {
    snapi: {
      listTables: (cred: SnCredentials) => Promise<TableRow[]>
      pickFolder: () => Promise<string | null>
      download: (payload: DownloadPayload) => Promise<{ root: string; count: number }>
    }
  }
}

export {}
