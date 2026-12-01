-- 0008_messages_records.sql — keyed records for the messages-and-complaints schemas (ADR-21). Additions only.
-- The driver's misconduct reports and ratings, the notifications sent to people, and the photo evidence live in the
-- schemas 0001 created for them, each as whole records under a key, like every module's records since 0005.
-- Run as the database owner after 0007 (npm run db:migrate).

CREATE TABLE IF NOT EXISTS complaints_inspections_ratings.records (
  record_table text   NOT NULL,
  record_key   text   NOT NULL,
  position     bigint GENERATED ALWAYS AS IDENTITY,
  record       json   NOT NULL,
  PRIMARY KEY (record_table, record_key)
);
CREATE TABLE IF NOT EXISTS notifications.records (
  record_table text   NOT NULL,
  record_key   text   NOT NULL,
  position     bigint GENERATED ALWAYS AS IDENTITY,
  record       json   NOT NULL,
  PRIMARY KEY (record_table, record_key)
);
CREATE TABLE IF NOT EXISTS evidence.records (
  record_table text   NOT NULL,
  record_key   text   NOT NULL,
  position     bigint GENERATED ALWAYS AS IDENTITY,
  record       json   NOT NULL,
  PRIMARY KEY (record_table, record_key)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON complaints_inspections_ratings.records, notifications.records, evidence.records TO sayes_application;
