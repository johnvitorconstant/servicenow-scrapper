# SNScrapper

Desktop app (**Electron** + **React**) to list tables from ServiceNow `sys_db_object` and export rows via the **Table API** (`/api/now/table/{table}`) as **JSON** or **XML**, under `table/scope/` with Windows-safe file names.

> **Warning:** you are responsible for credentials and exported data. Do not commit exports or a `.env` with secrets.

## Requirements

- Node.js **18+** (LTS recommended)
- A ServiceNow account with read access to the tables you export

## Install and development

```bash
git clone https://github.com/johnvitorconstant/servicenow-scrapper.git
cd servicenow-scrapper
npm install
npm run dev
```

**DevTools** are closed by default. To open them while developing:

```bash
# Windows PowerShell
$env:ELECTRON_OPEN_DEVTOOLS="1"; npm run dev
```

## Build

```bash
npm run build
```

Output is in `out/`. To ship installers you can add [electron-builder](https://www.electron.build/) yourself.

## Security (summary)

- Prefer **HTTPS** for the instance URL.
- Do **not** put **username or password in the URL**; use the form fields only.
- Exported files may contain **personal or internal data**; treat the destination folder as sensitive.
- Run `npm audit` periodically; upgrading **Electron** may need coordinated changes (see [SECURITY.md](./SECURITY.md)).
- See [SECURITY.md](./SECURITY.md) for vulnerability reporting and threat model.

## License

MIT — see [LICENSE](./LICENSE).
