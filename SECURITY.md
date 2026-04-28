# Security policy

## Supported versions

Only the latest commit on the default branch is considered for security fixes. This is a small volunteer-maintained project.

## Reporting a vulnerability

Please **do not** open a public GitHub issue for undisclosed security vulnerabilities.

Instead, use one of these options:

1. Open a **private security advisory** on GitHub (Repository → Security → Advisories), if enabled for the repository, or  
2. Contact the maintainers through a private channel they publish in the repository README or profile.

Include enough detail to reproduce the issue (steps, version of the app, OS, and whether it involves malicious input, local file access, or network behaviour).

## Design notes (threat model)

- **Credentials** (instance URL, user, password) are sent from the renderer to the **main process** over Electron IPC only for each operation. They are **not** written to disk or logs by this app. You are still responsible for protecting your machine, screen sharing, and any **exported JSON/XML files** (they may contain sensitive data).
- **Basic authentication** is used against your ServiceNow instance. Prefer **HTTPS** and follow your organisation’s password / MFA policies. OAuth is not implemented in this version.
- **URL validation** in the main process restricts the instance URL to `http`/`https`, rejects userinfo in the URL, and rejects path segments on the host (root URL only), to reduce misuse as an open redirect or generic HTTP client.
- **Path traversal**: export paths are resolved and checked so writes stay under the chosen destination folder.
- **Renderer hardening**: `contextIsolation`, `sandbox`, no `nodeIntegration`, and `webSecurity` are enabled on `BrowserWindow`.

## Supply chain

Run `npm audit` regularly. Upgrading **Electron** and **Vite** often requires coordinated bumps (see `electron-vite` compatibility); use Dependabot PRs as a queue to test in `npm run dev` / `npm run build` before merging.
