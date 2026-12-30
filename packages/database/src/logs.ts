import { DataTypes, Model } from "sequelize";
import type { Sequelize } from "sequelize";
export const logSchema = `
ALTER TABLE projects ADD COLUMN log_cursor bigint NOT NULL DEFAULT 0;
CREATE TABLE log_events (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, cursor bigint NOT NULL,
 event_id uuid NOT NULL, timestamp timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 level varchar(10) NOT NULL, service varchar(128) NOT NULL, environment varchar(128) NOT NULL,
 source varchar(16) NOT NULL, message text NOT NULL, instance_id uuid NOT NULL, session_id uuid NOT NULL,
 payload jsonb NOT NULL, PRIMARY KEY(project_id,cursor), UNIQUE(project_id,event_id)
);
CREATE INDEX logs_project_time ON log_events(project_id,received_at DESC);
CREATE INDEX logs_project_scope ON log_events(project_id,environment,service,level,cursor DESC);
CREATE TABLE log_receipts (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, event_id uuid NOT NULL,
 fingerprint char(64) NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(project_id,event_id)
);
CREATE INDEX log_receipt_time ON log_receipts(received_at);
CREATE TABLE daily_usage (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, day date NOT NULL,
 events integer NOT NULL DEFAULT 0, PRIMARY KEY(project_id,day)
);
CREATE TABLE service_sessions (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE, session_id uuid NOT NULL,
 instance_id uuid NOT NULL, service varchar(128) NOT NULL, environment varchar(128) NOT NULL,
 started_at timestamptz NOT NULL, last_seen timestamptz NOT NULL DEFAULT now(),
 signal_at timestamptz NOT NULL, ended_at timestamptz, payload jsonb NOT NULL,
 PRIMARY KEY(project_id,session_id)
);
CREATE INDEX sessions_project_seen ON service_sessions(project_id,last_seen DESC);
`;
export const logDown = `DROP TABLE service_sessions,daily_usage,log_receipts,log_events; ALTER TABLE projects DROP COLUMN log_cursor;`;
export function defineLogModels(sequelize: Sequelize) {
  class LogEvent extends Model {}
  LogEvent.init(
    {
      project_id: { type: DataTypes.UUID, primaryKey: true },
      cursor: { type: DataTypes.BIGINT, primaryKey: true },
      event_id: DataTypes.UUID,
      timestamp: DataTypes.DATE,
      received_at: DataTypes.DATE,
      level: DataTypes.STRING,
      service: DataTypes.STRING,
      environment: DataTypes.STRING,
      source: DataTypes.STRING,
      message: DataTypes.TEXT,
      instance_id: DataTypes.UUID,
      session_id: DataTypes.UUID,
      payload: DataTypes.JSONB,
    },
    { sequelize, tableName: "log_events", timestamps: false },
  );
  class ServiceSession extends Model {}
  ServiceSession.init(
    {
      project_id: { type: DataTypes.UUID, primaryKey: true },
      session_id: { type: DataTypes.UUID, primaryKey: true },
      instance_id: DataTypes.UUID,
      service: DataTypes.STRING,
      environment: DataTypes.STRING,
      started_at: DataTypes.DATE,
      last_seen: DataTypes.DATE,
      signal_at: DataTypes.DATE,
      ended_at: DataTypes.DATE,
      payload: DataTypes.JSONB,
    },
    { sequelize, tableName: "service_sessions", timestamps: false },
  );
  return { LogEvent, ServiceSession };
}
