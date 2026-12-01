-- 0009_disputes_records.sql — one record per disputed ticket: the driver's reason, then the member's decision and why
-- (Karim's slice, team work plan step 6; ADR-29). Additions only.
--
-- A ticket is disputed at most once, so a dispute is keyed by its ticket. The decision completes the record, so the
-- application role may read, add and update records here, but never delete one.
-- Run as the database owner after 0008 (npm run db:migrate). Safe to run twice.

CREATE SCHEMA IF NOT EXISTS disputes;
GRANT USAGE ON SCHEMA disputes TO sayes_application;

CREATE TABLE IF NOT EXISTS disputes.records (
  record_table text   NOT NULL,
  record_key   text   NOT NULL,
  position     bigint GENERATED ALWAYS AS IDENTITY,
  record       json   NOT NULL,
  PRIMARY KEY (record_table, record_key)
);

GRANT SELECT, INSERT, UPDATE ON disputes.records TO sayes_application;
