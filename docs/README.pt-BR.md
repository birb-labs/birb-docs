# Birb Docs

Espaco de documentacao dos projetos da Birb Labs. Escreva paginas em Markdown com diagramas, graficos, matematica, codigo executavel, testes de API e simuladores, organize em projetos e controle quem pode ler ou editar cada um.

Idiomas: [English](../README.md) | [Portugues (Brasil)](README.pt-BR.md) | [Espanol](README.es.md)

Site: https://docs.birblabs.com

## Recursos

- Editor Markdown com previa, historico de edicoes e restauracao (por pagina ou do projeto inteiro)
- Diagramas Mermaid, graficos Chart.js, matematica KaTeX, avisos, JavaScript e Python executaveis, testador de API, simuladores com parametros e demos HTML isoladas
- Comentarios ancorados em um trecho ou bloco
- Papeis: root (nao pode ser excluido), administrador, editor e leitor
- Grupos de usuarios com acesso a projetos, grupos de projetos ou categorias
- Senha, TOTP, passkeys, codigos de recuperacao e login com Google
- Tema CSS por projeto (administradores) e links publicos de compartilhamento
- Modelos de projeto (documentacao e codigo inicial)
- Servidor MCP e tokens de acesso para ler e editar conteudo por ferramentas

## Tecnologias

Cloudflare Workers, Hono, D1, React, Vite, CodeMirror, TypeScript.

## Desenvolvimento

```bash
pnpm install
pnpm exec wrangler d1 migrations apply birb-docs --local
pnpm build
pnpm dev
pnpm dev:web
```

A primeira requisicao cria o usuario root. A senha inicial deve ser trocada no primeiro acesso.

## Testes

```bash
pnpm typecheck
pnpm test
BASE_URL=http://localhost:8787 ROOT_PASSWORD=... pnpm test:smoke
```

## Publicacao

```bash
pnpm exec wrangler d1 create birb-docs
pnpm exec wrangler d1 execute birb-docs --remote --file migrations/0001_init.sql
pnpm build && pnpm deploy
```

Segredos opcionais do login com Google: `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.

## Licenca

MIT
