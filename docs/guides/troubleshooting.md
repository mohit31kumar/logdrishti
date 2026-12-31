# Troubleshooting

Work with synthetic test messages and sanitized diagnostics. Never post ingestion keys, session cookies, connection URLs containing credentials, or proprietary logs in GitHub issues.

## Nothing appears in the dashboard

Check that the actual Node runtime is 22 or newer, the SDK is initialized before the message is logged, and the app's opt-in switch is enabled. Check `monitoring.getStats()` for sanitized queue, status and delivery counters. `SDK_READY` only indicates that the implementation exists, not successful connectivity.

Confirm the API base origin (not its dashboard or ingestion path), the exact project/service/environment key scope, project membership, time and level filters. For local development test the API [readiness route](http://127.0.0.1:4000/api/v1/health/ready).

## Delivery is suspended or retrying

Network errors and temporary responses such as 429 or 5xx are retried with bounded exponential backoff. Invalid authentication, wrong paths, rejected scope or request size can suspend delivery. See the [wire contract](../sdk/phase-02.md). Fix the cause first; use the SDK's documented `resume()` or reinitialize after an authorized retry. Do not bypass TLS, quotas or access control.

A bounded buffer may drop events during outages. Acknowledged events are committed to the database, but immediate process termination can lose undelivered events. The original terminal remains available.

## No verification email

Check the selected provider (`MAIL_PROVIDER`), sender configuration and authorized SMTP/Gmail API settings. Verify credentials in the environment or secret store, not in issue comments. Native SMTP expects valid TLS; the free Render demo uses the Gmail API over HTTPS. Refer to the [cloud pilot runbook](../deployment/cloud-pilot.md) for its distinct setup.

## Socket.IO or HTTP lifecycle logs are missing

Initialize the Node SDK first. Add [Express middleware](../../packages/sdk-express/README.md) before routes and attach the [Socket.IO adapter](../../packages/sdk-socketio/README.md) to the existing server. Ensure the minimum log level permits info-level lifecycle records. These adapters log metadata only, not payloads. Socket.IO connection monitoring cannot diagnose the underlying proxy transport by itself.

## Live stream reconnects or appears stale

Check the API readiness, session validity, project authorization and log filters. Proxy deployments must allow SSE and disable inappropriate buffering. The free synthetic API may sleep or restart; it is not an always-on monitoring service. Review the [native VPS guide](../deployment/native-vps.md).

## Disable monitoring safely

Disable the application's explicit opt-in flag (or set `LOGDRISHTI_ENABLED=false` when using the SDK preload). Restart only the authorized test service if necessary. Within an existing application shutdown workflow, detach optional Socket.IO listeners and await SDK shutdown with a bounded timeout after stopping new work. Revoke the scoped key when ending the pilot and remove test records according to the approved policy.

## Report a reproducible issue

Use [GitHub Issues](https://github.com/mohit31kumar/logdrishti/issues). Include your SDK version, Node version, operating system, sanitized synthetic reproduction, expected behavior and actual behavior. Do not include private logs, real key values or workplace identifiers.
