import type { Sequelize } from "sequelize";
import { rows } from "./security.js";
// Bounded deletes avoid monopolizing PostgreSQL. Each statement commits independently;
// repeated jobs and multiple workers are safe, with SKIP LOCKED around event batches.
export async function maintainDatabase(db: Sequelize, batch = 1000) {
  const bounded = Math.min(5000, Math.max(1, Math.trunc(batch)));
  await rows(
    db,
    `WITH expired AS (SELECT l.project_id,l.cursor FROM log_events l JOIN projects p ON p.id=l.project_id WHERE l.received_at<now()-p.retention_days*interval '1 day' ORDER BY l.received_at LIMIT $1 FOR UPDATE OF l SKIP LOCKED) DELETE FROM log_events l USING expired e WHERE l.project_id=e.project_id AND l.cursor=e.cursor`,
    [bounded],
  );
  await rows(
    db,
    `WITH expired AS (SELECT project_id,event_id FROM log_receipts WHERE received_at<now()-interval '90 days' LIMIT $1 FOR UPDATE SKIP LOCKED) DELETE FROM log_receipts r USING expired e WHERE r.project_id=e.project_id AND r.event_id=e.event_id`,
    [bounded],
  );
  await rows(
    db,
    `WITH expired AS (SELECT project_id,session_id FROM service_sessions WHERE last_seen<now()-interval '90 days' LIMIT $1 FOR UPDATE SKIP LOCKED) DELETE FROM service_sessions s USING expired e WHERE s.project_id=e.project_id AND s.session_id=e.session_id`,
    [bounded],
  );
  await rows(
    db,
    `DELETE FROM daily_usage WHERE day<(now() AT TIME ZONE 'UTC')::date-90`,
  );
  await rows(db, `DELETE FROM verification_tokens WHERE expires_at<now()`);
  await rows(
    db,
    `DELETE FROM auth_sessions WHERE expires_at<now() OR revoked_at<now()-interval '7 days'`,
  );
  await rows(db, `DELETE FROM invitations WHERE expires_at<now()`);
}
