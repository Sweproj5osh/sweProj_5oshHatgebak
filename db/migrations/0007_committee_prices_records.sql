-- 0007_committee_prices_records.sql — where the committee's dated price versions are kept (finding 1: the price list
-- leaves memory for PostgreSQL, ADR-21; Karim's slice, team work plan). Additions only.
--
-- A price version is stored whole, under its key, like every other module's records (0005). A version is never edited
-- and never removed: a price change is a new version with a later start (task B3). So the application role may read
-- and add records here, but not change or delete them.
-- Run as the database owner after 0006 (npm run db:migrate). Safe to run twice.

CREATE TABLE IF NOT EXISTS committee_prices.records (
  record_table text   NOT NULL,
  record_key   text   NOT NULL,
  position     bigint GENERATED ALWAYS AS IDENTITY,
  record       json   NOT NULL,
  PRIMARY KEY (record_table, record_key)
);

GRANT SELECT, INSERT ON committee_prices.records TO sayes_application;
