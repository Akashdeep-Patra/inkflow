# Live collaboration: low-level design

Design G from the plan: a WebRTC star until 8 peers, then two sub-hubs. Drawing data
travels between browsers. The server does control only: signalling, the peer tree, the
session clock, keys and one snapshot.

## 1. Objects and roles

| Object | Where | Job |
| --- | --- | --- |
| `CollabSession` | Durable Object, one per session | Signalling, tree shape, clock, keys, snapshot |
| Host | the browser that starts the session | The only writer. Assigns `seq`. Saves the scene. |
| Hub | a promoted guest | Forwards ops to its leaves, cursors up to the host |
| Leaf | a normal guest | Sends intents to its parent, draws what it receives |
| Viewer | a guest on a view-only link | Receives only. `intent` is dropped by the object. |

Files:

- `src/worker/collab/sessionObject.ts` — the Durable Object
- `src/worker/collab/sites.ts` — the hosted path: D1 rows plus a realtime room
- `src/worker/collab/routes.ts` — `/api/sessions` routes on the Hono app
- `src/client/collab/keys.ts` — ECDSA P-256 keys, sign, verify, hashes
- `src/client/collab/hostKeyStore.ts` — the host key, in IndexedDB store `collab`
- `src/client/collab/session.ts` — start, join, end, snapshot, socket URL
- `src/client/collab/peer.ts` — one WebRTC link
- `src/client/collab/collab.ts` — the state machine
- `src/client/collab/ops.ts` — diff and apply
- `src/client/collab/useCollab.ts` — the React hook the editor uses
- `src/client/collab/avatar.ts` — the generated name mark (initials, tone, doodle)
- `src/client/components/PresenceBar.tsx` — the floating people bar
- `src/routes/l/$token.tsx` — the named guest link page

## 2. Durable Object state

| Key | Shape | Notes |
| --- | --- | --- |
| `session` | `{ id, tokenHash, sceneId, permission, hostPublicKey, hostKeyHash, createdAt, expiresAt, endedAt, endReason, epoch }` | `tokenHash` is SHA-256 of the link token, so the token never rests. |
| `snapshot` | `{ elements, appState }` | At most 4 MB. Replaced by the host every 5 s. |
| `seq` | number | Highest op number the host sent. |
| `seats` | `Record<linkHash, { name, claimId, claimedAt, createdAt }>` | One row per named invite. `linkHash` is SHA-256 of the seat token. Cleared when the session ends. |

Memory only (lost on a restart, rebuilt by reconnects): `peers`, `tickets`, `rates`.
A ticket lives 2 minutes and is deleted when its socket opens.

The alarm runs every 60 s and at `expiresAt`. It drops a guest idle for 2 minutes and a
host idle for 3 minutes, and ends the session at its time limit. A host that goes away
leaves the room waiting until that limit, because the host browser holds the data and a
sleeping laptop must not end the session (section 8). A host that is quiet for 90 s or has
no open socket leaves its seat open, so a reload or a new connection can take it back.

## 2b. No database

There is no database. A session record is the object's own state: the hashed
token, the host public key, the invites, the peers and the last snapshot.
The object drops all of it when the session ends, and Cloudflare removes an
unused object after a short idle time.

The scene itself never reaches the server as saved data. The host browser keeps
it in IndexedDB. The object only holds one snapshot so a guest that joins late
can see the drawing.

## 3. Routes

| Route | Body | Reply |
| --- | --- | --- |
| `POST /api/sessions` | `{ sceneId, permission, hostPublicKey, content, ttlMinutes }` | 201 `{ token, session }`, 409 if a session is live |
| `GET /api/sessions/:token` | — | `{ live, permission, sceneId, expiresAt, peers }` |
| `POST /api/sessions/:token/join` | `{ pubkey, name, peerId?, seatToken?, claimId? }` | `{ ticket, peerId, permission, epoch, seq, snapshot }`, 410 when over, 409 `link-claimed` |
| `POST /api/sessions/:token/link-create` | `{ data, sig }`, `data = { name, nonce }` | 201 `{ seatToken, name }`, 403 if not the host |
| `POST /api/sessions/:token/link-revoke` | `{ data, sig }`, `data = { seatToken, nonce }` | 200, 403 if not the host |
| `GET /api/sessions/:token/socket` | query `ticket, peer, pubkey` | 101 upgrade, 401 expired ticket, 410 ended |
| `POST /api/sessions/:token/snapshot` | `{ data, sig }` | 200, 403 if the signature is not the host's |
| `POST /api/sessions/:token/end` | `{ nonce, sig }` | 200, 403 if the signature is not the host's |

`data` is the exact JSON text the host signed: `{"seq":n,"content":{...}}`.
Every POST checks the origin. The socket checks `Upgrade: websocket`.

## 4. Signalling messages

Client to object:

```ts
{ t: 'heartbeat' }
{ t: 'rtt', ms }
{ t: 'signal', to: peerId, data: { type: 'offer'|'answer', sdp } | { type: 'candidate', candidate } }
{ t: 'relay', to: peerId, data: unknown }      // a fallback when a channel is not open
{ t: 'intent', ops: CollabOp[] }                // guest change, goes to the host
{ t: 'op', seq, epoch, ops }                    // host only
{ t: 'cur', x, y, tool }                       // tool is what the peer is doing
{ t: 'leave' }
```

Object to client:

```ts
{ t: 'welcome', selfId, role, epoch, permission, sceneId, expiresAt, seq, snapshot, peers }
{ t: 'tree', epoch, role, selfId, parent, children, peers }
{ t: 'peer-join', peer: { peerId, name, role, pubkey } }
{ t: 'peer-leave', peer: peerId }
{ t: 'signal', from, data }
{ t: 'relay', from, data }
{ t: 'op', seq, epoch, from, ops }
{ t: 'intent', from, ops }
{ t: 'cur', from, name, x, y, tool }
{ t: 'session-end', reason }
```

Limits: 32 KB per message, 30 messages a second per peer, 40 peers, 200 elements per op
batch, 5000 elements per snapshot.

## 5. Data plane

- One `RTCDataChannel` per parent-child pair, ordered, reliable. Only the parent offers.
- Ops: `{ t:'op', seq, epoch, from, ops }` where an op is `{ kind:'upsert', elements }`,
  `{ kind:'delete', ids }` or `{ kind:'replace', elements }`. The host assigns `seq`.
  A guest drops an op whose `epoch` is older, or whose `seq` it already applied.
- Order and gaps (`incomingAction` in `ops.ts`): a `full` op always applies; an op with
  `seq` one more than the last applies; an op with a bigger jump means a lost message,
  so the guest sends `{ t:'resync' }` once and waits for the host's full state.
- Dedupe: every host batch gets an `opId`. `rememberOp` keeps the last 64 ids, so a
  relay copy of a message that already came over a channel is ignored.
- The host keeps its `seq` across a reload in `sessionStorage`
  (`inkflow.collab.seq.<token>`), so numbers never go backwards for a live guest.
- Cursors: 8 a second, not sequenced. A cursor older than 4 s is removed.
- Fallback: when a channel is not open, the same message goes through `relay` and the
  object forwards it to one peer. This is what makes the first seconds reliable and
  what keeps a strict network working.
- Signatures: the host signs snapshots and the end request. Ops are not signed one by
  one: the socket is authenticated by the ticket, and a guest can only send intents.
  This is a deliberate deviation from the plan. Signing 20 op batches a second would
  cost more CPU than the data it protects.

## 6. Tree

```text
host ── hub A ── leaves 1-6
     └─ hub B ── leaves 7-10
```

- At 9 or more peers the object picks 2 hubs: the two oldest peers with RTT below
  200 ms. Viewers always stay on the host.
- Each peer gets its own `tree` message with `parent` and `children`, so no peer learns
  the whole map. The epoch rises on every change.
- A hub that leaves sends its leaves back to the host. The object re-trees at most once
  every 30 s.
- The host keeps its hub links if the room shrinks.
- A newcomer gets the truth at once: the stored snapshot can be 5 s old, so the host
  sends a `full` op to each peer it sees for the first time (`peer-join` or `tree`).
  This also repairs a guest that joined while the host was away.

## 6b. Named invites

The host adds each person by name in the share dialog. For each one the object makes a
random seat token, keeps only its hash, and the browser shows the link
`/l/<sessionToken>?k=<seatToken>`.

- The first browser to open the invite claims it: it sends a random `claimId` kept in
  `localStorage`, and the object stores it. A different browser that opens the same link
  gets `409 link-claimed` and the page says "This invite link is already open in another
  browser." The link is the truth for one browser.
- The same browser may reload or open the link in another tab: it sends the same
  `claimId`.
- The name in the invite is the peer name. A guest cannot change it.
- The host can remove an invite. The object deletes the seat, drops that peer, and the
  link stops working.
- The invite hashes live in `seats` and go away when the session ends. The host's copy of
  the invite list is `localStorage['inkflow.collab.invites.<token>']`. It holds the seat
  tokens, so it never leaves that browser.

## 6c. Presence

- `avatar.ts` gives each peer a stable mark from its `peerId`: two initials, one of the
  five theme tones (`--accent`, `--info`, `--success`, `--warning`, `--danger`) and one
  of three doodles. Both browsers compute the same mark, so a cursor and its avatar
  always match.
- The presence bar sits below the header, on the right, and clears the properties panel.
  It shows the count, up to three marks, and a "+N" mark. A click opens the full list with
  each person's activity and role.
- Activity comes from the `tool` field of each cursor message: "Drawing a box",
  "Selecting", "Typing" and so on. A peer with no cursor for 4 s shows "Away".
- Cursors are drawn as a coloured arrow with a pill: the mark, the name and the activity.

## 6d. Host handover

A guest can take the host seat when the host is gone, so a session does not stall
until its time limit.

- After the host has been away for 10 s, the Share dialog of each editing guest shows
  **Take over as host** with a 10 s countdown.
- The guest sends `POST /api/sessions/:token/handover` with its `peerId`, public key,
  a nonce and a signature over the nonce.
- The object accepts the call only when the session is live, permission is `edit`, the
  caller is a connected editor, no host peer is connected, and the host has been away
  for at least 10 s (`handoverRefusal`). A view-only session has nothing to hand over.
- On success the object sets `hostPublicKey` and `hostKeyHash` to the caller's key,
  raises `epoch`, clears the away time and broadcasts `host-changed`.
- The new host starts from the room's `seq`, sends a full state (`replace`) to every
  peer, and from then on signs snapshots, invites and the end call with its own key.
- The guest's key is kept in `sessionStorage`, so a reload of that tab stays the host.
- The old host browser returns as a normal guest: its old key no longer matches
  `hostKeyHash`, so it cannot invite, set the snapshot or end the session.
- `hostAwayAt` is stored in the object, so the wait survives a restart or hibernation.
  A guest that joins or reloads while the host is away learns it from `welcome`.

## 7. Access rule

1. `POST /api/sessions` takes the host public key and the first snapshot. The host key
   lives in IndexedDB (`collab` store) under the workspace, so only that browser can be
   the host of its own session.
2. The guest opens `/l/<token>?k=<seatToken>`. `POST join` checks the seat first, then
   gives a ticket, a `peerId` in `sessionStorage` and a throwaway key. `/s/<token>` still
   opens a session without a seat, but the app never shows that link.
3. `welcome` carries the snapshot. The guest editor never writes IndexedDB: the editor's
   `persist()` returns early in link mode, and there is no other write path.
4. End: the host button, or the session time limit. The object sends
   `session-end`, closes every socket and clears the snapshot. A later join gets 410.
5. The guest client clears the elements, clears the cursors and shows "This session has
   ended". A reload asks again and gets 410.
6. A guest has no copy path in the app. The share button, the Export card, the export
   dialog, the menu, the command palette entries and the right-click text copy are off,
   and `runAction` refuses `export`, `exportJson`, `copyImage`, `copyJson`, `share` and
   `saveLibrary` with a message. A guest can still take a screenshot with their own
   system tools; no web app can stop that.

Verified: a guest browser had 0 scenes in IndexedDB after a session, while the host had
the scene with the guest's shape in it.

## 8. Failure cases

| Case | Behaviour |
| --- | --- |
| Host tab closes | Guests see "Host reconnecting…" and cannot edit. The room waits until the session time limit, so a closed lid, a lost network or a laptop that sleeps does not end the session. A host that comes back with its key resumes. After 10 s an editing guest may take the seat (section 6d). A hidden but open host tab is throttled, not gone, so it keeps the session. |
| Second host tab | Refused with `409 host-busy`: one writer per session. A host that was quiet for 90 s or lost its socket does not block the seat: the returning tab takes it over. |
| Host reload | The tab resumes with its `sessionStorage` token and key, so peers stay connected. The same tab keeps its `peerId`, and a join with that id may take the host seat even while the old entry looks alive. |
| Host tab sleeps or freezes | The browser throttles a hidden tab, so its socket can die without a close event. On `visibilitychange` the client trusts a socket only if the server sent a frame in the last 45 s; otherwise it joins again with a fresh ticket. A close of the old socket never drops the new peer that took the same `peerId`. |
| Second tab in the same browser | Joins as a normal guest. Only the host tab writes IndexedDB, so the two tabs cannot fight over the saved scene. |
| Guest socket drops | The client re-joins up to 10 times with backoff (at most 5 s), then shows a failure note. A tab that comes back to the foreground checks its socket at once and reconnects without waiting for a timer. |
| Data channel fails | Ops go through `relay`; cursors still use the socket. |
| Object restarts | `session`, `snapshot` and `seq` reload from storage. Guests re-join with a new ticket. |
| Bad op | Dropped by `cleanOps`. A peer over 30 messages a second is closed. |
| Two guests on one shape | The host applies them in arrival order, then broadcasts. Last write wins. |
| WebRTC blocked | The relay carries ops, so the session still works; only the direct path is lost. |

## 9. Performance

| Measure | Target | Notes |
| --- | --- | --- |
| Op size | under 1 KB | Whole elements, only what changed |
| Cursor rate | 8 a second | 120 ms throttle |
| Host uplink | under 60 KB/s at 10 people | 10 × 6 KB/s |
| Snapshot | every 5 s, only when changed | Signed, 4 MB cap |
| Signalling | a few KB per join | Never carries drawing data |

## 10. What is not built yet

- TURN. Only Google STUN is configured; a strict network falls back to the relay.
- A debug overlay with role, epoch, parent and seq. The object sends everything needed
  and `handle.stats()` returns it, but the UI does not show it yet.
- Nothing else on the server. A host other than Cloudflare would need its own
  always-on process for the object.
