# Migración del backend a Vercel

## Estado

Esta rama prepara el backend FastAPI como una Vercel Function en el proyecto `anti-bots-api`. El frontend existente conserva el proyecto `anti-bots`. La aplicación usa la misma base PostgreSQL de Neon; no se crea una base nueva ni se ejecuta una importación de datos.

## Antes de habilitar producción

En Vercel > proyecto `anti-bots-api` > Settings > Environment Variables, copia los valores de producción actuales. Los valores sensibles no se pueden transferir automáticamente desde el proyecto anterior porque Vercel no los expone en texto claro.

**No generes claves nuevas para estas variables**: deben conservarse exactamente para que sigan funcionando los tokens existentes y el descifrado de credenciales OAuth almacenadas.

- `DATABASE_URL`: la misma URL PostgreSQL de Neon, preferiblemente el endpoint pooled compatible con asyncpg y `sslmode=require`.
- `AES_ENCRYPTION_KEY`: debe ser idéntica a la usada al cifrar tokens guardados.
- `JWT_SECRET_KEY` y `JWT_ALGORITHM`: conservar los valores actuales para validar sesiones/tokens vigentes.
- `APP_SECRET_KEY`: conservar el valor actual.
- `REDIS_URL`: copiar la conexión TCP/TLS actual (`redis://` o `rediss://`) si se usan Streams, ARQ o Pub/Sub. Las credenciales REST de Upstash no sustituyen esta conexión.
- Copiar también credenciales de Twitch, Kick, YouTube, OpenAI, MongoDB y proveedores de inteligencia de amenazas que estén habilitados.

Las variables públicas básicas, cookies, CORS, hosts permitidos y pool reducido de PostgreSQL se preparan en el proyecto Vercel.

## URLs de callbacks

Actualizar las URLs autorizadas en las consolas de Twitch, Kick y Google/YouTube:

- Twitch OAuth: `https://anti-bots-api.vercel.app/api/v1/integrations/twitch/callback`
- Twitch EventSub: `https://anti-bots-api.vercel.app/api/v1/webhooks/twitch`
- Kick OAuth: `https://anti-bots-api.vercel.app/api/v1/integrations/kick/callback`
- Kick Webhook: `https://anti-bots-api.vercel.app/api/v1/webhooks/kick`
- YouTube OAuth: `https://anti-bots-api.vercel.app/api/v1/integrations/youtube/callback`

Los nombres de callback deben coincidir exactamente con los registrados en cada proveedor.

## Datos y migraciones de esquema

La API en Vercel realiza una comprobación de conexión `SELECT 1` en el arranque serverless. No ejecuta `create_all` ni las migraciones SQL automáticas en cada cold start. El esquema existente de Neon se conserva. Cualquier migración futura debe ejecutarse una sola vez como tarea controlada, con backup previo y verificación posterior.

## Procesos que no deben ejecutarse como bucles dentro de Functions

La API serverless no inicia los consumidores infinitos de Redis Streams/PubSub, el worker ARQ, ni los monitores permanentes. Esos procesos necesitan una migración independiente a Vercel Queues/Workflows/Cron o a un servicio persistente externo. Los endpoints HTTP quedan expuestos por FastAPI, pero las funciones que dependan de esos consumidores no deben considerarse operativas hasta completar esa fase.

El WebSocket FastAPI se conserva en la ruta `/ws/live`; debe probarse con conexiones reales y reconexión del cliente. El gestor de conexiones actual mantiene estado en memoria del proceso, por lo que el fan-out multi-instancia requiere Redis Pub/Sub u otro coordinador compartido.

## Verificación y corte

1. Configurar las variables sensibles sin publicarlas en GitHub ni en el chat.
2. Desplegar una versión Preview y comprobar `/health`, `/readyz`, login, lectura de streams y webhooks.
3. Comprobar que los datos leídos coinciden con la misma base Neon.
4. Probar Twitch/Kick/YouTube OAuth y el WebSocket.
5. Migrar los consumidores y trabajos de fondo; después verificar el pipeline y las alertas.
6. Solo entonces cambiar el tráfico de producción. Mantener el servicio anterior disponible durante la validación; no borrar ni modificar la base fuente.

## Variables de entorno

Usa `backend/.env.vercel.example` como referencia para los nombres y valores públicos. Añade los secretos actuales directamente desde el panel de Vercel.
