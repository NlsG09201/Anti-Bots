# Arquitectura de despliegue Vercel + Render

## Responsabilidades

- **Vercel (`frontend/`)**: aplicación Next.js y rewrite same-origin de `/api/*` hacia Render.
- **Vercel (`anti-bots-api`)**: gateway HTTP serverless sin estado (`api/[...path].js`) para clientes que utilicen `anti-bots-api.vercel.app`; reenvía las peticiones a Render y conserva cookies de respuesta. No ejecuta FastAPI ni procesos persistentes.
- **Render `anti-bots-api`**: runtime FastAPI real para OAuth callbacks, webhooks, autenticación y endpoints de consulta/acciones.
- **Render `anti-bots-worker`**: procesos persistentes, monitores de plataformas, Viewer Flow, Live Intelligence, Redis Streams, Pub/Sub y cola ARQ.
- **Neon PostgreSQL**: persistencia compartida. API y worker deben usar exactamente la misma base de datos.
- **Render Key Value / Redis TCP**: cola, streams y pub/sub compartidos. Ambos procesos deben usar el mismo `REDIS_URL`.

## Proxy y OAuth

El rewrite de Next.js envía `/api/*` al servicio HTTP `https://anti-bots.onrender.com` por defecto. Se puede sustituir con `API_PROXY_TARGET` o `NEXT_PUBLIC_API_URL` en el build de Vercel. El proyecto `anti-bots-api.vercel.app` dispone además de un gateway catch-all que reenvía a `BACKEND_API_URL` (por defecto Render); su función no contiene lógica de negocio ni reemplaza al proceso FastAPI. El `compileall` del build sólo comprueba sintaxis Python y no se considera un despliegue del backend.

Los callbacks de Twitch y Kick deben permanecer en el host público del API de Render y coincidir exactamente con las URLs registradas en cada consola de desarrollador. Las conexiones WebSocket persistentes también deben ir directamente al host Render; el gateway serverless Vercel responde `426` a solicitudes Upgrade:
- `https://anti-bots.onrender.com/api/v1/integrations/twitch/callback`
- `https://anti-bots.onrender.com/api/v1/integrations/kick/callback`
- `https://anti-bots.onrender.com/api/v1/webhooks/twitch`
- `https://anti-bots.onrender.com/api/v1/webhooks/kick`

## Separación de procesos

En el API web se desactivan el worker ARQ embebido y los consumidores persistentes mediante `EVENT_QUEUE_WORKER_IN_API=false` y `EVENT_CONSUMERS_IN_API=false`. El worker dedicado inicia los consumidores y el worker ARQ, además de los monitores habilitados. No ejecutar simultáneamente esos consumidores en ambos servicios: produciría competencia por eventos y duplicación de trabajo.

Los dos servicios necesitan los mismos secretos de cifrado/JWT y conexión a Neon. El worker necesita además credenciales de las plataformas que vaya a consultar/monitorizar. Render no comparte automáticamente variables `sync: false` entre servicios; completar los valores para ambos servicios en el Blueprint o en el Dashboard, sin copiar secretos al repositorio.

## Restricciones operativas y costes

- Render no ofrece instancias Free para Background Workers. El servicio `anti-bots-worker` usa el plan `starter`, que es de pago. No desplegar/activar el Blueprint sin revisar el precio vigente y aprobar ese coste.
- El API web sigue en plan Free en este cambio. Puede suspenderse por inactividad y provocar latencia/cold starts; para producción continua requiere un plan de pago.
- El Redis Key Value Free definido en el Blueprint no persiste los datos al reiniciarse. No tratarlo como almacenamiento durable ni garantizar entrega de eventos durante reinicios. Para operación de producción, habilitar un plan con persistencia y revisar límites/retención.
- Mantener las migraciones de esquema como una operación controlada. El worker y la API comparten base de datos; no lanzar despliegues concurrentes que ejecuten DDL simultáneo.
- Las variables de plataforma ausentes mantienen deshabilitadas o degradadas sus integraciones. No marcar una integración como conectada sin completar OAuth y verificar eventos reales.

## Verificación antes de producción

1. Confirmar que el API responde en `/health` y `/readyz`.
2. Confirmar en logs del worker `event_consumers_started_in_worker` y `arq_worker_started_in_background`.
3. Confirmar que el API registra `event_consumers_delegated_to_worker` y no inicia ARQ embebido.
4. Validar login, refresh-cookie a través del proxy Vercel, registro, logout y CSRF.
5. Probar callbacks OAuth y recepción de webhooks con cuentas de prueba autorizadas.
6. Enviar un evento real, confirmar procesamiento único, persistencia y emisión de alerta.
7. Comprobar apagado/reinicio del worker, reintentos y recuperación de eventos pendientes.
8. Ejecutar toda la suite backend/frontend y escaneo de dependencias antes de fusionar.