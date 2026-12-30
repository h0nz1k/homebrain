"""Add private photo ownership, receipt identifiers and warranty snapshots in schema v3."""

UP = """
ALTER TABLE lines ADD COLUMN code_fold TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts ADD COLUMN number TEXT;
ALTER TABLE receipts ADD COLUMN barcode TEXT;
ALTER TABLE receipts ADD COLUMN barcode_format TEXT;
ALTER TABLE receipts ADD COLUMN origin TEXT NOT NULL DEFAULT 'import'
  CHECK (origin IN ('import', 'manual'));
CREATE TABLE warranties (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  bought_on TEXT,
  until TEXT NOT NULL,
  receipt_id TEXT REFERENCES receipts(id) ON DELETE SET NULL,
  line_name TEXT,
  shop TEXT,
  price_h INTEGER,
  serial TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX warranties_receipt ON warranties(receipt_id);
CREATE INDEX warranties_until ON warranties(until, id);
CREATE TABLE receipt_photos (
  id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT REFERENCES receipts(id) ON DELETE CASCADE,
  warranty_id TEXT REFERENCES warranties(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  file TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  uploader TEXT NOT NULL,
  CHECK (receipt_id IS NULL OR warranty_id IS NULL)
);
CREATE INDEX photos_receipt ON receipt_photos(receipt_id, position);
CREATE INDEX photos_warranty ON receipt_photos(warranty_id, position);
CREATE TABLE receipt_requests (
  uploader TEXT NOT NULL,
  request_id TEXT NOT NULL,
  receipt_id TEXT REFERENCES receipts(id) ON DELETE SET NULL,
  PRIMARY KEY (uploader, request_id)
);
"""

DOWN = """
DROP TABLE receipt_requests;
DROP TABLE receipt_photos;
DROP TABLE warranties;
ALTER TABLE lines DROP COLUMN code_fold;
ALTER TABLE receipts DROP COLUMN origin;
ALTER TABLE receipts DROP COLUMN barcode_format;
ALTER TABLE receipts DROP COLUMN barcode;
ALTER TABLE receipts DROP COLUMN number;
"""
