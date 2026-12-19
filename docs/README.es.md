# Birb Docs

Espacio de documentacion de los proyectos de Birb Labs. Escribe paginas en Markdown con diagramas, graficos, matematicas, codigo ejecutable, pruebas de API y simuladores, organizalas en proyectos y controla quien puede leer o editar cada uno.

Idiomas: [English](../README.md) | [Portugues (Brasil)](README.pt-BR.md) | [Espanol](README.es.md)

Sitio: https://docs.birblabs.com

## Funciones

- Editor Markdown con vista previa, historial de ediciones y restauracion (por pagina o del proyecto completo)
- Diagramas Mermaid, graficos Chart.js, matematicas KaTeX, avisos, JavaScript y Python ejecutables, probador de API, simuladores con parametros y demos HTML aisladas
- Comentarios anclados a un fragmento o bloque
- Roles: root (no se puede eliminar), administrador, editor y lector
- Grupos de usuarios con acceso a proyectos, grupos de proyectos o categorias
- Contrasena, TOTP, passkeys, codigos de recuperacion e inicio de sesion con Google
- Tema CSS por proyecto (administradores) y enlaces publicos
- Plantillas de proyecto (documentacion y codigo inicial)
- Servidor MCP y tokens de acceso para leer y editar contenido desde herramientas

## Tecnologias

Cloudflare Workers, Hono, D1, React, Vite, CodeMirror, TypeScript.

## Desarrollo

```bash
pnpm install
pnpm exec wrangler d1 migrations apply birb-docs --local
pnpm build
pnpm dev
pnpm dev:web
```

La primera solicitud crea el usuario root. La contrasena inicial debe cambiarse en el primer acceso.

## Pruebas

```bash
pnpm typecheck
pnpm test
BASE_URL=http://localhost:8787 ROOT_PASSWORD=... pnpm test:smoke
```

## Despliegue

```bash
pnpm exec wrangler d1 create birb-docs
pnpm exec wrangler d1 execute birb-docs --remote --file migrations/0001_init.sql
pnpm build && pnpm deploy
```

Secretos opcionales para Google: `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.

## Licencia

MIT
