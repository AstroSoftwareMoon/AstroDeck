<p align="center"><img src="docs/media/banner.png" alt="AstroDeck — Tu escritorio, desde cualquier lugar" width="100%"></p>

<h1 align="center">AstroDeck</h1>

<p align="center">
  <b>Escritorio remoto libre, P2P y cifrado de extremo a extremo.</b><br>
  Sin cuentas. Sin rastreo. Para Windows, macOS, Linux, Android y el navegador.
</p>

<p align="center">
  <a href="https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest"><img alt="Última versión" src="https://img.shields.io/github/v/release/AstroSoftwareMoon/AstroDeck?style=for-the-badge&color=FF0A9C&labelColor=111"></a>
  <a href="https://github.com/AstroSoftwareMoon/AstroDeck/releases"><img alt="Descargas" src="https://img.shields.io/github/downloads/AstroSoftwareMoon/AstroDeck/total?style=for-the-badge&color=C400F0&labelColor=111"></a>
  <a href="LICENSE"><img alt="Licencia GPL-3.0" src="https://img.shields.io/badge/licencia-GPL--3.0-6A00FF?style=for-the-badge&labelColor=111"></a>
  <a href="https://github.com/AstroSoftwareMoon/AstroDeck/stargazers"><img alt="Estrellas" src="https://img.shields.io/github/stars/AstroSoftwareMoon/AstroDeck?style=for-the-badge&color=FF0A9C&labelColor=111"></a>
</p>

<p align="center">
  <a href="#-descargar"><b>⬇ Descargar</b></a> ·
  <a href="https://astrosoftwaremoon.github.io/AstroDeck/app/"><b>🌐 Probar en el navegador</b></a> ·
  <a href="https://astrosoftwaremoon.github.io/AstroDeck/"><b>✨ Web</b></a> ·
  <a href="#-english">🇬🇧 English</a>
</p>

<p align="center"><img src="docs/media/tour.gif" alt="Recorrido por AstroDeck: conectar, aceptar, ver la pantalla remota y dibujar sobre ella" width="100%"></p>

---

## ✨ Por qué AstroDeck

- **🔒 Directo y cifrado.** La imagen, el sonido, el chat y los archivos viajan de un equipo a otro con WebRTC (DTLS‑SRTP). Ningún servidor ve tu pantalla.
- **🌗 Código lunar.** Los dos equipos muestran 4 símbolos derivados de las claves de la conexión. Si coinciden, no hay nadie en medio.
- **🙅 Sin cuenta.** Tu AstroID de 9 cifras se genera en tu dispositivo. Sin correo, sin teléfono, sin registro.
- **🎨 Bonito de verdad.** Negro profundo, cristal líquido y el degradado de la luna de la familia **Astro**. Tema claro/oscuro y 5 colores.
- **📱 En todas partes.** Escritorio (Windows, macOS, Linux con X11 o Wayland), app de Android que **comparte su pantalla y se deja controlar**, y **AstroDeck Web** para iPhone, iPad o cualquier navegador.
- **🗂️ Varios equipos a la vez.** Abre hasta 6 sesiones en pestañas y salta de una a otra con un clic o `Ctrl+Alt+←/→`.
- **🔄 Siempre al día.** La app se actualiza sola desde las Releases oficiales.
- **🆓 Libre.** GPL‑3.0, sin anuncios ni planes de pago.

## 🚀 Funciones

| | |
|---|---|
| 🖱️ **Control remoto completo** | Ratón, teclado, rueda, teclas especiales (Alt+Tab, Win, Ctrl+Shift+Esc…) y varias pantallas, también en **Wayland** |
| 🗂️ **Sesiones en pestañas** | Hasta 6 equipos a la vez en un dock de pestañas; solo suena la que tienes delante |
| 🤖 **Comparte tu Android** | El móvil envía su pantalla y, si activas el servicio de accesibilidad, quien te ayuda puede tocar, deslizar, escribir y usar Atrás / Inicio / Recientes |
| 🖨️ **Impresión remota** | Manda un PDF, imagen o documento y sale por la impresora del otro equipo (elige impresora y copias) |
| 🌅 **Wake‑on‑LAN** | Enciende un equipo dormido: directamente en tu red o pidiéndoselo a otro AstroDeck encendido de esa red, incluso desde el móvil |
| ✏️ **Pizarra en vivo** | Dibuja sobre la pantalla remota: los trazos aparecen en el otro equipo y se desvanecen solos |
| 📁 **Archivos sin límite** | Arrastra y suelta en ambos sentidos con progreso en directo |
| 📋 **Portapapeles compartido** | Copia aquí, pega allí — automático durante la sesión |
| 💬 **Chat** | Mensajes en ambos sentidos sin salir de la sesión |
| ⏺️ **Grabar y capturar** | Graba la sesión en vídeo o guarda una captura PNG |
| 🔑 **Acceso desatendido** | Entra a tus equipos con contraseña. La contraseña nunca viaja: desafío HMAC + PBKDF2 |
| 🛡️ **Permisos en vivo** | Decide qué puede hacer el otro (control, archivos, portapapeles, sonido, pizarra) y cámbialo en plena sesión |
| 🔴 **Aviso siempre visible** | Mientras alguien está conectado ves una cápsula flotante con un botón para cortar |
| 📊 **Estadísticas** | Ping, FPS, bitrate, resolución y si la conexión es directa o por relé |
| ⚡ **Calidad adaptable** | Velocidad, Equilibrada, Máxima nitidez (hasta 60 FPS) o Automática |
| 🔊 **Sonido remoto** | Escucha el audio del equipo (Windows) |
| 📇 **Libreta y recientes** | Favoritos con miniatura de su escritorio, búsqueda e historial local |
| 📱 **Gestos táctiles** | Modo trackpad o toque directo, pellizco para zoom, dos dedos para desplazar o clic derecho |
| 🔗 **Enlaces y QR** | Comparte `astrodeck://` o un código QR para conectar desde el móvil en un segundo |
| 🏠 **Tu propio servidor** | Funciona sin configurar nada, o con tu servidor de señalización y TURN (Docker incluido) |
| 🔄 **Actualizaciones automáticas** | Windows, Linux (AppImage y .deb) y Android se actualizan desde las Releases oficiales; macOS y la versión portable te avisan |
| 🌍 **6 idiomas** | Español, English, Português, Français, Deutsch e Italiano |

## 🖼️ En imágenes

<p align="center">
  <img src="docs/media/desktop-tabs.jpg" alt="Dos equipos a la vez en pestañas" width="49%">
  <img src="docs/media/desktop-android.jpg" alt="Controlar un móvil Android con los botones Atrás, Inicio y Recientes" width="49%">
  <img src="docs/media/desktop-home.jpg" alt="Inicio con tu AstroID y favoritos" width="49%">
  <img src="docs/media/desktop-request.jpg" alt="Petición de conexión con código lunar y permisos" width="49%">
  <img src="docs/media/desktop-session.jpg" alt="Sesión remota dibujando con la pizarra" width="49%">
  <img src="docs/media/desktop-chat.jpg" alt="Chat durante la sesión" width="49%">
  <img src="docs/media/desktop-files.jpg" alt="Transferencia de archivos" width="49%">
  <img src="docs/media/desktop-quality.jpg" alt="Calidad y estadísticas en directo" width="49%">
  <img src="docs/media/desktop-hosting.jpg" alt="El equipo anfitrión ve siempre quién está conectado" width="49%">
  <img src="docs/media/desktop-settings.jpg" alt="Ajustes" width="49%">
</p>

### En el móvil

<p align="center">
  <img src="docs/media/phone-home.jpg" alt="Inicio en el móvil" width="19%">
  <img src="docs/media/phone-favorites.jpg" alt="Favoritos en el móvil" width="19%">
  <img src="docs/media/phone-session.jpg" alt="Controlar el PC desde el móvil con teclas especiales" width="19%">
  <img src="docs/media/phone-chat.jpg" alt="Chat desde el móvil" width="19%">
  <img src="docs/media/phone-settings.jpg" alt="Ajustes en el móvil" width="19%">
</p>

## ⬇ Descargar

| Sistema | Descarga |
|---|---|
| 🪟 **Windows** (x64) | [Instalador](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-Windows-x64-Setup.exe) · [Portable](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-Windows-Portable.exe) |
| 🪟 **Windows** (ARM) | [Instalador](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-Windows-arm64-Setup.exe) |
| 🍎 **macOS** (Apple Silicon) | [DMG](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-macOS-arm64.dmg) |
| 🍎 **macOS** (Intel) | [DMG](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-macOS-x64.dmg) |
| 🐧 **Linux** (x64) | [AppImage](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-Linux-x86_64.AppImage) · [.deb](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-Linux-amd64.deb) |
| 🐧 **Linux** (ARM64) | [AppImage](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-Linux-arm64.AppImage) · [.deb](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-Linux-arm64.deb) |
| 🤖 **Android** 7+ | [APK](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/AstroDeck-Android.apk) |
| 🌐 **iPhone, iPad, Chromebook…** | [AstroDeck Web](https://astrosoftwaremoon.github.io/AstroDeck/app/) → *Compartir → Añadir a pantalla de inicio* |

Verifica las descargas con [`SHA256SUMS.txt`](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest/download/SHA256SUMS.txt).

<details>
<summary><b>Primera vez en macOS, Windows o Linux</b></summary>

- **macOS:** la app aún no está firmada por Apple. Clic derecho → *Abrir* (o `xattr -cr /Applications/AstroDeck.app`). Después concede **Grabación de pantalla** y **Accesibilidad** desde *Ajustes → Sistema* de AstroDeck.
- **Windows:** si aparece *«Windows protegió su PC»*, pulsa *Más información → Ejecutar de todas formas*.
- **Linux:** `chmod +x AstroDeck-*.AppImage` y ábrelo. En **X11** el control funciona directamente; en **Wayland** (GNOME, KDE…) el sistema te pedirá una vez permiso para *control remoto* mediante el portal de escritorio y lo recordará.
- **Android:** activa *Instalar apps de origen desconocido* para tu navegador o gestor de archivos. Si Chrome avisa de que el archivo puede ser dañino, pulsa *Descargar de todos modos*. Si **Play Protect** lo bloquea (AstroDeck no está en Google Play y usa el servicio de accesibilidad para el control remoto), pulsa *Más detalles → Instalar de todas formas*; si no aparece, desactiva un momento *Play Store → tu foto → Play Protect → ⚙️ → Analizar apps con Play Protect*, instala y vuelve a activarlo. Para que te puedan controlar el móvil, activa *AstroDeck · control remoto* en *Ajustes → Accesibilidad* (la app te lleva allí).
</details>

## 🧭 Cómo se usa

1. Abre AstroDeck en los dos equipos. Cada uno muestra su **AstroID** (9 cifras).
2. En el tuyo, escribe el AstroID del otro y pulsa **Conectar** (o escanea su QR con el móvil).
3. En el otro equipo aparece la petición con tu nombre, el **código lunar** y los **permisos**. Al aceptar, ya estás dentro.

> 💡 ¿Es tu propio equipo? Activa *Ajustes → Seguridad → Acceso desatendido*, pon una contraseña y entra sin que nadie tenga que aceptar.

## 🔐 Privacidad y seguridad

```mermaid
flowchart LR
  A["💻 Tu equipo"] -- "solo para encontrarse<br/>(ofertas WebRTC)" --> S["☁️ Señalización"]
  B["🖥️ Equipo remoto"] -- " " --> S
  A <== "🔒 imagen · sonido · chat · archivos<br/>P2P cifrado DTLS‑SRTP" ==> B
```

- **Sin cuentas ni telemetría.** Favoritos, historial y ajustes se guardan solo en tu dispositivo.
- **Permiso explícito** en cada conexión, con cuenta atrás y rechazo automático.
- **Acceso desatendido seguro:** la contraseña se transforma con PBKDF2‑SHA256 (210 000 iteraciones) y se demuestra con HMAC sobre un desafío aleatorio ligado a los dos AstroID. Tras 5 fallos se bloquea 5 minutos.
- **Código lunar** basado en las huellas DTLS de ambos extremos para detectar intermediarios.
- **Ventanas aisladas** (contextIsolation + sandbox), CSP estricta y un puente mínimo con el sistema.
- Detalles del protocolo en [`docs/PROTOCOL.md`](docs/PROTOCOL.md). ¿Encontraste un fallo? Mira [`SECURITY.md`](SECURITY.md).

## 🏠 Tu propio servidor

AstroDeck funciona nada más instalarlo usando una nube pública de señalización (solo pone en contacto a los equipos). Si prefieres no depender de nadie:

```bash
cd server && docker compose up -d     # señalización en :9000 (+ TURN opcional)
```

Luego, en la app: *Ajustes → Red → Mi propio servidor*. Más en [`server/README.md`](server/README.md).

## 🛠️ Compilar

Requisitos: Node 22. Para Android, JDK 21 y Android SDK.

```bash
npm install
npm run dev            # interfaz en el navegador (http://localhost:5173)
npm start              # app de escritorio (Electron)
npm run dist           # instaladores para tu sistema en release/
npm run android:sync   # proyecto Android listo en android/ (luego ./gradlew assembleDebug)
npm test               # pruebas unitarias
npm run e2e            # prueba real de extremo a extremo con dos equipos
```

Cada **Release** de GitHub dispara el flujo *Release AstroDeck*, que compila Windows, macOS, Linux y Android en paralelo y sube todo al mismo lanzamiento con `SHA256SUMS.txt`. Para firmar el APK, añade los secretos `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` y `ANDROID_KEY_PASSWORD` (*Settings → Secrets and variables → Actions*). Usa **siempre la misma clave**: Android solo instala una actualización si está firmada igual que la versión instalada.

Las actualizaciones de escritorio usan los archivos `latest*.yml` que el flujo sube junto a los instaladores; la web y el APK leen la versión de `package.json`, así que para publicar basta con subir la versión allí y crear el Release `vX.Y.Z`.

### Estructura

```
src/        interfaz compartida (escritorio, Android y web) — JS sin framework + Vite
electron/   app de escritorio: captura, control de ratón/teclado, pizarra, aviso flotante, bandeja
android/    app de Android (Capacitor)
server/     servidor de señalización autoalojable (+ TURN con Docker)
site/       web de presentación (GitHub Pages)
tests/      pruebas unitarias y de extremo a extremo
```

## 🗺️ Hoja de ruta

- [x] Compartir la pantalla de Android (y controlarlo con el servicio de accesibilidad)
- [x] Control en Wayland (portal RemoteDesktop)
- [x] Varias sesiones en pestañas
- [x] Impresión remota y Wake‑on‑LAN
- [x] Más idiomas: portugués, francés, alemán e italiano
- [x] Actualizaciones automáticas
- [ ] Firma de código en Windows y macOS
- [ ] Sonido remoto en macOS y Linux
- [ ] Aún más idiomas — ¡se aceptan traducciones! (`src/js/locales/`)

## 🤝 Contribuir

¡Toda ayuda suma! Lee [`CONTRIBUTING.md`](CONTRIBUTING.md). Si AstroDeck te es útil, **dale una ⭐ al repositorio**: es la mejor forma de que más gente lo descubra.

---

## 🇬🇧 English

**AstroDeck** is a free, open‑source remote desktop app. Peer‑to‑peer, end‑to‑end encrypted (WebRTC DTLS‑SRTP), no accounts, no tracking. Works on Windows, macOS, Linux, Android and any browser (iPhone/iPad via the PWA).

**Highlights:** full mouse & keyboard control (X11 and Wayland) · multi‑monitor · up to 6 sessions in tabs · share and control Android phones · remote printing · Wake‑on‑LAN (direct or through another AstroDeck on that network) · automatic updates · live whiteboard drawn on the remote screen · unlimited drag‑and‑drop file transfer · shared clipboard · chat · session recording & screenshots · password‑based unattended access (the password never leaves your device) · live permissions · always‑visible session indicator · **moon code** (4 symbols derived from both DTLS fingerprints to rule out a man in the middle) · touch gestures and trackpad mode on phones · self‑hostable signaling + TURN.

**Get it:** grab the latest build from [Releases](https://github.com/AstroSoftwareMoon/AstroDeck/releases/latest) or open [AstroDeck Web](https://astrosoftwaremoon.github.io/AstroDeck/app/). The UI follows your system language (English, Spanish, Portuguese, French, German or Italian) and can be changed in *Settings*.

**Build:** `npm install && npm start` (desktop) · `npm run dist` (installers) · `npm run android:sync` (Android). If you like it, please ⭐ the repo!

---

<p align="center"><img src="docs/logo.svg" width="64" alt=""><br><sub>AstroDeck · de la familia <b>Astro</b> · GPL‑3.0</sub></p>
