# Contribuir a AstroDeck

¡Gracias por querer ayudar! 💜

1. Haz un fork y crea una rama.
2. `npm install`, y `npm run dev` para la interfaz o `npm start` para la app de escritorio.
3. Antes de abrir el PR: `npm test`, `npm run build:web` y `npm run e2e`.
4. Describe qué cambia y, si toca la interfaz, añade una captura.

**Estilo:** JavaScript moderno sin framework, comentarios en español, textos de la interfaz en
`src/js/i18n.js` (español e inglés). Mantén la estética Astro: negro, cristal y el degradado de la luna.

**Traducciones:** añade un idioma en `src/js/i18n.js` copiando el bloque `en` y súmalo a `languages`.

**Seguridad:** nunca añadas telemetría ni conexiones a terceros. Cualquier acción sobre el equipo
anfitrión debe depender de un permiso visible y revocable.
