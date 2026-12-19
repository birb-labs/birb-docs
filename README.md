# Birb Docs

Documentation workspace for Birb Labs projects. Write pages in Markdown with diagrams, charts, math, runnable code, API tests and simulators, organize them in projects, and control who can read or edit each one.

Languages: [English](README.md) | [Portugues (Brasil)](docs/README.pt-BR.md) | [Espanol](docs/README.es.md)

Live site: https://docs.birblabs.com

## Features

- Markdown editor with live preview, edit history and restore (per page or for a whole project)
- Mermaid diagrams, Chart.js charts, KaTeX math, callouts, runnable JavaScript and Python, API tester, parameter simulators, sandboxed HTML demos
- Comments anchored to a text passage or block
- Roles: root (cannot be deleted), administrator, editor, reader
- User groups with access to projects, project groups or categories
- Password, TOTP, passkeys, recovery codes and Google sign-in
- Per-project CSS theme (administrators), public share links
- Project templates (documentation plus starter code)
- MCP server and personal access tokens for reading and editing content from tools

## Stack

Cloudflare Workers, Hono, D1, React, Vite, CodeMirror, TypeScript.

## Develop

```bash
pnpm install
pnpm exec wrangler d1 migrations apply birb-docs --local
pnpm build
pnpm dev            # worker on :8787
pnpm dev:web        # Vite on :5173, proxies /api and /mcp
```

The first request creates the root user. Its initial password must be changed at first sign-in.

## Tests

```bash
pnpm typecheck
pnpm test                     # unit tests
BASE_URL=http://localhost:8787 ROOT_PASSWORD=... pnpm test:smoke   # end to end API checks
```

## Deploy

```bash
pnpm exec wrangler d1 create birb-docs      # put the id in wrangler.jsonc
pnpm exec wrangler d1 execute birb-docs --remote --file migrations/0001_init.sql
pnpm build && pnpm deploy
```

Optional secrets for Google sign-in: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (redirect URI `https://<domain>/api/auth/google/callback`).

## MCP

Create an access token in Profile, then:

```bash
claude mcp add --transport http birb-docs https://docs.birblabs.com/mcp --header "Authorization: Bearer <token>"
```

## License

MIT
