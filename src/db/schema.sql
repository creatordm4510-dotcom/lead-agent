-- Leads found by collectors. id = "<source>:<external_id>" (unique).
CREATE TABLE IF NOT EXISTS leads (
  id              TEXT PRIMARY KEY,
  source          TEXT NOT NULL,
  external_id     TEXT NOT NULL,
  title           TEXT,
  customer_name   TEXT,
  customer_edrpou TEXT,
  region          TEXT,
  locality        TEXT,
  cpv             TEXT,
  amount_uah      REAL,
  deadline        TEXT,
  status          TEXT,
  url             TEXT NOT NULL,
  raw_json        TEXT,
  score           INTEGER CHECK (score IS NULL OR (score BETWEEN 0 AND 100)),
  work_type       TEXT,
  risks           TEXT,
  summary         TEXT,
  next_step       TEXT,
  decision        TEXT NOT NULL DEFAULT 'new'
                  CHECK (decision IN ('new', 'take', 'skip', 'later')),
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source, external_id)
);

CREATE INDEX IF NOT EXISTS idx_leads_score    ON leads (score);
CREATE INDEX IF NOT EXISTS idx_leads_decision ON leads (decision);
CREATE INDEX IF NOT EXISTS idx_leads_deadline ON leads (deadline);
CREATE INDEX IF NOT EXISTS idx_leads_created  ON leads (created_at);

-- Prozorro tenders already checked and rejected (wrong CPV or region),
-- so the change feed does not re-download them on every modification.
CREATE TABLE IF NOT EXISTS prozorro_skipped (
  tender_id  TEXT PRIMARY KEY,
  reason     TEXT NOT NULL,
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);
