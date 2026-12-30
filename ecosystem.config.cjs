module.exports = {
  apps: [
    {
      name: "logdrishti-api",
      cwd: __dirname,
      script: "apps/server/dist/index.js",
      node_args: "--env-file=.env",
      exec_mode: "cluster",
      instances: 2,
      kill_timeout: 16000,
      env: { NODE_ENV: "production" },
    },
    {
      name: "logdrishti-worker",
      cwd: __dirname,
      script: "apps/worker/dist/index.js",
      node_args: "--env-file=.env",
      exec_mode: "fork",
      instances: 1,
      kill_timeout: 16000,
      env: { NODE_ENV: "production" },
    },
  ],
};
