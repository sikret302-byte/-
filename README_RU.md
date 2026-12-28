# Небесный пилот Online

В репозитории будут браузерный клиент и WebSocket-сервер. Vercel публикует папку `client`, Render запускает сервер из `server`.

## Render

Создать Blueprint из корня репозитория. Конфигурация находится в `render.yaml`; сервис слушает Render `PORT`, health-check `/health`, WebSocket endpoint `/ws`.

Переменная `ALLOWED_ORIGINS` должна содержать точный HTTPS-origin сайта, например `https://nebesnyipilotuluchshennyi.vercel.app`. При другом домене поменяйте её в Render Environment.

## Vercel

Импортировать тот же репозиторий, Root Directory = `client`, Framework = Other. Файл `client/vercel.json` задаёт build script. Скрипт `build.mjs` распаковывает HTML из Brotli/base64 payload в `dist/index.html`.

## Онлайн в игре

Открыть меню Онлайн, указать серверный адрес `wss://<render-host>/ws`, задать имя и комнату (например `NEBO-1`), затем Подключиться. До 32 игроков на комнату.

## Локальная проверка

Node.js 20+:
```bash
cd server
npm install
npm test
npm start
```

Первая версия синхронизирует состояние транспорта и персонажей, список игроков и чат. Физика рассчитывается локально; прогресс/покупки остаются в localStorage и не синхронизируются между устройствами. Состояние комнат хранится в памяти сервера.

Не храните пароли, API-ключи и секреты в репозитории.
