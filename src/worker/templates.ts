import type { TemplatePayload } from './store';

export interface BuiltinTemplate {
  id: string;
  name: string;
  description: string;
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

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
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
