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

## Структура

- `src/collectors` — збирачі (Prozorro, ЄДЕССБ)
- `src/analyst` — оцінка лідів Claude
- `src/db` — схема і підключення SQLite (`data/leads.db`)
- `src/notify` — Telegram
- `src/config` — профіль, CPV, ключові слова (можна редагувати)
- `src/jobs` — точки входу для cron
- `scripts` — разові перевірки
