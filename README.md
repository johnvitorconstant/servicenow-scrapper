# SNScrapper

Aplicação desktop (**Electron** + **React**) para listar tabelas via `sys_db_object` no [ServiceNow](https://www.servicenow.com/) e exportar registros pela **Table API** (`/api/now/table/{table}`), em **JSON** ou **XML**, com pastas `tabela/escopo/` e nomes de ficheiro seguros no Windows.

> **Aviso:** credenciais e dados exportados são da sua responsabilidade. Não commite ficheiros exportados nem `.env` com segredos.

## Requisitos

- Node.js **18+** (recomendado LTS)
- Conta ServiceNow com acesso de leitura às tabelas que pretende exportar

## Instalação e desenvolvimento

```bash
git clone https://github.com/johnvitorconstant/servicenow-scrapper.git
cd servicenow-scrapper
npm install
npm run dev
```

Por omissão as **DevTools** não abrem. Para abrir durante o desenvolvimento:

```bash
# Windows PowerShell
$env:ELECTRON_OPEN_DEVTOOLS="1"; npm run dev
```

## Build

```bash
npm run build
```

O output fica em `out/`. Para empacotar instaladores, pode acrescentar [electron-builder](https://www.electron.build/) por conta própria.

## Segurança (resumo)

- Use **HTTPS** na URL da instância.
- Não coloque **utilizador nem palavra-passe na URL**; use só os campos do formulário.
- Os ficheiros exportados podem conter **dados pessoais ou internos**; trate o destino no disco como sensível.
- Execute `npm audit` de vez em quando; atualizar **Electron** pode exigir ajustes (ver [SECURITY.md](./SECURITY.md)).
- Consulte [SECURITY.md](./SECURITY.md) para reportar vulnerabilidades e para o modelo de ameaças.

## Licença

MIT — ver [LICENSE](./LICENSE).
