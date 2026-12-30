import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { BrowserRouter } from "react-router";
import {
  Activity,
  Eye,
  Moon,
  Sun,
  Database,
  Server,
  Layers,
  RefreshCw,
} from "lucide-react";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
type Readiness = { status: string; database: boolean; redis: boolean };
async function getReadiness(): Promise<Readiness> {
  const response = await fetch("/api/v1/health/ready", { cache: "no-store" });
  if (!response.ok && response.status !== 503)
    throw new Error("API unavailable");
  const data: unknown = await response.json();
  if (
    typeof data !== "object" ||
    data === null ||
    !("database" in data) ||
    !("redis" in data) ||
    typeof data.database !== "boolean" ||
    typeof data.redis !== "boolean"
  )
    throw new Error("Invalid response");
  return {
    status: data.database && data.redis ? "ready" : "not-ready",
    database: data.database,
    redis: data.redis,
  };
}
function App() {
  const [dark, setDark] = useState(
    () => localStorage.getItem("logdrishti.theme") !== "light",
  );
  const health = useQuery({
    queryKey: ["readiness"],
    queryFn: getReadiness,
    refetchInterval: 10000,
  });
  const unavailable = health.isError || !health.data;
  const status = (value: boolean | undefined) =>
    unavailable ? "Unknown" : value ? "Connected" : "Unavailable";
  return (
    <div className={dark ? "shell dark-theme" : "shell"}>
      <aside>
        <div className="brand">
          <Eye size={25} />
          <span>LogDrishti</span>
        </div>
        <div className="nav">
          <Activity size={18} /> Overview
        </div>
        <div className="aside-footer">Development foundation</div>
      </aside>
      <main>
        <header>
          <span>Workspace / Overview</span>
          <button
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => {
              localStorage.setItem("logdrishti.theme", dark ? "light" : "dark");
              setDark(!dark);
            }}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>
        <section className="content">
          <div className="top">
            <div>
              <p className="eyebrow">SYSTEM STATUS</p>
              <h1>Platform overview</h1>
              <p>
                Check connectivity before integrating your first application.
              </p>
            </div>
            <button
              onClick={() => void health.refetch()}
              disabled={health.isFetching}
            >
              <RefreshCw size={16} /> Refresh
            </button>
          </div>
          <div className="cards">
            {[
              [
                Server,
                "API",
                health.isPending
                  ? "Checking"
                  : health.isError
                    ? "Unavailable"
                    : "Responding",
              ],
              [Database, "PostgreSQL", status(health.data?.database)],
              [Layers, "Redis", status(health.data?.redis)],
            ].map(([Icon, label, state]) => {
              const Glyph = Icon as typeof Server;
              return (
                <article key={String(label)}>
                  <Glyph size={20} />
                  <p>{String(label)}</p>
                  <h2>{String(state)}</h2>
                </article>
              );
            })}
          </div>
          <div className="notice">
            <Activity size={22} />
            <div>
              <h2>Phase 02 — Core SDK</h2>
              <p>
                The Node SDK is implemented. Server ingestion, sign-in, project
                management and live streaming are not available yet. This screen
                reports actual infrastructure connectivity.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
