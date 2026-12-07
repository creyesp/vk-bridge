# Tablero instalable — plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** que el tablero de vk se pueda instalar como app (manifiesto + íconos, sin service worker).
**Spec:** `docs/superpowers/specs/2026-12-05-tablero-instalable-design.md`

## Global Constraints

- Todo pasa por los controles de host y usuario de Tailscale del centro; sin ellos, 403.
- Sin service worker ni caché: `cache-control: no-store` como el resto.

## Review Focus

- Un path de ícono con `..` o un nombre no listado: 404, nunca leer fuera de `src/web/icons/`.
- Que la respuesta binaria del PNG no pase por `utf8` (se rompería la imagen).

### Task 1: rutas del centro y manifiesto

**Files:** Create `src/web/manifest.webmanifest`, `src/web/icons/{icon-192,icon-512,apple-touch-icon}.png`. Modify `src/hub/server.ts` (después de `GET /`). Test `test/hub/server.test.ts`.

- [ ] Test `el centro sirve el manifiesto y los íconos solo a la persona de la lista`: con usuario, `/manifest.webmanifest` → 200 `application/manifest+json` y JSON con `display: "standalone"`, `start_url: "/"`; cada ícono → 200 `image/png`, bytes que empiezan con la firma PNG y con el ancho del nombre; sin usuario → 403; `/icons/otro.png` y `/icons/..%2fboard.html` → 404.
- [ ] Correrlo: falla con 404.
- [ ] Manifiesto, íconos (generados con PIL), rutas: regex `^\/icons\/(icon-192|icon-512|apple-touch-icon)\.png$`; `send` acepta un `Buffer`.
- [ ] Correrlo: pasa. Commit.

### Task 2: `<head>` del tablero

**Files:** Modify `src/board.html`. Test `test/board-html.test.ts`.

- [ ] Test `board.html: enlaza el manifiesto y los íconos para instalarse`: `rel="manifest" href="/manifest.webmanifest"`, `rel="apple-touch-icon"`, `rel="icon"`, dos `theme-color` con `media`, `apple-mobile-web-app-capable`.
- [ ] Rojo, implementar, verde, suite completa, commit.

### Task 3: verificación a mano

- [ ] Levantar un centro de prueba en un puerto libre y ver en Chrome que ofrece instalar; matar solo ese PID.
