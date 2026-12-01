# Servidor propio de AstroDeck

AstroDeck funciona sin configurar nada usando una nube pública de señalización. Si prefieres que
**ni siquiera el contacto inicial** pase por terceros, monta el tuyo en un minuto:

```bash
cd server
docker compose up -d          # señalización en :9000 (+ TURN opcional en :3478)
# o sin Docker:
npm install && npm start
```

Después, en la app: **Ajustes → Red → Mi propio servidor**: servidor `tu-dominio.com`, puerto `9000`
(o `443` detrás de un proxy HTTPS con `PROXIED=1`), ruta `/`.

| Variable          | Por defecto | Qué hace                                         |
|-------------------|-------------|--------------------------------------------------|
| `PORT`            | `9000`      | Puerto de escucha                                |
| `HOST`            | `0.0.0.0`   | Interfaz de escucha                              |
| `ASTRODECK_PATH`  | `/`         | Ruta base                                        |
| `ASTRODECK_KEY`   | `peerjs`    | Clave de API compartida con la app               |
| `PROXIED`         | `0`         | Ponlo a `1` detrás de Nginx/Caddy                 |
| `VERBOSE`         | `0`         | Registra conexiones y desconexiones de IDs       |

El servidor nunca recibe la imagen, el sonido, el chat ni los archivos: solo los mensajes de
negociación WebRTC necesarios para que los dos equipos se encuentren.
