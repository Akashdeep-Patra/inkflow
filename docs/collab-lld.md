# Live collaboration

Live sessions use a WebRTC star until 8 peers, then two sub-hubs. Drawing data travels between browsers. The local server does control only: signalling, the peer tree, the session clock, keys and one snapshot.

## Roles

| Role | Job |
| --- | --- |
| Host | Starts the session. The only writer. Assigns `seq`. Saves the scene. |
| Hub | A promoted guest. Forwards ops to its leaves, cursors up to the host. |
| Leaf | A normal guest. Sends intents to its parent, draws what it receives. |
| Viewer | A guest on a view-only link. Receives only. |

Key files: `src/server/collab/sessionObject.ts` (session object), `src/server/collab/routes.ts` (routes), `src/client/collab/` (client state machine, keys, peer links, ops), `src/routes/l/$token.tsx` (guest link page).

## Session state

The session object keeps all state in memory:

| Key | Notes |
| --- | --- |
| `session` | ID, token hash, scene ID, permission, host public key, timestamps, epoch. The link token is never stored, only its SHA-256 hash. |
| `snapshot` | `{ elements, appState }`, at most 4 MB. Replaced by the host every 5 seconds. |
| `seq` | Highest op number the host sent. |
| `seats` | One row per named invite. Stores the hash of each seat token. |

`peers`, `tickets` and `rates` are also memory only. A ticket lives 2 minutes and is deleted when its socket opens.

The alarm runs every 60 seconds and at `expiresAt`. It drops a guest idle for 2 minutes and a host idle for 3 minutes, and ends the session at its time limit.

There is no database. The scene never reaches the server as saved data. The snapshot exists only so a late guest can see the drawing.

## Routes

| Route | Body | Reply |
| --- | --- | --- |
| `POST /api/sessions` | `{ sceneId, permission, hostPublicKey, content, ttlMinutes }` | 201 `{ token, session }`, 409 if a session is live |
| `GET /api/sessions/:token` | — | `{ live, permission, sceneId, expiresAt, peers }` |
| `POST /api/sessions/:token/join` | `{ pubkey, name, peerId?, seatToken?, claimId? }` | Ticket, peer ID, permission, epoch, seq and snapshot |
| `POST /api/sessions/:token/link-create` | `{ data, sig }` | 201 `{ seatToken, name }` |
| `POST /api/sessions/:token/link-revoke` | `{ data, sig }` | 200 |
| `GET /api/sessions/:token/socket` | query `ticket, peer, pubkey` | 101 upgrade |
| `POST /api/sessions/:token/snapshot` | `{ data, sig }` | 200 |
| `POST /api/sessions/:token/end` | `{ nonce, sig }` | 200 |
| `POST /api/sessions/:token/handover` | `{ peerId, pubkey, nonce, sig }` | 200 |

Signed routes check the host key. Every POST checks the origin. The socket checks `Upgrade: websocket`. Unknown tokens get 404.

## Signalling messages

Client to server: `heartbeat`, `rtt`, `signal`, `relay`, `intent` (guest ops), `op` (host only), `cur` (cursor and activity), `leave`.

Server to client: `welcome`, `tree`, `peer-join`, `peer-leave`, `signal`, `relay`, `op`, `intent`, `cur`, `session-end`, `host-changed`.

Limits: 32 KB per message, 30 messages a second per peer, 40 peers, 200 elements per op batch, 5000 elements per snapshot.

## Data plane

- One reliable, ordered `RTCDataChannel` per parent-child pair. Only the parent offers.
- Ops are `upsert`, `delete` or `replace` batches. The host assigns `seq`.
- A guest drops an op with an older epoch or a `seq` it already applied.
- A gap in `seq` makes the guest ask for a full state once.
- Every host batch has an `opId`. The client remembers the last 64 to drop duplicate relay copies.
- Cursors go 8 a second and are dropped after 4 seconds.
- When a channel is not open, the same message goes through `relay` and the server forwards it to one peer.
- The host signs snapshots, invites and the end request. Ops rely on the ticket-authenticated socket and are not signed one by one.

## Tree and invites

- At 9 or more peers the server picks 2 hubs: the two oldest peers with RTT below 200 ms. Viewers stay on the host.
- Each peer gets its own `tree` message with its parent and children. The epoch rises on every change.
- A hub that leaves sends its leaves back to the host. Re-treeing happens at most once every 30 seconds.
- The host adds each person by name. The link is `/l/<sessionToken>?k=<seatToken>`. The first browser to open it claims it with a `claimId` kept in `localStorage`. A second browser gets `409 link-claimed`.
- The host can revoke an invite. The link stops working.

## Host handover

After the host is away for 10 seconds, each editing guest can take over as host.

- The server accepts handover only when the session is live, permission is `edit`, the caller is a connected editor, no host peer is connected and the host has been away for at least 10 seconds.
- The server swaps `hostPublicKey` and `hostKeyHash` to the caller, raises `epoch` and broadcasts `host-changed`.
- The new host starts from the room's `seq`, sends a full state to every peer and signs later snapshots, invites and the end call with its own key.
- The guest key lives in `sessionStorage`, so a reload of that tab stays host.

## Presence

- `avatar.ts` gives each peer a stable mark from its `peerId`: two initials, a theme tone and a doodle. Both browsers compute the same mark.
- The presence bar shows the count, up to three marks and a "+N" mark. A click opens the full list.
- Activity comes from the `tool` field of cursor messages. A peer with no cursor for 4 seconds shows "Away".

## Access rule

The guest editor never writes IndexedDB. In link mode `persist()` returns early. A guest cannot export, copy or save library items: the UI hides those controls and `runAction` refuses them. A guest can still take a system screenshot.

## Failure cases

| Case | Behaviour |
| --- | --- |
| Host tab closes | Guests see "Host reconnecting…" and cannot edit. The room waits until the time limit. After 10 s an editing guest may take the seat. |
| Second host tab | Refused with `409 host-busy`. A host quiet for 90 s or with no socket does not block the seat. |
| Host reload | The tab resumes with its `sessionStorage` token and key. Peers stay connected. |
| Hidden or sleeping host tab | On `visibilitychange` the client rejoins with a fresh ticket if the socket has been silent for 45 s. |
| Second tab in the same browser | Joins as a normal guest. Only the host tab writes IndexedDB. |
| Guest socket drops | The client rejoins up to 10 times with backoff (at most 5 s), then shows a failure note. |
| Data channel fails | Ops go through `relay`. Cursors still use the socket. |
| Server restarts | Sessions live in memory, so they are lost. Guests must rejoin a new session. |
| Bad op | Dropped by `cleanOps`. A peer over 30 messages a second is closed. |
| Two guests edit one shape | The host applies ops in arrival order. Last write wins. |
| WebRTC blocked | The relay carries ops. The session still works, without the direct path. |

## Performance targets

| Measure | Target |
| --- | --- |
| Op size | under 1 KB |
| Cursor rate | 8 a second |
| Host uplink | under 60 KB/s at 10 people |
| Snapshot | every 5 s, only when changed |
| Signalling | a few KB per join |

## Limits

- No TURN server. A strict network falls back to the relay.
- The server hosts live sessions locally. Sharing across machines needs a reachable host.
