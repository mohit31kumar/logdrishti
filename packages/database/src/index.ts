import { DataTypes, Model, Sequelize } from "sequelize";
import type { ModelStatic, Optional } from "sequelize";
import { SequelizeStorage, Umzug } from "umzug";
import type { MigrationParams } from "umzug";
import { securitySchema, securityDown } from "./security.js";
export * from "./security.js";
import { logSchema, logDown } from "./logs.js";
export * from "./logs.js";

export interface DatabaseOptions {
  url: string;
  ssl?: boolean;
  poolMax?: number;
}
export function createDatabase(options: DatabaseOptions): Sequelize {
  // Sequelize merges PostgreSQL URI parameters into dialectOptions. When
  // verified TLS is requested, a URI must not be able to downgrade it.
  const url = new URL(options.url);
  if (options.ssl) url.searchParams.set("sslmode", "verify-full");
  const db = new Sequelize(options.ssl ? url.toString() : options.url, {
    dialect: "postgres",
    logging: false,
    pool: { max: options.poolMax ?? 10, min: 0, acquire: 5000, idle: 10000 },
    dialectOptions: {
      connectionTimeoutMillis: 5000,
      ...(options.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
    },
  });
  if (options.ssl) {
    db.addHook("beforeConnect", (config) => {
      const dialect = config.dialectOptions as
        { ssl?: object | boolean } | undefined;
      // Preserve explicitly configured CA/client certificate options, but
      // enforce certificate and hostname validation even when the Node
      // process was started with permissive TLS defaults.
      Object.assign((config.dialectOptions ??= {}), {
        ssl: {
          ...(typeof dialect?.ssl === "object" ? dialect.ssl : {}),
          rejectUnauthorized: true,
        },
      });
    });
  }
  return db;
}

interface MetadataAttributes {
  key: string;
  value: string;
  createdAt: Date;
  updatedAt: Date;
}
type MetadataCreation = Optional<MetadataAttributes, "createdAt" | "updatedAt">;
export function defineFoundationModel(
  sequelize: Sequelize,
): ModelStatic<Model<MetadataAttributes, MetadataCreation>> {
  // Define per connection: multiple API instances and tests must not share a global model binding.
  class PlatformMetadata extends Model<MetadataAttributes, MetadataCreation> {
    declare key: string;
    declare value: string;
    declare createdAt: Date;
    declare updatedAt: Date;
  }
  PlatformMetadata.init(
    {
      key: { type: DataTypes.STRING(100), primaryKey: true },
      value: { type: DataTypes.TEXT, allowNull: false },
      createdAt: DataTypes.DATE,
      updatedAt: DataTypes.DATE,
    },
    { sequelize, tableName: "platform_metadata", underscored: true },
  );
  return PlatformMetadata;
}

type Context = ReturnType<Sequelize["getQueryInterface"]>;
export function createMigrator(sequelize: Sequelize) {
  return new Umzug<Context>({
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({
      sequelize,
      tableName: "schema_migrations",
    }),
    logger: console,
    migrations: [
      {
        name: "0001-foundation",
        async up({ context }: MigrationParams<Context>) {
          await context.sequelize.transaction(async (transaction) => {
            await context.createTable(
              "platform_metadata",
              {
                key: {
                  type: DataTypes.STRING(100),
                  primaryKey: true,
                  allowNull: false,
                },
                value: { type: DataTypes.TEXT, allowNull: false },
                created_at: { type: DataTypes.DATE, allowNull: false },
                updated_at: { type: DataTypes.DATE, allowNull: false },
              },
              { transaction },
            );
          });
        },
        async down({ context }: MigrationParams<Context>) {
          await context.dropTable("platform_metadata");
        },
      },
      {
        name: "0002-security",
        async up({ context }) {
          await context.sequelize.transaction(async (transaction) => {
            await context.sequelize.query(securitySchema, { transaction });
          });
        },
        async down({ context }) {
          await context.sequelize.query(securityDown);
        },
      },
      {
        name: "0003-logs",
        async up({ context }) {
          await context.sequelize.transaction(async (transaction) => {
            await context.sequelize.query(logSchema, { transaction });
          });
        },
        async down({ context }) {
          await context.sequelize.transaction(async (transaction) => {
            await context.sequelize.query(logDown, { transaction });
          });
        },
      },
    ],
  });
}
export * from "./maintenance.js";
