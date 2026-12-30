import crypto from "node:crypto";
import express from "express";
import type { Request, Response } from "express";
import argon2 from "argon2";
import { SignJWT, jwtVerify } from "jose";
import { z } from "@logdrishti/shared";
import type { Environment } from "@logdrishti/shared";
import { rows, defineSecurityModels } from "@logdrishti/database";
import type { Sequelize, Transaction } from "@logdrishti/database";
import type { createRedis } from "@logdrishti/redis";

type Redis = ReturnType<typeof createRedis>;
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const hash = (s: string) =>
  crypto.createHash("sha256").update(s).digest("hex");
export const token = () => crypto.randomBytes(32).toString("base64url");
const uuid = () => crypto.randomUUID();
const id = z.uuid();
const email = z
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
const name = z.string().trim().min(1).max(100);
const password = z.string().min(12).max(128);
const scope = z.string().trim().min(1).max(128);
const policy = z
  .object({
    enabled: z.boolean().optional(),
    keys: z.array(z.string().min(1).max(100)).max(100).optional(),
    useDefaults: z.boolean().optional(),
    literals: z.array(z.string().min(1).max(200)).max(100).optional(),
  })
  .strict();
type User = {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  verified_at: Date | null;
};
type Org = { id: string; name: string; role: string };
type Project = {
  id: string;
  organization_id: string;
  name: string;
  retention_days: number;
  role: string;
  redaction: unknown;
  daily_limit: number;
};
export interface SecurityOptions {
  db: Sequelize;
  redis: Redis;
  env: Environment;
  origin: string;
  signingKey: string;
  mail: (to: string, subject: string, text: string) => Promise<void>;
  shutdownSignal?: AbortSignal;
  github?: { clientId: string; clientSecret: string };
  fetcher?: typeof fetch;
}
function parseCookies(req: Request) {
  return Object.fromEntries(
    (req.headers.cookie ?? "")
      .split(";")
      .map((x) => x.trim().split("=", 2))
      .filter((x) => x.length === 2),
  ) as Record<string, string>;
}
export interface Security {
  router: express.Router;
  authenticate(req: Request): Promise<{ user: User; sid: string }>;
  orgAccess(user: string, org: string, admin?: boolean): Promise<Org>;
  projectAccess(
    user: string,
    project: string,
    admin?: boolean,
  ): Promise<Project>;
  audit(
    org: string,
    actor: string,
    action: string,
    target: string | null,
    tx?: Transaction,
  ): Promise<void>;
  limit(key: string, max: number, seconds: number): Promise<void>;
  guardOrigin(req: Request): void;
  models: ReturnType<typeof defineSecurityModels>;
  options: SecurityOptions;
}
export function createSecurity(options: SecurityOptions): Security {
  const { db, redis, env, origin } = options;
  const models = defineSecurityModels(db);
  const signingKey = new TextEncoder().encode(options.signingKey);
  if (signingKey.length < 32)
    throw new Error("JWT_SIGNING_KEY must contain at least 32 bytes");
  const secure = env.NODE_ENV === "production";
  if (
    new URL(origin).origin !== origin ||
    (secure && !origin.startsWith("https://"))
  )
    throw new Error("APP_ORIGIN must be an origin; production requires HTTPS");
  const router = express.Router();
  const cookie = {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
  };
  const clear = (res: Response) => {
    res.clearCookie("ld_access", cookie);
    res.clearCookie("ld_refresh", cookie);
  };
  const guardOrigin = (req: Request) => {
    if (req.get("origin") !== origin)
      throw new ApiError(403, "Invalid request origin");
  };
  async function limit(key: string, max: number, seconds: number) {
    // Atomically increment and expire; fail closed if Redis is unavailable.
    const count = await redis.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
      { keys: ["logdrishti:rate:" + hash(key)], arguments: [String(seconds)] },
    );
    if (Number(count) > max) throw new ApiError(429, "Too many requests");
  }
  async function audit(
    org: string,
    actor: string,
    action: string,
    target: string | null,
    tx?: Transaction,
  ) {
    await rows(
      db,
      "INSERT INTO audit_events(id,organization_id,actor_id,action,target_id) VALUES($1,$2,$3,$4,$5)",
      [uuid(), org, actor, action, target],
      tx,
    );
  }
  async function personal(user: string, display: string, tx: Transaction) {
    const org = uuid();
    await rows(
      db,
      "INSERT INTO organizations(id,name,personal_owner_id) VALUES($1,$2,$3)",
      [org, (display + " workspace").slice(0, 100), user],
      tx,
    );
    await rows(
      db,
      "INSERT INTO organization_members VALUES($1,$2,'owner')",
      [org, user],
      tx,
    );
  }
  async function issue(
    res: Response,
    user: string,
    sid: string,
    secret: string,
  ) {
    const access = await new SignJWT({ sid })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user)
      .setIssuer("logdrishti")
      .setAudience("dashboard")
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(signingKey);
    res.cookie("ld_access", access, { ...cookie, maxAge: 600000 });
    res.cookie("ld_refresh", sid + "." + secret, {
      ...cookie,
      maxAge: 30 * 86400000,
    });
  }
  async function newSession(res: Response, user: string) {
    const sid = uuid(),
      secret = token();
    await rows(
      db,
      "INSERT INTO auth_sessions(id,user_id,refresh_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 days')",
      [sid, user, hash(secret)],
    );
    await issue(res, user, sid, secret);
  }
  async function authenticate(
    req: Request,
  ): Promise<{ user: User; sid: string }> {
    let sub: string | undefined, sid: unknown;
    try {
      const { payload } = await jwtVerify(
        parseCookies(req).ld_access ?? "",
        signingKey,
        { algorithms: ["HS256"], issuer: "logdrishti", audience: "dashboard" },
      );
      sub = payload.sub;
      sid = payload.sid;
    } catch {
      throw new ApiError(401, "Sign in required");
    }
    if (!id.safeParse(sub).success || !id.safeParse(sid).success)
      throw new ApiError(401, "Sign in required");
    const [user] = await rows<User>(
      db,
      "SELECT u.* FROM users u JOIN auth_sessions s ON s.user_id=u.id WHERE u.id=$1 AND s.id=$2 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.verified_at IS NOT NULL",
      [sub, sid],
    );
    if (!user) throw new ApiError(401, "Sign in required");
    return { user, sid: String(sid) };
  }
  async function orgAccess(user: string, org: string, admin = false) {
    const [membership] = await rows<Org>(
      db,
      "SELECT o.id,o.name,m.role FROM organizations o JOIN organization_members m ON o.id=m.organization_id WHERE o.id=$1 AND m.user_id=$2",
      [id.parse(org), user],
    );
    if (!membership || (admin && !["admin", "owner"].includes(membership.role)))
      throw new ApiError(404, "Organization not found");
    return membership;
  }
  async function projectAccess(user: string, project: string, admin = false) {
    const [p] = await rows<Project>(
      db,
      "SELECT p.*, CASE WHEN m.role IN ('admin','owner') THEN m.role ELSE pm.role END AS role FROM projects p JOIN organization_members m ON m.organization_id=p.organization_id AND m.user_id=$2 LEFT JOIN project_members pm ON pm.project_id=p.id AND pm.user_id=m.user_id WHERE p.id=$1 AND (m.role IN ('admin','owner') OR pm.user_id IS NOT NULL)",
      [id.parse(project), user],
    );
    if (!p || (admin && !["admin", "owner"].includes(p.role)))
      throw new ApiError(404, "Project not found");
    return p;
  }
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) guardOrigin(req);
      next();
    } catch (e) {
      next(e);
    }
  });
  router.get("/auth/config", (_req, res) =>
    res.json({
      registrationMode: env.REGISTRATION_MODE,
      github: Boolean(options.github),
    }),
  );
  router.post("/auth/register", async (req, res) => {
    const body = z
      .object({
        email,
        name,
        password,
        invitation: z.string().max(128).optional(),
      })
      .strict()
      .parse(req.body);
    await limit("register:" + req.ip, env.REGISTRATION_RATE_LIMIT ?? 10, 3600);
    await limit("register-global", env.REGISTRATION_GLOBAL_LIMIT, 3600);
    if (env.REGISTRATION_MODE === "disabled")
      throw new ApiError(403, "Registration disabled");
    if (env.REGISTRATION_MODE === "invitation-only" || body.invitation) {
      const [invite] = await rows(
        db,
        "SELECT id FROM invitations WHERE hash=$1 AND email=$2 AND expires_at>now() AND accepted_at IS NULL",
        [hash(body.invitation ?? ""), body.email],
      );
      if (!invite) throw new ApiError(403, "Valid invitation required");
    }
    const verification = token(),
      user = uuid();
    const passwordHash = await argon2.hash(body.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    const created = await db.transaction(async (tx) => {
      const [inserted] = await rows<{ id: string }>(
        db,
        "INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING RETURNING id",
        [user, body.email, body.name, passwordHash],
        tx,
      );
      if (!inserted) return false;
      await personal(user, body.name, tx);
      await rows(
        db,
        "INSERT INTO verification_tokens(hash,user_id,expires_at) VALUES($1,$2,now()+interval '24 hours')",
        [hash(verification), user],
        tx,
      );
      return true;
    });
    if (created)
      await options.mail(
        body.email,
        "Verify your LogDrishti email",
        origin + "/#verify=" + verification,
      );
    res.status(202).json({
      message: "If eligible, check your email to verify your account.",
    });
  });
  router.post("/auth/resend", async (req, res) => {
    const { email: address } = z.object({ email }).parse(req.body);
    await limit("resend:" + address, 3, 3600);
    await limit("resend-ip:" + req.ip, 10, 3600);
    const verification = token();
    const [user] = await rows<{ id: string }>(
      db,
      "SELECT id FROM users WHERE email=$1 AND verified_at IS NULL",
      [address],
    );
    if (user) {
      await rows(
        db,
        "INSERT INTO verification_tokens(hash,user_id,expires_at) VALUES($1,$2,now()+interval '24 hours')",
        [hash(verification), user.id],
      );
      await options.mail(
        address,
        "Verify your LogDrishti email",
        origin + "/#verify=" + verification,
      );
    }
    res.status(202).json({ message: "If eligible, check your email." });
  });
  router.post("/auth/verify", async (req, res) => {
    const body = z
      .object({ token: z.string().min(20).max(128) })
      .parse(req.body);
    await limit("verify:" + req.ip, 30, 300);
    await db.transaction(async (tx) => {
      const [record] = await rows<{ user_id: string }>(
        db,
        "DELETE FROM verification_tokens WHERE hash=$1 AND expires_at>now() AND purpose='verify' RETURNING user_id",
        [hash(body.token)],
        tx,
      );
      if (!record)
        throw new ApiError(400, "Invalid or expired verification link");
      await rows(
        db,
        "UPDATE users SET verified_at=COALESCE(verified_at,now()) WHERE id=$1",
        [record.user_id],
        tx,
      );
      await rows(
        db,
        "DELETE FROM verification_tokens WHERE user_id=$1 AND purpose='verify'",
        [record.user_id],
        tx,
      );
    });
    res.json({ verified: true });
  });
  router.post("/auth/password/forgot", async (req, res) => {
    const { email: address } = z.object({ email }).parse(req.body);
    await limit("reset:" + address, 3, 3600);
    await limit("reset-ip:" + req.ip, 10, 3600);
    const [user] = await rows<{ id: string }>(
      db,
      "SELECT id FROM users WHERE email=$1 AND verified_at IS NOT NULL",
      [address],
    );
    if (user) {
      const secret = token();
      await rows(
        db,
        "INSERT INTO verification_tokens(hash,user_id,expires_at,purpose) VALUES($1,$2,now()+interval '1 hour','reset')",
        [hash(secret), user.id],
      );
      await options.mail(
        address,
        "Reset your LogDrishti password",
        origin + "/#reset=" + secret,
      );
    }
    res.status(202).json({ message: "If eligible, check your email." });
  });
  router.post("/auth/password/reset", async (req, res) => {
    const body = z
      .object({ token: z.string().min(20).max(128), password })
      .parse(req.body);
    await limit("reset-submit:" + req.ip, 10, 300);
    const passwordHash = await argon2.hash(body.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    await db.transaction(async (tx) => {
      const [record] = await rows<{ user_id: string }>(
        db,
        "DELETE FROM verification_tokens WHERE hash=$1 AND expires_at>now() AND purpose='reset' RETURNING user_id",
        [hash(body.token)],
        tx,
      );
      if (!record) throw new ApiError(400, "Invalid or expired reset link");
      await rows(
        db,
        "UPDATE users SET password_hash=$2 WHERE id=$1",
        [record.user_id, passwordHash],
        tx,
      );
      await rows(
        db,
        "DELETE FROM verification_tokens WHERE user_id=$1 AND purpose='reset'",
        [record.user_id],
        tx,
      );
      await rows(
        db,
        "UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
        [record.user_id],
        tx,
      );
    });
    clear(res);
    res.json({ reset: true });
  });
  router.post("/auth/login", async (req, res) => {
    const body = z
      .object({ email, password: z.string().min(1).max(128) })
      .parse(req.body);
    await limit("login:" + req.ip, 30, 300);
    await limit("login-email:" + body.email, 10, 300);
    const [user] = await rows<User>(db, "SELECT * FROM users WHERE email=$1", [
      body.email,
    ]);
    // Both existing and unknown accounts perform Argon2 work.
    const valid = user?.password_hash
      ? await argon2.verify(user.password_hash, body.password)
      : await argon2
          .hash(body.password, {
            type: argon2.argon2id,
            memoryCost: 65536,
            timeCost: 3,
            parallelism: 1,
          })
          .then(() => false);
    if (!user || !valid || !user.verified_at)
      throw new ApiError(401, "Invalid credentials or unverified email");
    await newSession(res, user.id);
    res.json({ id: user.id, email: user.email, name: user.name });
  });
  router.post("/auth/refresh", async (req, res) => {
    const [sid, secret] = (parseCookies(req).ld_refresh ?? "").split(".");
    if (!id.safeParse(sid).success || !secret)
      throw new ApiError(401, "Sign in required");
    await limit("refresh:" + sid, 60, 300);
    const next = token();
    const result = await db.transaction(async (tx) => {
      const [session] = await rows<{ user_id: string; refresh_hash: string }>(
        db,
        "SELECT user_id,refresh_hash FROM auth_sessions WHERE id=$1 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE",
        [sid],
        tx,
      );
      if (!session) return null;
      const digest = hash(secret);
      if (session.refresh_hash !== digest) {
        const [used] = await rows(
          db,
          "SELECT hash FROM used_refresh_tokens WHERE session_id=$1 AND hash=$2",
          [sid, digest],
          tx,
        );
        if (used)
          await rows(
            db,
            "UPDATE auth_sessions SET revoked_at=now() WHERE id=$1",
            [sid],
            tx,
          );
        return null;
      }
      await rows(
        db,
        "INSERT INTO used_refresh_tokens VALUES($1,$2)",
        [sid, digest],
        tx,
      );
      await rows(
        db,
        "UPDATE auth_sessions SET refresh_hash=$2 WHERE id=$1",
        [sid, hash(next)],
        tx,
      );
      return session.user_id;
    });
    if (!result) {
      clear(res);
      throw new ApiError(401, "Sign in required");
    }
    await issue(res, result, sid!, next);
    res.json({ refreshed: true });
  });
  router.post("/auth/logout", async (req, res) => {
    const [sid, secret] = (parseCookies(req).ld_refresh ?? "").split(".");
    if (id.safeParse(sid).success && secret)
      await rows(
        db,
        "UPDATE auth_sessions SET revoked_at=now() WHERE id=$1 AND refresh_hash=$2",
        [sid, hash(secret)],
      );
    clear(res);
    res.status(204).end();
  });
  router.get("/auth/me", async (req, res) => {
    const { user } = await authenticate(req);
    res.json({ id: user.id, email: user.email, name: user.name });
  });
  router.get("/organizations", async (req, res) => {
    const { user } = await authenticate(req);
    res.json(
      await rows(
        db,
        "SELECT o.id,o.name,m.role FROM organizations o JOIN organization_members m ON m.organization_id=o.id WHERE m.user_id=$1 ORDER BY o.created_at",
        [user.id],
      ),
    );
  });
  router.post("/organizations", async (req, res) => {
    const { user } = await authenticate(req);
    const body = z.object({ name }).parse(req.body);
    const org = uuid();
    await db.transaction(async (tx) => {
      await rows(
        db,
        "SELECT id FROM users WHERE id=$1 FOR UPDATE",
        [user.id],
        tx,
      );
      const [count] = await rows<{ count: string }>(
        db,
        "SELECT count(*) FROM organization_members WHERE user_id=$1 AND role='owner'",
        [user.id],
        tx,
      );
      if (Number(count?.count) >= (env.MAX_ORGANIZATIONS ?? 10))
        throw new ApiError(409, "Organization quota reached");
      await rows(
        db,
        "INSERT INTO organizations(id,name) VALUES($1,$2)",
        [org, body.name],
        tx,
      );
      await rows(
        db,
        "INSERT INTO organization_members VALUES($1,$2,'owner')",
        [org, user.id],
        tx,
      );
      await audit(org, user.id, "organization.create", org, tx);
    });
    res.status(201).json({ id: org, name: body.name, role: "owner" });
  });
  router.get("/organizations/:org/projects", async (req, res) => {
    const { user } = await authenticate(req);
    await orgAccess(user.id, req.params.org);
    res.json(
      await rows(
        db,
        "SELECT p.id,p.name,p.retention_days,CASE WHEN m.role IN ('owner','admin') THEN m.role ELSE pm.role END AS role FROM projects p JOIN organization_members m ON m.organization_id=p.organization_id AND m.user_id=$2 LEFT JOIN project_members pm ON pm.project_id=p.id AND pm.user_id=$2 WHERE p.organization_id=$1 AND (m.role IN ('owner','admin') OR pm.user_id IS NOT NULL) ORDER BY p.created_at",
        [req.params.org, user.id],
      ),
    );
  });
  router.post("/organizations/:org/projects", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    const body = z
      .object({
        name,
        retentionDays: z.number().int().min(1).max(90).optional(),
      })
      .parse(req.body);
    const project = uuid();
    await db.transaction(async (tx) => {
      await rows(
        db,
        "SELECT id FROM organizations WHERE id=$1 FOR UPDATE",
        [org.id],
        tx,
      );
      const [count] = await rows<{ count: string }>(
        db,
        "SELECT count(*) FROM projects WHERE organization_id=$1",
        [org.id],
        tx,
      );
      if (Number(count?.count) >= (env.MAX_PROJECTS ?? 20))
        throw new ApiError(409, "Project quota reached");
      await rows(
        db,
        "INSERT INTO projects(id,organization_id,name,retention_days) VALUES($1,$2,$3,$4)",
        [
          project,
          org.id,
          body.name,
          body.retentionDays ?? env.DEFAULT_RETENTION_DAYS,
        ],
        tx,
      );
      await audit(org.id, user.id, "project.create", project, tx);
    });
    res.status(201).json({ id: project, name: body.name });
  });
  router.get("/projects/:project", async (req, res) => {
    const { user } = await authenticate(req);
    const p = await projectAccess(user.id, req.params.project, true);
    res.json(p);
  });
  router.patch("/projects/:project", async (req, res) => {
    const { user } = await authenticate(req);
    const p = await projectAccess(user.id, req.params.project, true);
    const body = z
      .object({
        retentionDays: z.number().int().min(1).max(90),
        dailyLimit: z.number().int().min(100).max(10000000).optional(),
        redaction: policy.optional(),
      })
      .parse(req.body);
    await db.transaction(async (tx) => {
      await rows(
        db,
        "UPDATE projects SET retention_days=$2,redaction=COALESCE($3::jsonb,redaction),daily_limit=COALESCE($4,daily_limit) WHERE id=$1",
        [
          p.id,
          body.retentionDays,
          body.redaction ? JSON.stringify(body.redaction) : null,
          body.dailyLimit ?? null,
        ],
        tx,
      );
      await audit(p.organization_id, user.id, "project.update", p.id, tx);
    });
    res.json({ updated: true });
  });
  router.get("/organizations/:org/redaction", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    const [policy] = await rows(
      db,
      "SELECT redaction FROM organizations WHERE id=$1",
      [org.id],
    );
    res.json(policy);
  });
  router.patch("/organizations/:org/redaction", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    const body = policy.parse(req.body);
    await db.transaction(async (tx) => {
      await rows(
        db,
        "UPDATE organizations SET redaction=$2::jsonb WHERE id=$1",
        [org.id, JSON.stringify(body)],
        tx,
      );
      await audit(org.id, user.id, "organization.redaction", org.id, tx);
    });
    res.json({ updated: true });
  });
  router.get("/projects/:project/keys", async (req, res) => {
    const { user } = await authenticate(req);
    const p = await projectAccess(user.id, req.params.project, true);
    res.json(
      await rows(
        db,
        "SELECT id,name,prefix,environment,service,created_at,revoked_at FROM api_keys WHERE project_id=$1 ORDER BY created_at DESC",
        [p.id],
      ),
    );
  });
  router.post("/projects/:project/keys", async (req, res) => {
    const { user } = await authenticate(req);
    const p = await projectAccess(user.id, req.params.project, true);
    const body = z
      .object({ name, environment: scope, service: scope })
      .parse(req.body);
    const key = "ld_" + token(),
      keyId = uuid();
    await db.transaction(async (tx) => {
      await rows(
        db,
        "SELECT id FROM projects WHERE id=$1 FOR UPDATE",
        [p.id],
        tx,
      );
      const [count] = await rows<{ count: string }>(
        db,
        "SELECT count(*) FROM api_keys WHERE project_id=$1 AND revoked_at IS NULL",
        [p.id],
        tx,
      );
      if (Number(count?.count) >= (env.MAX_API_KEYS ?? 50))
        throw new ApiError(409, "API key quota reached");
      await rows(
        db,
        "INSERT INTO api_keys(id,project_id,name,hash,prefix,environment,service) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [
          keyId,
          p.id,
          body.name,
          hash(key),
          key.slice(0, 12),
          body.environment,
          body.service,
        ],
        tx,
      );
      await audit(p.organization_id, user.id, "key.create", keyId, tx);
    });
    res.status(201).json({ id: keyId, key, prefix: key.slice(0, 12) });
  });
  router.delete("/projects/:project/keys/:key", async (req, res) => {
    const { user } = await authenticate(req);
    const p = await projectAccess(user.id, req.params.project, true);
    await db.transaction(async (tx) => {
      const [key] = await rows(
        db,
        "UPDATE api_keys SET revoked_at=now() WHERE id=$1 AND project_id=$2 AND revoked_at IS NULL RETURNING id",
        [id.parse(req.params.key), p.id],
        tx,
      );
      if (!key) throw new ApiError(404, "Key not found");
      await audit(p.organization_id, user.id, "key.revoke", req.params.key, tx);
    });
    res.status(204).end();
  });
  router.get("/organizations/:org/members", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    res.json(
      await rows(
        db,
        "SELECT u.id,u.name,u.email,m.role FROM organization_members m JOIN users u ON u.id=m.user_id WHERE m.organization_id=$1",
        [org.id],
      ),
    );
  });
  router.post("/organizations/:org/invitations", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    const body = z
      .object({ email, role: z.enum(["admin", "developer", "viewer"]) })
      .parse(req.body);
    if (body.role === "admin" && org.role !== "owner")
      throw new ApiError(403, "Owner permission required");
    await limit("invite:" + org.id, 30, 3600);
    const secret = token(),
      invite = uuid();
    await rows(
      db,
      "INSERT INTO invitations(id,organization_id,email,role,hash,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '7 days')",
      [invite, org.id, body.email, body.role, hash(secret)],
    );
    await audit(org.id, user.id, "invitation.create", invite);
    await options.mail(
      body.email,
      "LogDrishti invitation",
      origin + "/#invite=" + secret,
    );
    res.status(201).json({ id: invite });
  });
  router.post("/invitations/accept", async (req, res) => {
    const { user } = await authenticate(req);
    const body = z
      .object({ token: z.string().min(20).max(128) })
      .parse(req.body);
    await db.transaction(async (tx) => {
      const [invite] = await rows<{
        id: string;
        organization_id: string;
        role: string;
      }>(
        db,
        "UPDATE invitations SET accepted_at=now() WHERE hash=$1 AND email=$2 AND accepted_at IS NULL AND expires_at>now() RETURNING id,organization_id,role",
        [hash(body.token), user.email],
        tx,
      );
      if (!invite) throw new ApiError(400, "Invalid or expired invitation");
      await rows(
        db,
        "INSERT INTO organization_members VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [invite.organization_id, user.id, invite.role],
        tx,
      );
      await audit(
        invite.organization_id,
        user.id,
        "invitation.accept",
        invite.id,
        tx,
      );
    });
    res.json({ accepted: true });
  });
  router.patch("/organizations/:org/members/:member", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    const member = id.parse(req.params.member);
    const body = z
      .object({ role: z.enum(["admin", "developer", "viewer"]) })
      .parse(req.body);
    await db.transaction(async (tx) => {
      const [target] = await rows<{ role: string }>(
        db,
        "SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2 FOR UPDATE",
        [org.id, member],
        tx,
      );
      if (
        !target ||
        target.role === "owner" ||
        (org.role !== "owner" &&
          (target.role === "admin" || body.role === "admin"))
      )
        throw new ApiError(403, "Role change forbidden");
      await rows(
        db,
        "UPDATE organization_members SET role=$3 WHERE organization_id=$1 AND user_id=$2",
        [org.id, member, body.role],
        tx,
      );
      await rows(
        db,
        "DELETE FROM project_members WHERE organization_id=$1 AND user_id=$2",
        [org.id, member],
        tx,
      );
      await audit(org.id, user.id, "member.role", member, tx);
    });
    res.json({ updated: true });
  });
  router.delete("/organizations/:org/members/:member", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    const member = id.parse(req.params.member);
    await db.transaction(async (tx) => {
      const [target] = await rows<{ role: string }>(
        db,
        "SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2 FOR UPDATE",
        [org.id, member],
        tx,
      );
      if (
        !target ||
        target.role === "owner" ||
        (org.role !== "owner" && target.role === "admin")
      )
        throw new ApiError(403, "Member removal forbidden");
      await rows(
        db,
        "DELETE FROM organization_members WHERE organization_id=$1 AND user_id=$2",
        [org.id, member],
        tx,
      );
      await audit(org.id, user.id, "member.remove", member, tx);
    });
    res.status(204).end();
  });
  router.post("/organizations/:org/transfer", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    if (org.role !== "owner")
      throw new ApiError(403, "Owner permission required");
    const body = z.object({ userId: id }).parse(req.body);
    if (body.userId === user.id)
      throw new ApiError(400, "Choose another member");
    await db.transaction(async (tx) => {
      const [existing] = await rows<{ personal_owner_id: string | null }>(
        db,
        "SELECT personal_owner_id FROM organizations WHERE id=$1 FOR UPDATE",
        [org.id],
        tx,
      );
      if (existing?.personal_owner_id)
        throw new ApiError(
          409,
          "Personal workspace ownership cannot be transferred",
        );
      const [target] = await rows(
        db,
        "SELECT user_id FROM organization_members WHERE organization_id=$1 AND user_id=$2",
        [org.id, body.userId],
        tx,
      );
      if (!target) throw new ApiError(404, "Member not found");
      const [old] = await rows(
        db,
        "UPDATE organization_members SET role='admin' WHERE organization_id=$1 AND user_id=$2 AND role='owner' RETURNING user_id",
        [org.id, user.id],
        tx,
      );
      if (!old) throw new ApiError(403, "Owner permission required");
      await rows(
        db,
        "UPDATE organization_members SET role='owner' WHERE organization_id=$1 AND user_id=$2",
        [org.id, body.userId],
        tx,
      );
      await audit(org.id, user.id, "organization.transfer", body.userId, tx);
    });
    res.json({ updated: true });
  });
  router.delete("/organizations/:org", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    if (org.role !== "owner")
      throw new ApiError(403, "Owner permission required");
    const [deleted] = await rows(
      db,
      "DELETE FROM organizations o WHERE o.id=$1 AND o.personal_owner_id IS NULL AND EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id=o.id AND m.user_id=$2 AND m.role='owner') RETURNING id",
      [org.id, user.id],
    );
    if (!deleted)
      throw new ApiError(409, "Personal workspace cannot be deleted");
    res.status(204).end();
  });
  router.put("/projects/:project/members/:member", async (req, res) => {
    const { user } = await authenticate(req);
    const p = await projectAccess(user.id, req.params.project, true);
    const member = id.parse(req.params.member);
    const body = z
      .object({ role: z.enum(["developer", "viewer"]) })
      .parse(req.body);
    await db.transaction(async (tx) => {
      const [target] = await rows<{ role: string }>(
        db,
        "SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2 FOR UPDATE",
        [p.organization_id, member],
        tx,
      );
      if (
        !target ||
        !["developer", "viewer"].includes(target.role) ||
        (target.role === "viewer" && body.role === "developer")
      )
        throw new ApiError(403, "Invalid project permission");
      await rows(
        db,
        "INSERT INTO project_members(organization_id,project_id,user_id,role) VALUES($1,$2,$3,$4) ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role",
        [p.organization_id, p.id, member, body.role],
        tx,
      );
      await audit(p.organization_id, user.id, "project.member", member, tx);
    });
    res.json({ updated: true });
  });
  router.delete("/projects/:project/members/:member", async (req, res) => {
    const { user } = await authenticate(req);
    const p = await projectAccess(user.id, req.params.project, true);
    const member = id.parse(req.params.member);
    await db.transaction(async (tx) => {
      await rows(
        db,
        "DELETE FROM project_members WHERE project_id=$1 AND user_id=$2",
        [p.id, member],
        tx,
      );
      await audit(
        p.organization_id,
        user.id,
        "project.member.remove",
        member,
        tx,
      );
    });
    res.status(204).end();
  });
  router.get("/organizations/:org/audit", async (req, res) => {
    const { user } = await authenticate(req);
    const org = await orgAccess(user.id, req.params.org, true);
    res.json(
      await rows(
        db,
        "SELECT id,actor_id,action,target_id,created_at FROM audit_events WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 200",
        [org.id],
      ),
    );
  });
  router.post("/projects/:project/keys/:key/rotate", async (req, res) => {
    const { user } = await authenticate(req);
    const p = await projectAccess(user.id, req.params.project, true);
    const key = "ld_" + token(),
      keyId = uuid();
    await db.transaction(async (tx) => {
      const [old] = await rows<{
        name: string;
        environment: string;
        service: string;
      }>(
        db,
        "UPDATE api_keys SET revoked_at=now() WHERE project_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING name,environment,service",
        [p.id, id.parse(req.params.key)],
        tx,
      );
      if (!old) throw new ApiError(404, "Key not found");
      await rows(
        db,
        "INSERT INTO api_keys(id,project_id,name,hash,prefix,environment,service) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [
          keyId,
          p.id,
          old.name,
          hash(key),
          key.slice(0, 12),
          old.environment,
          old.service,
        ],
        tx,
      );
      await audit(p.organization_id, user.id, "key.rotate", keyId, tx);
    });
    res.status(201).json({ id: keyId, key, prefix: key.slice(0, 12) });
  });
  router.post("/auth/github/start", async (req, res) => {
    if (!options.github)
      throw new ApiError(503, "GitHub sign-in not configured");
    await limit("oauth:" + req.ip, 30, 300);
    const body = z
      .object({
        mode: z.enum(["login", "link"]).default("login"),
        invitation: z.string().max(128).optional(),
      })
      .parse(req.body);
    const user =
      body.mode === "link" ? (await authenticate(req)).user.id : null;
    const state = token(),
      verifier = token(),
      binding = token();
    await redis.set(
      "logdrishti:oauth:" + state,
      JSON.stringify({
        verifier,
        binding: hash(binding),
        user,
        invitation: body.invitation,
      }),
      { EX: 600 },
    );
    res.cookie("ld_oauth", binding, { ...cookie, maxAge: 600000 });
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({
      client_id: options.github.clientId,
      redirect_uri: origin + "/api/v1/auth/github/callback",
      scope: "read:user user:email",
      state,
      code_challenge: crypto
        .createHash("sha256")
        .update(verifier)
        .digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    res.json({ url: url.toString() });
  });
  router.get("/auth/github/callback", async (req, res) => {
    if (!options.github)
      throw new ApiError(503, "GitHub sign-in not configured");
    const query = z
      .object({
        state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
        code: z.string().min(1).max(512),
      })
      .parse(req.query);
    const raw = await redis.getDel("logdrishti:oauth:" + query.state);
    res.clearCookie("ld_oauth", cookie);
    if (!raw) throw new ApiError(400, "Invalid OAuth state");
    const state = JSON.parse(raw) as {
      verifier: string;
      binding: string;
      user: string | null;
      invitation?: string;
    };
    if (state.binding !== hash(parseCookies(req).ld_oauth ?? ""))
      throw new ApiError(400, "Invalid OAuth state");
    if (state.user && (await authenticate(req)).user.id !== state.user)
      throw new ApiError(403, "Account link session changed");
    const f = options.fetcher ?? fetch;
    const exchange = await f("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: options.github.clientId,
        client_secret: options.github.clientSecret,
        code: query.code,
        redirect_uri: origin + "/api/v1/auth/github/callback",
        code_verifier: state.verifier,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!exchange.ok) throw new ApiError(502, "GitHub token exchange failed");
    const { access_token: access } = z
      .object({ access_token: z.string().min(1) })
      .parse(await exchange.json());
    const headers = {
      Authorization: "Bearer " + access,
      Accept: "application/vnd.github+json",
      "User-Agent": "LogDrishti",
    };
    const profileResponse = await f("https://api.github.com/user", {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    const emailsResponse = await f("https://api.github.com/user/emails", {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!profileResponse.ok || !emailsResponse.ok)
      throw new ApiError(502, "GitHub identity lookup failed");
    const profile = z
      .object({
        id: z.number().int().positive(),
        login: z.string().min(1).max(100),
      })
      .parse(await profileResponse.json());
    const addresses = z
      .array(z.object({ email, verified: z.boolean(), primary: z.boolean() }))
      .parse(await emailsResponse.json());
    const address = addresses.find((v) => v.primary && v.verified)?.email;
    if (!address) throw new ApiError(403, "Verified GitHub email required");
    const userId = await db.transaction(async (tx) => {
      const [linked] = await rows<{ user_id: string }>(
        db,
        "SELECT user_id FROM oauth_identities WHERE provider='github' AND subject=$1",
        [String(profile.id)],
        tx,
      );
      if (linked) {
        if (state.user && state.user !== linked.user_id)
          throw new ApiError(409, "GitHub account already linked");
        return linked.user_id;
      }
      if (state.user) {
        await rows(
          db,
          "INSERT INTO oauth_identities VALUES('github',$1,$2)",
          [String(profile.id), state.user],
          tx,
        );
        return state.user;
      }
      const [existing] = await rows(
        db,
        "SELECT id FROM users WHERE email=$1",
        [address],
        tx,
      );
      if (existing)
        throw new ApiError(
          409,
          "Sign in with your existing account, then link GitHub",
        );
      if (env.REGISTRATION_MODE === "disabled")
        throw new ApiError(403, "Registration disabled");
      if (env.REGISTRATION_MODE === "invitation-only") {
        const [invitation] = await rows(
          db,
          "SELECT id FROM invitations WHERE hash=$1 AND email=$2 AND expires_at>now() AND accepted_at IS NULL",
          [hash(state.invitation ?? ""), address],
          tx,
        );
        if (!invitation) throw new ApiError(403, "Valid invitation required");
      }
      const user = uuid();
      await rows(
        db,
        "INSERT INTO users(id,email,name,verified_at) VALUES($1,$2,$3,now())",
        [user, address, profile.login],
        tx,
      );
      await personal(user, profile.login, tx);
      await rows(
        db,
        "INSERT INTO oauth_identities VALUES('github',$1,$2)",
        [String(profile.id), user],
        tx,
      );
      return user;
    });
    if (!state.user) await newSession(res, userId);
    res.redirect(303, origin + "/");
  });
  return {
    router,
    authenticate,
    orgAccess,
    projectAccess,
    audit,
    limit,
    guardOrigin,
    models,
    options,
  };
}
