# @logdrishti/socket.io

Published early-access version: 0.1.1. See the [documentation](https://mohit31kumar.github.io/logdrishti/).

```bash
npm install @logdrishti/node @logdrishti/socket.io
```

Optional Socket.IO lifecycle logging. Initialize Node SDK first:

```ts
import { attachSocketLogging } from "@logdrishti/socket.io";
const detach = attachSocketLogging(io, monitoring);
// During application shutdown:
detach();
```

Observes connection and disconnect only; no socket IDs, room memberships, handshake details, event payloads, or authentication values. Detached listeners are removed. Compatible with the existing application Socket.IO server. Use only with an authorized LogDrishti project. The free hosted pilot is for personal synthetic testing, not customer workloads.
