# DreamSheep Bridge Worker

Local/staging worker for MQTT telemetry ingestion and Supabase persistence.

## Local run

```bash
cp .env.example .env
npm install
npm test
node src/index.mjs
```

Required `.env` values:

```text
MQTT_URL=mqtt://127.0.0.1:1883
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=server-only-secret
```

Health check:

```bash
curl http://127.0.0.1:8080/health
```

## Docker production-like

```bash
cp .env.example .env
docker compose up -d --build
```

## Local MQTT integration stack

Only for local testing. It allows anonymous MQTT and must not be used on Oracle.

```bash
cp .env.local.example .env.local
docker compose -f docker-compose.local.yml up -d mqtt
```

Run the full local stack:

```bash
cp .env.local.example .env.local
sudo docker compose -f docker-compose.local.yml up -d --build
curl http://127.0.0.1:8080/health
```

The local worker exposes an unauthenticated command endpoint for smoke testing only. Never expose it outside localhost or reuse it in production.

## Optional Firebase RTDB -> MQTT Bridge

Set these optional environment variables in `.env` when an existing field ESP32 pushes snapshots to Firebase RTDB (`/Dream-Sheep/Master` and `/Dream-Sheep/Nodes`) and must be bridged without reflashing:

```text
FIREBASE_BRIDGE_ENABLED=true
FIREBASE_DATABASE_URL=https://YOUR_RTDB.firebasedatabase.app
FIREBASE_API_KEY=server-only-firebase-web-api-key
FIREBASE_ROOT_PATH=/Dream-Sheep
FIREBASE_DEVICE_ID=master-01
FIREBASE_POLL_INTERVAL_MS=10000
```

Never expose `SUPABASE_SERVICE_ROLE_KEY` or Firebase credentials to frontend or commit `.env`.
