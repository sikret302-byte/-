# Небесный пилот Online

Мультиплеерная версия игры: браузерный клиент в `client/` и WebSocket-сервер в `server/`.

## Публикация

- Render: создать Blueprint из корня репозитория (`render.yaml`). Сервис слушает `PORT`, health-check: `/health`, WebSocket: `/ws`.
- Vercel: импортировать этот репозиторий, установить Root Directory = `client`, Framework = Other. Конфигурация сборки находится в `client/vercel.json`; `client/build.mjs` распаковывает HTML игры из Brotli/base64.

## Локальный запуск сервера

```bash
cd server
npm install
npm test
npm start
```

Для браузерной игры укажи адрес WebSocket сервера `wss://<render-host>/ws`.

В первой версии сервер ретранслирует позиции, состояние транспорта и чат. Физика и прогресс пока остаются на стороне клиента.
