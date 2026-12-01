-- 0006_approvals_records.sql — where the approvals desk keeps its requests (Karim's slice, team work plan). Additions only.
--
-- An approval request is stored whole, under its key, like every other module's records (0005). A request is never
-- removed: it moves from pending to approved or rejected, so the application role may read, add and replace records
-- here, but not delete them.
-- Run as the database owner after 0005 (npm run db:migrate). Safe to run twice.

CREATE TABLE IF NOT EXISTS approvals.records (
  record_table text   NOT NULL,
  record_key   text   NOT NULL,
  position     bigint GENERATED ALWAYS AS IDENTITY,
  record       json   NOT NULL,
  PRIMARY KEY (record_table, record_key)
);

GRANT SELECT, INSERT, UPDATE ON approvals.records TO sayes_application;
