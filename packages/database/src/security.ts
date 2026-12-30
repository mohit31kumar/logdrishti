import { DataTypes, Model } from "sequelize";
import type { Sequelize, Transaction } from "sequelize";

export const securitySchema = `
CREATE TABLE users (
 id uuid PRIMARY KEY, email varchar(254) NOT NULL UNIQUE CHECK (email=lower(email)),
 name varchar(100) NOT NULL, password_hash text, verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE organizations (
 id uuid PRIMARY KEY, name varchar(100) NOT NULL, personal_owner_id uuid UNIQUE REFERENCES users(id),
 redaction jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE organization_members (
 organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
 user_id uuid REFERENCES users(id) ON DELETE CASCADE,
 role varchar(16) NOT NULL CHECK (role IN ('owner','admin','developer','viewer')),
 PRIMARY KEY (organization_id,user_id)
);
CREATE UNIQUE INDEX organization_one_owner ON organization_members(organization_id) WHERE role='owner';
CREATE TABLE projects (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 name varchar(100) NOT NULL, retention_days integer NOT NULL CHECK (retention_days BETWEEN 1 AND 90),
 redaction jsonb NOT NULL DEFAULT '{}'::jsonb, daily_limit integer NOT NULL DEFAULT 100000 CHECK (daily_limit > 0),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,id)
);
CREATE TABLE project_members (
 organization_id uuid NOT NULL, project_id uuid NOT NULL, user_id uuid NOT NULL,
 role varchar(16) NOT NULL CHECK(role IN ('developer','viewer')),
 PRIMARY KEY(project_id,user_id),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,user_id) REFERENCES organization_members(organization_id,user_id) ON DELETE CASCADE
);
CREATE TABLE verification_tokens (
 hash char(64) PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, purpose varchar(20) NOT NULL DEFAULT 'verify'
);
CREATE TABLE auth_sessions (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 refresh_hash char(64) NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE TABLE used_refresh_tokens (
 session_id uuid REFERENCES auth_sessions(id) ON DELETE CASCADE, hash char(64) NOT NULL, PRIMARY KEY(session_id,hash)
);
CREATE TABLE oauth_identities (
 provider varchar(16) NOT NULL, subject varchar(100) NOT NULL, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY(provider,subject), UNIQUE(provider,user_id)
);
CREATE TABLE api_keys (
 id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 name varchar(100) NOT NULL, hash char(64) NOT NULL UNIQUE, prefix varchar(20) NOT NULL,
 environment varchar(128) NOT NULL, service varchar(128) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
);
CREATE TABLE invitations (
 id uuid PRIMARY KEY, organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE NOT NULL,
 email varchar(254) NOT NULL, role varchar(16) NOT NULL CHECK(role IN ('admin','developer','viewer')),
 hash char(64) NOT NULL UNIQUE, expires_at timestamptz NOT NULL, accepted_at timestamptz
);
CREATE TABLE audit_events (
 id uuid PRIMARY KEY, organization_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action varchar(100) NOT NULL,
 target_id uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_org_time ON audit_events(organization_id,created_at DESC);
`;
export const securityDown = `DROP TABLE audit_events,invitations,api_keys,oauth_identities,used_refresh_tokens,auth_sessions,verification_tokens,project_members,projects,organization_members,organizations,users`;

// Per-connection models; SQL transactions below use explicit bound parameters for locking and tenant joins.
export function defineSecurityModels(sequelize: Sequelize) {
  class User extends Model {}
  User.init(
    {
      id: { type: DataTypes.UUID, primaryKey: true },
      email: DataTypes.STRING(254),
      name: DataTypes.STRING(100),
      password_hash: DataTypes.TEXT,
      verified_at: DataTypes.DATE,
      created_at: DataTypes.DATE,
    },
    { sequelize, tableName: "users", timestamps: false },
  );
  class Organization extends Model {}
  Organization.init(
    {
      id: { type: DataTypes.UUID, primaryKey: true },
      name: DataTypes.STRING(100),
      personal_owner_id: DataTypes.UUID,
      redaction: DataTypes.JSONB,
      created_at: DataTypes.DATE,
    },
    { sequelize, tableName: "organizations", timestamps: false },
  );
  class Project extends Model {}
  Project.init(
    {
      id: { type: DataTypes.UUID, primaryKey: true },
      organization_id: DataTypes.UUID,
      name: DataTypes.STRING(100),
      retention_days: DataTypes.INTEGER,
      redaction: DataTypes.JSONB,
      daily_limit: DataTypes.INTEGER,
      created_at: DataTypes.DATE,
    },
    { sequelize, tableName: "projects", timestamps: false },
  );
  class ApiKey extends Model {}
  ApiKey.init(
    {
      id: { type: DataTypes.UUID, primaryKey: true },
      project_id: DataTypes.UUID,
      name: DataTypes.STRING(100),
      hash: DataTypes.STRING(64),
      prefix: DataTypes.STRING(20),
      environment: DataTypes.STRING(128),
      service: DataTypes.STRING(128),
      created_at: DataTypes.DATE,
      revoked_at: DataTypes.DATE,
    },
    { sequelize, tableName: "api_keys", timestamps: false },
  );
  return { User, Organization, Project, ApiKey };
}
export async function rows<T extends object>(
  db: Sequelize,
  sql: string,
  bind: unknown[] = [],
  transaction?: Transaction,
): Promise<T[]> {
  const [result] = await db.query(sql, { bind, transaction });
  return result as T[];
}
export type { Sequelize, Transaction };
