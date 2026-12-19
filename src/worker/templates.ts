import type { TemplatePayload } from './store';

export interface BuiltinTemplate {
  id: string;
  name: string;
  description: string;
  kind?: string;
  payload: TemplatePayload;
}

const overview = (what: string) => `# Overview

${what}

## Goals

- State what this project is for in one sentence.
- List who uses it.

## Status

| Area | State |
| --- | --- |
| Design | Draft |
| Implementation | Not started |

> [!NOTE]
> Edit this page with the pencil button in the top bar. Every save is kept in the history.
`;

const architecture = `# Architecture

Describe the parts of the system and how they talk to each other.

\`\`\`mermaid
flowchart LR
  user[User] --> app[Application]
  app --> db[(Database)]
\`\`\`

## Components

| Component | Responsibility |
| --- | --- |
| Application | Main logic |
| Database | Persistent state |
`;

const decisions = `# Technical decisions

Record each decision with its context, the options considered and the reason for the choice.

## Decision 1: title

- **Context:** what forced a choice.
- **Options:** A, B, C.
- **Decision:** B.
- **Why:** the reasons, and what was given up.
`;

const testing = `# Testing

## Required checks

1. Type check
2. Unit tests
3. Manual smoke test

\`\`\`bash
pnpm typecheck
pnpm test
\`\`\`
`;

const techPages = (name: string) => [
  { slug: 'overview', title: 'Visão geral', content: `# Visão geral\n\nO que é ${name}, para que serve e onde se encaixa.\n\n## Em resumo\n\n- Criador e licença:\n- Versão estável atual:\n- Site oficial:\n` },
  { slug: 'install', title: 'Instalação', content: '# Instalação\n\nComo instalar em cada sistema e como confirmar que funcionou.\n\n```bash\n# comandos de instalação\n```\n' },
  { slug: 'basics', title: 'Fundamentos e sintaxe', content: '# Fundamentos e sintaxe\n\nConceitos essenciais, sintaxe e exemplos mínimos.\n' },
  { slug: 'techniques', title: 'Técnicas e dicas', content: '# Técnicas e dicas\n\nPadrões, armadilhas comuns e atalhos de produtividade.\n' },
  { slug: 'internals', title: 'Funcionamento interno', content: '# Funcionamento interno\n\nComo funciona por dentro, quando isso estiver disponível.\n' },
  { slug: 'references', title: 'Referências', content: '# Referências\n\n- Documentação oficial\n- Livros e cursos\n' },
];

const devicePages = [
  { slug: 'overview', title: 'Visão geral', content: '# Visão geral\n\n| Campo | Valor |\n| --- | --- |\n| Nome | |\n| Modelo | |\n| Data de aquisição | |\n| Característica física | |\n' },
  { slug: 'hardware', title: 'Hardware', content: '# Hardware\n\n| Componente | Detalhes |\n| --- | --- |\n| Processador | |\n| Memória | |\n| Armazenamento | |\n| Placa de vídeo | |\n\n## Entradas e saídas\n\n## Bateria\n' },
  { slug: 'display-keyboard', title: 'Tela e teclado', content: '# Tela e teclado\n\n## Tela\n\n## Teclado\n' },
  { slug: 'network', title: 'Rede', content: '# Rede\n\n| Interface | MAC | IP | Rede |\n| --- | --- | --- | --- |\n' },
  { slug: 'system', title: 'Sistema e firmware', content: '# Sistema e firmware\n\n## BIOS e UEFI\n\n## Sistema operacional\n\n## Drivers\n' },
  { slug: 'software', title: 'Softwares e configurações', content: '# Softwares e configurações\n\n## Instalados\n\n## Configurações\n' },
  { slug: 'notes', title: 'Problemas e notas', content: '# Problemas conhecidos e notas\n\n## Problemas conhecidos\n\n## Notas\n' },
];

const thirdPartyPages = [
  { slug: 'overview', title: 'Visão geral', content: '# Visão geral\n\nO que é, quem mantém e por que importa para os nossos projetos.\n' },
  { slug: 'structure', title: 'Estrutura e arquivos', content: '# Estrutura e arquivos\n\nOnde ficam instalação, dados, configurações e logs em cada sistema.\n' },
  { slug: 'extending', title: 'Extensão e integração', content: '# Extensão e integração\n\nAPIs, plugins, mods, formatos abertos e limites.\n' },
  { slug: 'notes', title: 'Notas e problemas conhecidos', content: '# Notas e problemas conhecidos\n' },
];

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  { id: 'tpl-tech', kind: 'tech', name: 'Technology', description: 'Overview, install, fundamentals, techniques and internals.', payload: { pages: techPages('a tecnologia'), files: [] } },
  { id: 'tpl-device', kind: 'device', name: 'Device', description: 'Hardware, display, keyboard, network, firmware, software and notes.', payload: { pages: devicePages, files: [] } },
  { id: 'tpl-third-party', kind: 'third_party', name: 'Third-party project', description: 'Overview, structure, extension points and notes.', payload: { pages: thirdPartyPages, files: [] } },
  {
    id: 'tpl-blank',
    name: 'Blank project',
    description: 'A single empty home page.',
    payload: { pages: [{ slug: 'home', title: 'Home', content: '# Home\n\nStart writing here.\n' }], files: [] },
  },
  {
    id: 'tpl-software',
    name: 'Software project',
    description: 'Overview, architecture, technical decisions and testing pages.',
    payload: {
      pages: [
        { slug: 'overview', title: 'Overview', content: overview('What this software does and why it exists.') },
        { slug: 'architecture', title: 'Architecture', content: architecture },
        { slug: 'decisions', title: 'Technical decisions', content: decisions },
        { slug: 'testing', title: 'Testing', content: testing },
      ],
      files: [{ path: 'README.md', content: '# Project\n\nShort description and how to run it.\n' }],
    },
  },
  {
    id: 'tpl-millennium-plugin',
    name: 'Millennium plugin',
    description: 'Docs and starter files for a Steam Millennium plugin (millennium.toml, Lua backend, TSX frontend).',
    payload: {
      pages: [
        { slug: 'overview', title: 'Overview', content: overview('A plugin for Steam, loaded by Millennium.') },
        {
          slug: 'getting-started',
          title: 'Getting started',
          content: `# Getting started

You need Millennium, Git and Bun. Start Steam with the \`-dev\` flag to open the developer tools on port 8080.

\`\`\`bash
git clone https://github.com/SteamClientHomebrew/PluginTemplate my-plugin
cd my-plugin
bun install
bun run build
\`\`\`

The build installs the plugin into your Millennium plugins folder. Enable it in Millennium settings.

Starter files are in the **Files** tab of this project.
`,
        },
        { slug: 'architecture', title: 'Architecture', content: architecture },
        { slug: 'decisions', title: 'Technical decisions', content: decisions },
        { slug: 'testing', title: 'Testing', content: testing },
      ],
      files: [
        {
          path: 'millennium.toml',
          content: `[plugin]
id = "com.example.my-plugin"
name = "My Plugin"
version = "0.1.0"
author = "Your Name"
description = "What the plugin does."

[backend]
entry = "backend/main.lua"
sources = ["backend/**/*.lua"]

[frontend]
entry = "frontend/index.tsx"

[compiler]
output_path = "auto"
`,
        },
        {
          path: 'package.json',
          content: `{
  "scripts": {
    "dev": "./node_modules/.bin/starlight watch",
    "build": "./node_modules/.bin/starlight pack",
    "prepare": "./node_modules/.bin/starlight lsp"
  },
  "devDependencies": {
    "@steambrew/starlight": "^1.1.3",
    "@types/react": "19.1.1",
    "@types/react-dom": "19.1.1"
  }
}
`,
        },
        {
          path: 'backend/main.lua',
          content: `local logger = require("logger")
local millennium = require("millennium")

require("rpc_functions")

local function on_load()
    logger:info("Loaded with Millennium " .. millennium.version())
    millennium.ready()
end

local function on_unload()
    logger:info("Unloaded")
end

return {
    on_load = on_load,
    on_unload = on_unload,
}
`,
        },
        {
          path: 'backend/rpc_functions.lua',
          content: `local logger = require("logger")

---@ffi
---@param name string
---@return string
function greet(name)
    logger:info("greet called for " .. name)
    return "Hello, " .. name
end
`,
        },
        {
          path: 'frontend/index.tsx',
          content: `import { definePlugin, Field } from 'millennium';
import { useEffect, useState } from 'react';

const Settings = () => {
	const [message, setMessage] = useState('');

	useEffect(() => {
		backend.greet('Steam').then(setMessage);
	}, []);

	return <Field label="Backend says" description={message} />;
};

export default definePlugin(() => ({
	title: 'My Plugin',
	content: <Settings />,
}));
`,
        },
        { path: '.gitignore', content: 'node_modules\n.millennium\n' },
        { path: 'README.md', content: '# My Plugin\n\nBuilt with Millennium. Run `bun install && bun run build`.\n' },
      ],
    },
  },
  {
    id: 'tpl-worker-api',
    name: 'Cloudflare Worker API',
    description: 'Docs and starter files for an HTTP API on Cloudflare Workers with Hono and D1.',
    payload: {
      pages: [
        { slug: 'overview', title: 'Overview', content: overview('An HTTP API running on Cloudflare Workers.') },
        {
          slug: 'api-reference',
          title: 'API reference',
          content: `# API reference

Try the endpoint below with the **Send** button.

\`\`\`api
GET https://httpbin.org/get
Accept: application/json
\`\`\`
`,
        },
        { slug: 'architecture', title: 'Architecture', content: architecture },
        { slug: 'decisions', title: 'Technical decisions', content: decisions },
        { slug: 'testing', title: 'Testing', content: testing },
      ],
      files: [
        {
          path: 'wrangler.jsonc',
          content: `{
  "name": "my-api",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01"
}
`,
        },
        {
          path: 'src/index.ts',
          content: `import { Hono } from 'hono';

const app = new Hono();

app.get('/healthz', (c) => c.json({ ok: true }));

export default app;
`,
        },
        { path: 'package.json', content: '{\n  "private": true,\n  "type": "module",\n  "scripts": { "dev": "wrangler dev", "deploy": "wrangler deploy" }\n}\n' },
      ],
    },
  },
];
