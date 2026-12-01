-- 0008_waivers_records.sql — one record per waiver: who waived which ticket, when and why, so the Chair can review a
-- member who waives often (ADR-29, Karim's slice, team work plan). Additions only.
--
-- A ticket is waived at most once (waived is final, task B9), so a waiver is keyed by its ticket. A waiver is never
-- edited or removed: the application role may read and add records here, nothing else.
-- Run as the database owner after 0007 (npm run db:migrate). Safe to run twice.

CREATE SCHEMA IF NOT EXISTS waivers;
GRANT USAGE ON SCHEMA waivers TO sayes_application;

CREATE TABLE IF NOT EXISTS waivers.records (
  record_table text   NOT NULL,
  record_key   text   NOT NULL,
  position     bigint GENERATED ALWAYS AS IDENTITY,
  record       json   NOT NULL,
  PRIMARY KEY (record_table, record_key)
);

GRANT SELECT, INSERT ON waivers.records TO sayes_application;
