# Lead Agent

Пошук будівельних тендерів і об'єктів для ПП «Креатор ДМ». Повна специфікація: [CLAUDE.md](CLAUDE.md).

## Встановлення на VPS (перший раз)

```bash
cd /root
git clone https://github.com/creatordm4510-dotcom/lead-agent.git
cd lead-agent
npm install
cp .env.example .env
npm run check
```

## Оновлення

```bash
cd /root/lead-agent && git pull && npm install
```

Проєкт `specteh-bot` ці команди не зачіпають. Не використовуйте `pm2 ... all`.

## Збір тендерів Prozorro (етап 1)

```bash
npm run backfill   # перше заповнення за 14 днів (близько 2 годин)
npm run collect    # дочитати нові зміни з місця, де зупинились
npm run leads      # показати відкриті тендери (npm run leads -- --all — усі)
```

Щоб перше заповнення не обірвалося, якщо закрити SSH, запускайте його у фоні:

```bash
nohup npm run backfill > data/backfill.log 2>&1 &
tail -f data/backfill.log   # дивитись прогрес, вихід — Ctrl+C (заповнення продовжиться)
```

Область визначається за адресою об'єкта (`items[].deliveryAddress`), не замовника.
Список областей — у `src/config/profile.json` (`regions_main`, `regions_neighbor`).

## Оцінка через Claude (етап 2)

Потрібно у `.env`: `ANTHROPIC_API_KEY` (ключ з console.anthropic.com), моделі вже вказані.

```bash
npm run analyze                    # оцінити нові тендери (від 500 000 грн) + розбір документації для балу > 60
npm run analyze -- --no-deep       # лише швидка оцінка
npm run analyze -- --rescore       # переоцінити всі відкриті
npm run leads                      # список, найкращі зверху
npm run show -- UA-2026-...        # усе про один тендер
npm run show -- UA-2026-... --review   # зробити (або повторити) розбір документації для нього
```

Бали: тип робіт 0–30 і вимоги 0–15, надійність замовника 0–10 — оцінює Claude; відстань 0–20 рахує код
з приблизної відстані від Claude; сума 0–15 і термін 0–10 рахує код. Невідомий критерій — половина балів.
Тексти запитів до Claude: `src/analyst/prompts/*.md`. Поріг суми: `amount_min_uah` у `src/config/profile.json`.

## Telegram і Google Sheets (етап 3)

Бот працює постійно як процес PM2 `lead-agent`: кожні 2 години збирає й оцінює нові тендери
(термінові надсилає одразу), о 08:00 за Києвом надсилає дайджест.

```bash
npm run digest                      # надіслати дайджест зараз
npm run pipeline                    # один повний цикл вручну
pm2 start ecosystem.config.cjs      # запустити бота з розкладом (лише lead-agent)
pm2 logs lead-agent                 # журнал
pm2 restart lead-agent              # після git pull або зміни .env
pm2 save                            # щоб запускався після перезавантаження сервера
```

Команди в боті: /digest, /run, /status. Бот відповідає лише на chat id з `.env`.
Ніколи не використовуйте `pm2 ... all` — на сервері працює specteh-bot.

## Структура

- `src/collectors` — збирачі (Prozorro, ЄДЕССБ)
- `src/analyst` — оцінка лідів Claude
- `src/db` — схема і підключення SQLite (`data/leads.db`)
- `src/notify` — Telegram
- `src/config` — профіль, CPV, ключові слова (можна редагувати)
- `src/jobs` — точки входу для cron
- `scripts` — разові перевірки
