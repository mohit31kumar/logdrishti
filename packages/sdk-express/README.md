# @logdrishti/express

Published early-access version: 0.1.1. See the [documentation](https://mohit31kumar.github.io/logdrishti/).

```bash
npm install @logdrishti/node @logdrishti/express
```

Optional request-lifecycle logging for Express 4/5. Initialize the Node SDK first. Register the middleware before application routes:

```ts
import { requestLogging } from "@logdrishti/express";
app.use(requestLogging(monitoring));
```

Captures method, matched route template, response status, elapsed time and completion; no raw URL, query string, request body, cookies, authorization headers or request parameters. A closed connection emits only one lifecycle record. Middleware does not alter request handling. Use only with an authorized LogDrishti project. The free hosted pilot is for personal synthetic testing, not customer workloads.
