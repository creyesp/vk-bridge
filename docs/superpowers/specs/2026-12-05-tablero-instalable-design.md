# Tablero instalable — diseño

## Por qué

César abre el tablero muchas veces al día, desde la Mac y desde el celular. Como pestaña se pierde entre las demás y en el celular queda la barra del navegador. Quiere abrirlo como una app: con ícono propio, en su propia ventana y a pantalla completa.

## Objetivos

- Que Chrome y Safari ofrezcan instalarlo: «Instalar vk» o «Agregar al Dock» en la Mac, y «Agregar a inicio» en el iPhone.
- Que instalado abra en ventana propia (`display: standalone`), con el ícono de vk.

## No objetivos

- Notificaciones push: César eligió «solo instalable».
- Funcionar sin conexión al centro.

## Anti-objetivos

- Un tablero cacheado que muestre sesiones viejas como si fueran de ahora.
- Abrir un camino al tablero que no pase por la identidad de Tailscale.

## Enfoques

1. **Manifiesto e íconos, sin service worker (elegido).** Hoy ni Chrome ni Safari exigen un service worker para instalar. Es lo mínimo, y los datos siguen siempre en vivo.
2. **Service worker con caché.** Da arranque sin red, pero el tablero sin el centro no sirve y la caché arriesga mostrar estado viejo.
3. **App nativa (Electron o similar).** Mucho más para lo mismo, y otra cosa que mantener.

## Diseño

- **Centro.** Sirve `GET /manifest.webmanifest` (`application/manifest+json`) y `GET /icons/icon-192.png`, `/icons/icon-512.png` y `/icons/apple-touch-icon.png` (180 px, `image/png`). Todo pasa por los mismos controles de host y de usuario de Tailscale que el resto del tablero: sin ellos, 403.
- **Manifiesto.** `name` «vk · sesiones», `short_name` «vk», `start_url` y `scope` `/`, `display` `standalone`, `background_color` y `theme_color` del fondo oscuro del tablero (`#141414`), y los íconos de 192 y 512 (`purpose` `any`).
- **`<head>` del tablero.** `<link rel="manifest">`, `<link rel="icon">`, `<link rel="apple-touch-icon">`, `theme-color` claro y oscuro con `media`, y `apple-mobile-web-app-capable` y `-title`.
- **Ícono.** Un cuadrado redondeado oscuro con «vk» en blanco, generado una vez como PNG y guardado en `src/web/icons/`.
- **Sin caché:** los archivos nuevos salen con el mismo `cache-control: no-store` del resto.

## Pruebas

- Test del centro: el manifiesto y los tres íconos se sirven con su tipo, y sin usuario de Tailscale o con otro host dan 403. Un nombre de ícono que no existe da 404.
- Test del tablero: el `<head>` enlaza el manifiesto y los íconos, y el manifiesto es JSON válido con los campos de arriba.
- A mano: instalarlo con Chrome en la Mac y ver que abre en ventana propia.

## Lo que queda al implementador

El dibujo exacto del ícono y la fuente.
