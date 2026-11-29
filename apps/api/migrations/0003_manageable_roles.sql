ALTER TABLE roles ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'disabled', 'deleted'));

ALTER TABLE roles ADD COLUMN updated_at_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE roles ADD COLUMN disabled_at_ms INTEGER;
ALTER TABLE roles ADD COLUMN deleted_at_ms INTEGER;

UPDATE roles SET updated_at_ms = created_at_ms WHERE updated_at_ms = 0;
