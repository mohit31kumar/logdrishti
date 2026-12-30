# @logdrishti/express (release candidate)

Optional request-lifecycle logging for Express 4/5. Initialize the Node SDK first. Register the middleware before application routes:

```ts
import { requestLogging } from "@logdrishti/express";
app.use(requestLogging(monitoring));
```

Captures method, matched route template, response status, elapsed time and completion; no raw URL, query string, request body, cookies, authorization headers or request parameters. A closed connection emits only one lifecycle record. Middleware does not alter request handling. Private until separate publication approval.
