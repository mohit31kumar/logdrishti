# @logdrishti/socket.io (release candidate)

Optional Socket.IO lifecycle logging. Initialize Node SDK first:

```ts
import { attachSocketLogging } from "@logdrishti/socket.io";
const detach = attachSocketLogging(io, monitoring);
// During application shutdown:
detach();
```

Observes connection and disconnect only; no socket IDs, room memberships, handshake details, event payloads, or authentication values. Detached listeners are removed. Compatible with the existing application Socket.IO server. Private until separate publication approval.
