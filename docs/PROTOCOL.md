# Protocolo de AstroDeck (v1)

## Identidad y señalización
- Cada dispositivo genera un **AstroID** aleatorio de 9 cifras y se registra en el servidor de
  señalización como `astrodeck-v1-<AstroID>` (PeerJS). El servidor solo reenvía ofertas, respuestas
  y candidatos ICE; no recibe contenido.
- ICE: STUN públicos por defecto y TURN opcional configurable.

## Canales
| Canal | Tipo | Uso |
|---|---|---|
| `ctrl` | DataChannel JSON, fiable y ordenado | saludo, permisos, entrada, chat, portapapeles, pizarra |
| `files` | DataChannel binario | transferencia de archivos en bloques de 64 KB con control de flujo |
| media | MediaStream (vídeo + audio opcional) | pantalla del anfitrión → espectador |
| `wol` | DataChannel JSON, conexión corta aparte | pedir a un AstroDeck encendido que despierte a otro equipo de su red |

## Flujo de conexión
1. El espectador abre `ctrl` con `metadata: { name, device, v: 1 }`.
2. El anfitrión responde `hello { name, os, unattended, salt, nonce, control }`.
3. El espectador envía `request` (pedir permiso) o `auth { proof }`.
   - `proof = HMAC-SHA256(K, nonce || "astrodeck-auth|<idAnfitrión>|<idEspectador>")`
   - `K = PBKDF2-SHA256(contraseña, salt, 210000)`; el anfitrión solo guarda `K`.
   - 5 fallos en 5 minutos bloquean la autenticación por contraseña.
4. El anfitrión responde `accepted { perms, screens, screen, control, printers, wol }` o `denied { reason }`
   (`rejected`, `busy`, `bad-password`, `locked`, `unsupported`, `media`).
5. El anfitrión llama al espectador con la pantalla; el espectador abre `files` y envía `info { printers }`.
6. Si el canal `ctrl` se abre pero no llega `hello` en 5 s (o se cierra antes), el espectador vuelve a
   llamar una vez. Una petición nueva del mismo AstroID sustituye a la que estaba pendiente.

`printers` es `[{ name, label, isDefault }]` (máx. 30) y `wol` es `[{ mac, broadcast }]` con las
interfaces de red del anfitrión; el espectador lo guarda para poder despertarlo más adelante.

## Código lunar
SHA-256 de las huellas DTLS (`a=fingerprint`) de ambos SDP, ordenadas y unidas; los 2 primeros bytes
se convierten en 4 símbolos de una tabla de 16. Ambos extremos obtienen el mismo resultado; un
intermediario que termine el DTLS por separado produciría huellas (y símbolos) distintos.

## Mensajes `ctrl`
| Tipo | Dirección | Campos |
|---|---|---|
| `mm` / `md` / `mu` | E→A | `x, y` normalizados 0..1, `b` = left/middle/right |
| `wh` | E→A | `dx, dy` en «muescas» (positivo = abajo/derecha) |
| `kd` / `ku` | E→A | `code` y `key` del evento DOM |
| `type` | E→A | `text` (≤ 64 caracteres) |
| `combo` | E→A | `keys`: modificadores + tecla final |
| `draw` | E→A | `id, color, pts[[x,y]], end` o `clear` |
| `quality` | E→A | `preset`: auto / speed / balanced / quality |
| `screen` | E↔A | `id` de pantalla |
| `perms` | A→E | `perms` actualizados |
| `chat` | E↔A | `text` |
| `clip` / `clip-request` | E↔A | `text` |
| `info` | E→A | `printers` del espectador (para imprimir en sentido contrario) |
| `bye` | E↔A | `reason` |

El anfitrión ignora toda entrada si el permiso correspondiente está desactivado.

Cuando el anfitrión es Android, `combo` acepta además `android_back`, `android_home`,
`android_recents`, `android_notifications`, `android_quick`, `android_lock` y `android_screenshot`;
los clics se convierten en toques (clic derecho = pulsación larga) y la rueda en deslizamientos.

## Archivos (`files`)
`{"t":"start","id","name","size","mime"}` → bloques binarios → `{"t":"end","id"}`. Si el receptor no
lo permite responde `{"t":"denied","id"}`. Los nombres se sanean antes de escribir en disco y nunca se
sobrescribe un archivo existente.

### Impresión remota
El mensaje `start` puede llevar `print: { printer, copies }` (copias 1‑20). Al terminar la descarga,
el anfitrión de escritorio lo imprime directamente en esa impresora (o en la predeterminada); el
espectador, el navegador y Android muestran antes una ventana para confirmar, cambiar impresora o
solo guardarlo. En escritorio solo se imprimen archivos dentro de
`Descargas/AstroDeck` y de tipos conocidos (PDF, imágenes, texto, documentos de oficina).

## Wake‑on‑LAN (`wol`)
El equipo que pide abre una conexión con `label: "wol"` y `metadata: { targets: [{ mac, broadcast }] }`
hacia un AstroDeck encendido en la misma red local que el equipo dormido. Este envía el «paquete
mágico» (6 × `FF` + 16 × MAC) por UDP a los puertos 9 y 7 de la difusión indicada y de las suyas,
y responde `{ t: "wol", ok, reason }` (`disabled`, `rate`, `mac`, `send`). Máximo 6 peticiones por
minuto y se puede desactivar en *Ajustes → Ayudar a despertar equipos*.
