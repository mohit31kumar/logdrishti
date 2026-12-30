import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Activity,
  Eye,
  Terminal,
  KeyRound,
  Users,
  Settings,
  LogOut,
  Moon,
  Sun,
  Plus,
  Pause,
  Play,
  Download,
  RefreshCw,
  Search,
  Copy,
  CircleAlert,
} from "lucide-react";
type User = { id: string; email: string; name: string };
type Org = { id: string; name: string; role: string };
type Project = {
  id: string;
  name: string;
  role: string;
  retention_days: number;
};
type Log = {
  cursor: string;
  received_at: string;
  payload: {
    timestamp: string;
    level: string;
    message: string;
    service: string;
    environment: string;
    source: string;
    context?: unknown;
    error?: unknown;
    eventId: string;
    sessionId: string;
  };
};
type Key = {
  id: string;
  name: string;
  prefix: string;
  environment: string;
  service: string;
  revoked_at: string | null;
};
type Session = {
  session_id: string;
  service: string;
  environment: string;
  last_seen: string;
  status: string;
  payload: {
    metrics: { rssBytes: number; uptimeSeconds: number };
    queue: { dropped: number };
  };
};
type Member = { id: string; name: string; email: string; role: string };
let refreshing: Promise<boolean> | null = null;
function refreshSession() {
  refreshing ??= fetch("/api/v1/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}
function linkParameters() {
  return new URLSearchParams(location.hash.slice(1) || location.search);
}
class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  refresh = true,
): Promise<T> {
  const init = {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  };
  let response = await fetch("/api/v1" + path, init);
  if (response.status === 401 && refresh && !path.startsWith("/auth/")) {
    if (await refreshSession()) response = await fetch("/api/v1" + path, init);
  }
  if (!response.ok) {
    const info = await response.json().catch(() => ({}));
    throw new ApiRequestError(info.error ?? "Request failed", response.status);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
const formValues = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};
function Field({
  label,
  name,
  type = "text",
  required = true,
  defaultValue,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  defaultValue?: string | number;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
      />
    </label>
  );
}
function ErrorText({ error }: { error: unknown }) {
  return error ? (
    <p className="error">
      <CircleAlert size={15} />
      {error instanceof Error ? error.message : String(error)}
    </p>
  ) : null;
}
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="work-panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function Auth({ onLogin }: { onLogin: () => void }) {
  const parameters = linkParameters();
  const [mode, setMode] = useState(
    parameters.has("verify")
      ? "verify"
      : parameters.has("reset")
        ? "reset"
        : "login",
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const config = useQuery({
    queryKey: ["auth-config"],
    queryFn: () =>
      api<{ registrationMode: string; github: boolean }>("/auth/config"),
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    const data = formValues(event);
    setError(null);
    setMessage("");
    setBusy(true);
    try {
      if (mode === "login") {
        await api("/auth/login", "POST", data, false);
        onLogin();
      }
      if (mode === "register") {
        await api(
          "/auth/register",
          "POST",
          {
            ...data,
            ...(parameters.has("invite")
              ? { invitation: parameters.get("invite") }
              : {}),
          },
          false,
        );
        setMessage("Check your email for a verification link.");
        setMode("login");
      }
      if (mode === "verify") {
        await api(
          "/auth/verify",
          "POST",
          { token: parameters.get("verify") },
          false,
        );
        history.replaceState(null, "", location.pathname);
        setMessage("Email verified. Sign in to continue.");
        setMode("login");
      }
      if (mode === "resend") {
        await api("/auth/resend", "POST", data, false);
        setMessage("If eligible, check your inbox.");
      }
      if (mode === "forgot") {
        await api("/auth/password/forgot", "POST", data, false);
        setMessage("If eligible, check your inbox.");
      }
      if (mode === "reset") {
        await api(
          "/auth/password/reset",
          "POST",
          { ...data, token: parameters.get("reset") },
          false,
        );
        history.replaceState(null, "", location.pathname);
        setMessage("Password reset. Sign in again.");
        setMode("login");
      }
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-screen">
      <div className="auth-panel">
        <div className="brand">
          <Eye size={25} /> LogDrishti
        </div>
        <h1>
          {
            {
              login: "Sign in",
              register: "Create an account",
              verify: "Verify your email",
              forgot: "Recover password",
              resend: "Resend verification",
              reset: "Reset password",
            }[mode]
          }
        </h1>
        <p>Connect your applications and inspect server logs securely.</p>
        <form onSubmit={submit} className="form-grid">
          {mode === "register" && <Field name="name" label="Full name" />}
          {["login", "register", "forgot", "resend"].includes(mode) && (
            <Field name="email" label="Email" type="email" />
          )}
          {["login", "register", "reset"].includes(mode) && (
            <Field name="password" label="Password" type="password" />
          )}
          {mode === "register" && (
            <p>Use a password of at least 12 characters.</p>
          )}
          <button className="primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : mode === "verify"
                ? "Verify email"
                : mode === "login"
                  ? "Sign in"
                  : "Continue"}
          </button>
        </form>
        <ErrorText error={error} />
        {message && <p className="success">{message}</p>}
        {mode === "login" && (
          <div className="auth-options">
            {config.data?.github && (
              <button
                onClick={() =>
                  void api<{ url: string }>("/auth/github/start", "POST", {
                    mode: "login",
                    ...(parameters.has("invite")
                      ? { invitation: parameters.get("invite") }
                      : {}),
                  })
                    .then((r) => location.assign(r.url))
                    .catch(setError)
                }
              >
                Continue with GitHub
              </button>
            )}
            <button onClick={() => setMode("forgot")}>Forgot password?</button>
            <button onClick={() => setMode("resend")}>
              Resend verification email
            </button>
            {config.data?.registrationMode !== "disabled" &&
              (config.data?.registrationMode === "public" ||
                parameters.has("invite")) && (
                <button onClick={() => setMode("register")}>
                  Create account
                </button>
              )}
          </div>
        )}
        {mode !== "login" && (
          <button onClick={() => setMode("login")}>Back to sign in</button>
        )}
      </div>
    </div>
  );
}
function Logs({ project }: { project: Project }) {
  const [live, setLive] = useState(true);
  const [level, setLevel] = useState("");
  const [service, setService] = useState("");
  const [environment, setEnvironment] = useState("");
  const [search, setSearch] = useState("");
  const [logs, setLogs] = useState<Log[]>([]);
  const [stream, setStream] = useState("Connecting");
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<Log | null>(null);
  const [older, setOlder] = useState(true);
  const cursor = useRef("0");
  const initialized = useRef(false);
  const parent = useRef<HTMLDivElement>(null);
  const visible = logs.filter(
    (l) =>
      (!level || l.payload.level === level) &&
      (!service || l.payload.service === service) &&
      (!environment || l.payload.environment === environment) &&
      (!search ||
        l.payload.message.toLowerCase().includes(search.toLowerCase())),
  );
  const virtual = useVirtualizer({
    count: visible.length,
    getScrollElement: () => parent.current,
    estimateSize: () => 48,
    overscan: 8,
  });
  const merge = (current: Log[], incoming: Log[]) =>
    [...new Map([...current, ...incoming].map((l) => [l.cursor, l])).values()]
      .sort((a, b) =>
        BigInt(b.cursor) > BigInt(a.cursor)
          ? 1
          : BigInt(b.cursor) < BigInt(a.cursor)
            ? -1
            : 0,
      )
      .slice(0, 3000);
  useEffect(() => {
    let cancelled = false;
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setError(null);
    if (!live) {
      setStream("Paused");
      return;
    }
    async function connect() {
      try {
        if (!initialized.current) {
          const recent = await api<Log[]>("/projects/" + project.id + "/logs");
          if (cancelled) return;
          setLogs((current) => merge(current, recent));
          cursor.current = recent[0]?.cursor ?? "0";
          initialized.current = true;
        } else {
          await api<Log[]>("/projects/" + project.id + "/logs?limit=1");
          if (cancelled) return;
        }

        source = new EventSource(
          "/api/v1/projects/" + project.id + "/stream?after=" + cursor.current,
        );
        source.onopen = () => {
          setError(null);
          setStream("Live");
        };
        source.onmessage = (event) => {
          try {
            const log = JSON.parse(event.data) as Log;
            cursor.current = log.cursor;
            setLogs((current) => merge(current, [log]));
          } catch {
            setError("Invalid stream data");
          }
        };
        source.onerror = () => {
          source?.close();
          if (!cancelled) {
            setStream("Reconnecting");
            retry = setTimeout(() => void connect(), 2000);
          }
        };
      } catch (e) {
        if (!cancelled) {
          setError(e);
          setStream("Disconnected");
          // A failed history/auth preflight must not permanently stop live replay.
          // Do not hammer the API when the user is no longer authorized.
          if (
            !(e instanceof ApiRequestError) ||
            e.status >= 500 ||
            e.status === 429
          )
            retry = setTimeout(() => void connect(), 2000);
        }
      }
    }
    void connect();
    return () => {
      cancelled = true;
      source?.close();
      clearTimeout(retry);
    };
  }, [project.id, live]);
  async function loadOlder() {
    try {
      const before = logs.at(-1)?.cursor;
      const result = await api<Log[]>(
        "/projects/" +
          project.id +
          "/logs?" +
          new URLSearchParams({
            ...(before ? { before } : {}),
            ...(level ? { level } : {}),
            ...(service ? { service } : {}),
            ...(environment ? { environment } : {}),
            ...(search ? { q: search } : {}),
          }),
      );
      setLogs((current) => merge(current, result));
      setOlder(result.length === 100);
    } catch (e) {
      setError(e);
    }
  }
  async function exportLogs() {
    try {
      const data = await api<Log[]>(
        "/projects/" +
          project.id +
          "/logs/export?" +
          new URLSearchParams({
            ...(level ? { level } : {}),
            ...(service ? { service } : {}),
            ...(environment ? { environment } : {}),
            ...(search ? { q: search } : {}),
          }),
      );
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "logdrishti-logs.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e);
    }
  }
  return (
    <>
      <div className="page-title">
        <div>
          <h1>Live logs</h1>
          <p>Inspect application output in real time.</p>
        </div>
        <div className="actions">
          <span className={"status " + (stream === "Live" ? "online" : "")}>
            {stream}
          </span>
          <button onClick={() => setLive(!live)}>
            {live ? <Pause size={15} /> : <Play size={15} />}{" "}
            {live ? "Pause" : "Resume"}
          </button>
          {project.role !== "viewer" && (
            <button onClick={() => void exportLogs()}>
              <Download size={15} /> Export
            </button>
          )}
        </div>
      </div>
      <div className="toolbar">
        <div className="search">
          <Search size={16} />
          <input
            placeholder="Search messages"
            aria-label="Search messages"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Log level"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
        >
          <option value="">All levels</option>
          {["trace", "debug", "info", "warn", "error", "fatal"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <input
          placeholder="Service"
          value={service}
          onChange={(e) => setService(e.target.value)}
        />
        <input
          placeholder="Environment"
          value={environment}
          onChange={(e) => setEnvironment(e.target.value)}
        />
      </div>
      <ErrorText error={error} />
      <div className="log-console">
        <div className="log-head">
          <span>TIME</span>
          <span>LEVEL</span>
          <span>SERVICE</span>
          <span>MESSAGE</span>
        </div>
        <div ref={parent} className="log-scroll">
          {!visible.length ? (
            <div className="empty">
              <Terminal size={28} />
              <h2>No matching logs</h2>
              <p>
                Connect your SDK using a project API key or adjust your filters.
              </p>
            </div>
          ) : (
            <div
              style={{ height: virtual.getTotalSize(), position: "relative" }}
            >
              {virtual.getVirtualItems().map((item) => {
                const l = visible[item.index]!;
                return (
                  <button
                    key={l.cursor}
                    onClick={() => setSelected(l)}
                    className="log-row"
                    style={{
                      position: "absolute",
                      top: 0,
                      transform: "translateY(" + item.start + "px)",
                      height: item.size,
                    }}
                  >
                    <span>
                      {new Date(l.payload.timestamp).toLocaleTimeString()}
                    </span>
                    <span className={"level " + l.payload.level}>
                      {l.payload.level}
                    </span>
                    <span title={l.payload.environment}>
                      {l.payload.service}
                    </span>
                    <span className="message">{l.payload.message}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="log-footer">
          <span>{visible.length} records in view · newest first</span>
          <button disabled={!older} onClick={() => void loadOlder()}>
            Load older
          </button>
        </div>
      </div>
      {selected && (
        <Panel title="Log details">
          <button onClick={() => setSelected(null)}>Close</button>
          <pre>{JSON.stringify(selected.payload, null, 2)}</pre>
        </Panel>
      )}
    </>
  );
}
function Keys({ project }: { project: Project }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["keys", project.id],
    queryFn: () => api<Key[]>("/projects/" + project.id + "/keys"),
  });
  const [secret, setSecret] = useState<{
    key: string;
    service: string;
    environment: string;
  } | null>(null);
  const [error, setError] = useState<unknown>(null);
  async function create(event: FormEvent<HTMLFormElement>) {
    const data = formValues(event);
    try {
      const r = await api<{ key: string }>(
        "/projects/" + project.id + "/keys",
        "POST",
        data,
      );
      setSecret({
        key: r.key,
        service: String(data.service).trim(),
        environment: String(data.environment).trim(),
      });
      void client.invalidateQueries({ queryKey: ["keys", project.id] });
    } catch (e) {
      setError(e);
    }
  }
  async function action(k: Key, rotate: boolean) {
    try {
      if (rotate) {
        const r = await api<{ key: string }>(
          "/projects/" + project.id + "/keys/" + k.id + "/rotate",
          "POST",
          {},
        );
        setSecret({
          key: r.key,
          service: k.service,
          environment: k.environment,
        });
      } else {
        await api("/projects/" + project.id + "/keys/" + k.id, "DELETE");
      }
      void query.refetch();
    } catch (e) {
      setError(e);
    }
  }
  return (
    <>
      <h1>API keys</h1>
      <p>
        Each write-only key is restricted to a project, service and environment.
      </p>
      <Panel title="Create an ingestion key">
        <form className="form-grid" onSubmit={create}>
          <Field name="name" label="Key name" />
          <Field name="service" label="Service" defaultValue="api" />
          <Field
            name="environment"
            label="Environment"
            defaultValue="production"
          />
          <button className="primary">Create key</button>
        </form>
      </Panel>
      {secret && (
        <Panel title="Copy the key — shown only once">
          <div className="secret">
            <code>{secret.key}</code>
            <button
              onClick={() =>
                void navigator.clipboard.writeText(secret.key).catch(setError)
              }
            >
              <Copy size={15} /> Copy
            </button>
            <button onClick={() => setSecret(null)}>Dismiss</button>
          </div>
          <pre>
            {'import { initialize } from "@logdrishti/node";\ninitialize({ endpoint: "' +
              location.origin +
              '", apiKey: process.env.LOGDRISHTI_API_KEY, service: ' +
              JSON.stringify(secret.service) +
              ", environment: " +
              JSON.stringify(secret.environment) +
              " });"}
          </pre>
          <p>
            Use the exact service and environment selected above. SDK publishing
            is pending; install from the repository until release.
          </p>
        </Panel>
      )}
      <ErrorText error={error ?? query.error} />
      <Panel title="Existing keys">
        {query.data?.map((k) => (
          <div className="list-row" key={k.id}>
            <div>
              <strong>{k.name}</strong>
              <p>
                {k.prefix}… · {k.service} / {k.environment}
              </p>
            </div>
            <div className="actions">
              {k.revoked_at ? (
                <span>Revoked</span>
              ) : (
                <>
                  <button onClick={() => void action(k, true)}>Rotate</button>
                  <button onClick={() => void action(k, false)}>Revoke</button>
                </>
              )}
            </div>
          </div>
        ))}
        {query.data?.length === 0 && <p>No keys yet.</p>}
      </Panel>
    </>
  );
}
function Sessions({ project }: { project: Project }) {
  const query = useQuery({
    queryKey: ["sessions", project.id],
    queryFn: () => api<Session[]>("/projects/" + project.id + "/sessions"),
    refetchInterval: 10000,
  });
  return (
    <>
      <h1>Service health</h1>
      <p>
        Heartbeat status reflects connectivity; offline does not prove a crash.
      </p>
      <ErrorText error={query.error} />
      <Panel title="Process sessions">
        {query.data?.map((s) => (
          <div key={s.session_id} className="list-row">
            <div>
              <strong>{s.service}</strong>
              <p>
                {s.environment} · {s.session_id.slice(0, 8)} · Last seen{" "}
                {new Date(s.last_seen).toLocaleTimeString()}
              </p>
            </div>
            <div>
              <span className={"status " + s.status}>{s.status}</span>
              <p>
                {Math.round(s.payload.metrics.rssBytes / 1048576)} MB RSS ·{" "}
                {s.payload.queue.dropped} dropped
              </p>
            </div>
          </div>
        ))}
        {query.data?.length === 0 && <p>No service sessions yet.</p>}
      </Panel>
    </>
  );
}
type Policy = {
  enabled?: boolean;
  useDefaults?: boolean;
  keys?: string[];
  literals?: string[];
};
type ProjectSettings = Project & { daily_limit: number; redaction: Policy };
function PolicyFields({
  policy,
  organization = false,
}: {
  policy: Policy;
  organization?: boolean;
}) {
  return (
    <>
      <label>
        {organization ? "Enforce organization redaction" : "Redaction"}
        <select
          name="redaction"
          defaultValue={String(
            organization ? policy.enabled === true : policy.enabled !== false,
          )}
        >
          <option value="true">Enabled</option>
          <option value="false">
            {organization
              ? "Do not enforce"
              : "Disabled (organization rules may still apply)"}
          </option>
        </select>
      </label>
      <label>
        Default sensitive fields
        <select
          name="defaults"
          defaultValue={String(policy.useDefaults !== false)}
        >
          <option value="true">Include defaults</option>
          <option value="false">Custom fields only</option>
        </select>
      </label>
      <Field
        label="Additional sensitive fields (comma separated)"
        name="keys"
        required={false}
        defaultValue={policy.keys?.join(", ")}
      />
      <label>
        Exact literal replacements (one per line)
        <textarea
          name="literals"
          rows={3}
          defaultValue={policy.literals?.join("\n")}
        />
      </label>
    </>
  );
}
function SettingsView({ org, project }: { org: Org; project: Project }) {
  const query = useQuery({
    queryKey: ["members", org.id],
    queryFn: () => api<Member[]>("/organizations/" + org.id + "/members"),
  });
  const settings = useQuery({
    queryKey: ["project-settings", project.id],
    queryFn: () => api<ProjectSettings>("/projects/" + project.id),
  });
  const organization = useQuery({
    queryKey: ["org-policy", org.id],
    queryFn: () =>
      api<{ redaction: Policy }>("/organizations/" + org.id + "/redaction"),
  });
  const audit = useQuery({
    queryKey: ["audit", org.id],
    queryFn: () =>
      api<
        {
          id: string;
          action: string;
          target_id: string | null;
          created_at: string;
        }[]
      >("/organizations/" + org.id + "/audit"),
  });
  const [error, setError] = useState<unknown>(null),
    [message, setMessage] = useState("");
  const update = async (
    path: string,
    method: string,
    data: unknown,
    text: string,
  ) => {
    setError(null);
    try {
      await api(path, method, data);
      setMessage(text);
      void query.refetch();
      void audit.refetch();
    } catch (e) {
      setError(e);
    }
  };
  async function run(event: FormEvent<HTMLFormElement>, action: string) {
    const data = formValues(event);
    setError(null);
    const redaction = {
      enabled: data.redaction === "true",
      useDefaults: data.defaults === "true",
      keys: String(data.keys ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
      literals: String(data.literals ?? "")
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
    };
    try {
      if (action === "invite") {
        await api("/organizations/" + org.id + "/invitations", "POST", data);
        setMessage("Invitation sent.");
      } else if (action === "org-policy") {
        await api(
          "/organizations/" + org.id + "/redaction",
          "PATCH",
          redaction,
        );
        setMessage("Organization policy saved.");
        void organization.refetch();
      } else {
        await api("/projects/" + project.id, "PATCH", {
          retentionDays: Number(data.retention),
          dailyLimit: Number(data.limit),
          redaction,
        });
        setMessage("Project policy saved.");
        void settings.refetch();
      }
      void audit.refetch();
    } catch (e) {
      setError(e);
    }
  }
  return (
    <>
      <h1>Project settings</h1>
      <ErrorText
        error={
          error ??
          query.error ??
          settings.error ??
          organization.error ??
          audit.error
        }
      />
      {message && <p className="success">{message}</p>}
      <Panel title="Retention and redaction">
        {settings.data && (
          <form className="form-grid" onSubmit={(e) => void run(e, "policy")}>
            <Field
              label="Retention days (1–90)"
              name="retention"
              type="number"
              defaultValue={settings.data.retention_days}
            />
            <Field
              label="Daily event quota"
              name="limit"
              type="number"
              defaultValue={settings.data.daily_limit}
            />
            <PolicyFields policy={settings.data.redaction} />
            <button className="primary">Save project settings</button>
          </form>
        )}
      </Panel>
      <Panel title="Organization-wide redaction">
        {organization.data && (
          <form
            className="form-grid"
            onSubmit={(e) => void run(e, "org-policy")}
          >
            <PolicyFields policy={organization.data.redaction} organization />
            <button className="primary">Save organization policy</button>
          </form>
        )}
        <p>
          Enforced rules apply before server storage. Configure SDK redaction
          independently to protect logs before upload.
        </p>
      </Panel>
      <Panel title="Organization members">
        <form onSubmit={(e) => void run(e, "invite")} className="form-grid">
          <Field label="Invite email" type="email" name="email" />
          <label>
            Role
            <select name="role">
              <option>developer</option>
              <option>viewer</option>
              {org.role === "owner" && <option>admin</option>}
            </select>
          </label>
          <button className="primary">Invite member</button>
        </form>
        {query.data?.map((m) => (
          <div className="list-row" key={m.id}>
            <div>
              <strong>{m.name}</strong>
              <p>{m.email}</p>
            </div>
            <span>{m.role}</span>
            <div className="actions">
              {["developer", "viewer"].includes(m.role) && (
                <>
                  <button
                    onClick={() =>
                      void update(
                        "/projects/" + project.id + "/members/" + m.id,
                        "PUT",
                        { role: m.role },
                        "Project permission granted.",
                      )
                    }
                  >
                    Grant project access
                  </button>
                  <button
                    onClick={() =>
                      void update(
                        "/projects/" + project.id + "/members/" + m.id,
                        "DELETE",
                        undefined,
                        "Project permission removed.",
                      )
                    }
                  >
                    Remove access
                  </button>
                </>
              )}
              {m.role !== "owner" &&
                (org.role === "owner" || m.role !== "admin") && (
                  <>
                    <select
                      aria-label={"Change role for " + m.name}
                      value={m.role}
                      onChange={(e) =>
                        void update(
                          "/organizations/" + org.id + "/members/" + m.id,
                          "PATCH",
                          { role: e.target.value },
                          "Role updated.",
                        )
                      }
                    >
                      <option>developer</option>
                      <option>viewer</option>
                      {org.role === "owner" && <option>admin</option>}
                    </select>
                    <button
                      onClick={() => {
                        if (
                          confirm("Remove this member from the organization?")
                        )
                          void update(
                            "/organizations/" + org.id + "/members/" + m.id,
                            "DELETE",
                            undefined,
                            "Member removed.",
                          );
                      }}
                    >
                      Remove member
                    </button>
                  </>
                )}
              {org.role === "owner" && m.role !== "owner" && (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        "Transfer organization ownership to " + m.name + "?",
                      )
                    )
                      void api(
                        "/organizations/" + org.id + "/transfer",
                        "POST",
                        { userId: m.id },
                      )
                        .then(() => location.reload())
                        .catch(setError);
                  }}
                >
                  Transfer ownership
                </button>
              )}
            </div>
          </div>
        ))}
      </Panel>
      <Panel title="Audit activity">
        {audit.data?.map((record) => (
          <div className="list-row" key={record.id}>
            <strong>{record.action}</strong>
            <span>{new Date(record.created_at).toLocaleString()}</span>
          </div>
        ))}
        {audit.data?.length === 0 && <p>No activity yet.</p>}
      </Panel>
      {org.role === "owner" && (
        <Panel title="Organization removal">
          <p>
            Deleting an additional organization permanently removes its projects
            and logs. Personal workspaces cannot be deleted.
          </p>
          <button
            onClick={() => {
              if (
                confirm("Permanently delete " + org.name + " and its projects?")
              )
                void api("/organizations/" + org.id, "DELETE")
                  .then(() => location.reload())
                  .catch(setError);
            }}
          >
            Delete organization
          </button>
        </Panel>
      )}
    </>
  );
}
export function Workspace({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => void;
}) {
  const client = useQueryClient();
  const [dark, setDark] = useState(
    () => localStorage.getItem("logdrishti.theme") !== "light",
  );
  const [organization, setOrganization] = useState("");
  const [projectId, setProjectId] = useState("");
  const [page, setPage] = useState("logs");
  const [error, setError] = useState<unknown>(null);
  const [creation, setCreation] = useState<"org" | "project" | null>(null);
  const orgs = useQuery({
    queryKey: ["organizations"],
    queryFn: () => api<Org[]>("/organizations"),
  });
  const org = orgs.data?.find((o) => o.id === organization) ?? orgs.data?.[0];
  const projects = useQuery({
    queryKey: ["projects", org?.id],
    enabled: !!org,
    queryFn: () => api<Project[]>("/organizations/" + org!.id + "/projects"),
  });
  const project =
    projects.data?.find((p) => p.id === projectId) ?? projects.data?.[0];
  const admin = project && ["owner", "admin"].includes(project.role);
  const [invite] = useState(() => linkParameters().get("invite"));
  async function create(event: FormEvent<HTMLFormElement>) {
    const data = formValues(event);
    try {
      if (creation === "org") {
        const r = await api<Org>("/organizations", "POST", data);
        setOrganization(r.id);
        void orgs.refetch();
      } else if (org) {
        const r = await api<Project>(
          "/organizations/" + org.id + "/projects",
          "POST",
          data,
        );
        setProjectId(r.id);
        void projects.refetch();
      }
      setCreation(null);
    } catch (e) {
      setError(e);
    }
  }
  return (
    <div className={dark ? "shell dark-theme" : "shell"}>
      <aside className="workspace-aside">
        <div className="brand">
          <Eye size={25} />
          <span>LogDrishti</span>
        </div>
        <div className="workspace-select">
          <label>
            Organization
            <select
              aria-label="Organization"
              value={org?.id ?? ""}
              onChange={(e) => {
                setOrganization(e.target.value);
                setProjectId("");
                setPage("logs");
              }}
            >
              {orgs.data?.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => setCreation("org")}>
            <Plus size={15} /> Organization
          </button>
          <label>
            Project
            <select
              aria-label="Project"
              value={project?.id ?? ""}
              onChange={(e) => {
                setProjectId(e.target.value);
                setPage("logs");
              }}
            >
              {projects.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {org && ["owner", "admin"].includes(org.role) && (
            <button onClick={() => setCreation("project")}>
              <Plus size={15} /> Project
            </button>
          )}
        </div>
        <nav>
          {[
            ["logs", Terminal, "Live logs"],
            ["sessions", Activity, "Service health"],
            ...(admin
              ? [
                  ["keys", KeyRound, "API keys"],
                  ["settings", Settings, "Settings"],
                ]
              : []),
          ].map(([view, Icon, label]) => {
            const Glyph = Icon as typeof Terminal;
            return (
              <button
                key={String(view)}
                className={page === view ? "active" : ""}
                onClick={() => setPage(String(view))}
              >
                <Glyph size={18} />
                <span>{String(label)}</span>
              </button>
            );
          })}
        </nav>
        <div className="aside-footer">
          <Users size={16} /> {user.name}
          <p>{user.email}</p>
          <button
            onClick={() =>
              void api<{ url: string }>("/auth/github/start", "POST", {
                mode: "link",
              })
                .then((r) => location.assign(r.url))
                .catch(setError)
            }
          >
            Link GitHub account
          </button>
          <button
            onClick={() =>
              void api("/auth/logout", "POST", {})
                .then(() => {
                  client.clear();
                  onLogout();
                })
                .catch(setError)
            }
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </aside>
      <main>
        <header>
          <span>
            {org?.name ?? "Workspace"} / {project?.name ?? "Projects"}
          </span>
          <div className="actions">
            <button
              aria-label="Refresh workspace"
              onClick={() => {
                void orgs.refetch();
                void projects.refetch();
              }}
            >
              <RefreshCw size={15} />
            </button>
            <button
              aria-label={
                dark ? "Switch to light theme" : "Switch to dark theme"
              }
              onClick={() => {
                localStorage.setItem(
                  "logdrishti.theme",
                  dark ? "light" : "dark",
                );
                setDark(!dark);
              }}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>
        <section className="workspace-content">
          <ErrorText error={error ?? orgs.error ?? projects.error} />
          {invite && (
            <Panel title="Organization invitation">
              <button
                onClick={() =>
                  void api("/invitations/accept", "POST", { token: invite })
                    .then(() => {
                      history.replaceState(null, "", location.pathname);
                      location.reload();
                    })
                    .catch(setError)
                }
              >
                Accept invitation
              </button>
            </Panel>
          )}
          {creation && (
            <Panel
              title={
                creation === "org" ? "Create organization" : "Create project"
              }
            >
              <form className="form-grid" onSubmit={create}>
                <Field name="name" label="Name" />
                <div className="actions">
                  <button className="primary">Create</button>
                  <button type="button" onClick={() => setCreation(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            </Panel>
          )}
          {!project ? (
            <div className="empty work-panel">
              <Terminal size={30} />
              <h1>No projects yet</h1>
              <p>
                Create a project or ask your organization administrator for
                access.
              </p>
              {org && ["owner", "admin"].includes(org.role) && (
                <button
                  className="primary"
                  onClick={() => setCreation("project")}
                >
                  Create project
                </button>
              )}
            </div>
          ) : page === "sessions" ? (
            <Sessions key={project.id} project={project} />
          ) : page === "keys" && admin ? (
            <Keys key={project.id} project={project} />
          ) : page === "settings" && admin && org ? (
            <SettingsView key={project.id} org={org} project={project} />
          ) : (
            <Logs key={project.id} project={project} />
          )}
        </section>
      </main>
    </div>
  );
}
export function AuthenticatedApp({ fallback }: { fallback: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [foundation, setFoundation] = useState(false);
  function load() {
    void api<User>("/auth/me", "GET", undefined, false)
      .then(setUser)
      .catch(async () => {
        try {
          if (!(await refreshSession())) throw new Error("Sign in required");
          setUser(await api<User>("/auth/me", "GET", undefined, false));
        } catch {
          setUser(null);
        }
      });
  }
  useEffect(() => {
    void fetch("/api/v1/auth/config")
      .then((r) => {
        if (!r.ok) {
          setFoundation(true);
          return;
        }
        return r.json().then(() => load());
      })
      .catch(() => setFoundation(true));
  }, []);
  if (foundation) return fallback;
  if (user === undefined)
    return <div className="loading">Loading LogDrishti…</div>;
  return user ? (
    <Workspace user={user} onLogout={() => setUser(null)} />
  ) : (
    <Auth onLogin={load} />
  );
}
