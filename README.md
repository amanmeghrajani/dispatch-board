# Dispatch Board · Wayline

Two dispatchers can open the same failed stop. Only one should send a courier back. Wayline is a React and TypeScript console for a fictional Bayport delivery fleet, backed by Node.js and PostgreSQL.

[Watch the recovery demo](docs/recovery.mp4) · [Recovered timeline](docs/recovered.png) · [Phone layout](docs/mobile.png)

![Order queue with a failed delivery, route and history](docs/board.png)

## Run locally

Use macOS or Linux, Node 22.13+ with npm, and PostgreSQL server tools (`pg_config --bindir` must contain `initdb` and `pg_ctl`). Run as a regular user.

```sh
npm run demo
```

Open [127.0.0.1:4311](http://127.0.0.1:4311). Each launch creates a fresh, socket-only cluster inside a private temporary directory. Ctrl+C stops it and removes the data. No external services, keys or real addresses are needed. Use `PAUSED=1 npm run demo` to start in manual mode.

## Two-minute walkthrough

- **0:00** Pause the simulation. Press `/`, search for a courier, and use ↓ to enter the queue. Try ↑, ↓, Home and End. Press `?` outside the search field for help.
- **0:25** Clear search, select **Failed** and open **Recover** on #4818 in two tabs. Add different instructions in each.
- **0:55** Confirm in one tab. Submit the other form. Its captured version is stale, so the API returns 409. Choose **Review timeline** and inspect the event that actually won.
- **1:25** In the winning tab choose **Next event**. The simulator prioritizes the retry. Both the failed attempt and the delivery remain visible. Explain why a version predicate matters even if a client disables its submit button.

### When a row leaves a live queue

In a fresh paused session, filter to **Failed** and press `/` then ↓. Recover #4818 in a second tab. [Focus moves to the remaining row](docs/focus.png). Press Shift+Tab and Enter to follow #4818 to its updated timeline. If the last match disappears, focus moves to **Clear filters**.

Repeat with keyboard focus on **Recover**. Each action belongs to one order. When that action disappears, the details panel takes focus so Enter cannot open a different recovery. Updates leave an open form or an active search alone.

## Design

```mermaid
flowchart LR
    A[React dispatchers] -->|recovery + expected version| B[Express API]
    T[Simulation clock] --> B
    B -->|guarded update + insert| C[(PostgreSQL)]
    C -->|ordered history| B
    B -->|server-sent snapshots| A
```

[The store](server/store.ts) updates a matching failed order and appends its event in one SQL statement. A competing command that moves zero rows cannot insert history. The dialog keeps its original version while the board continues to receive updates. A reconnect gets a fresh snapshot.

**Lost confirmations.** Each recovery carries a UUID in `Idempotency-Key`. The history row doubles as its receipt. If the reply goes missing, [Retry same recovery](docs/confirmation.png) reuses the original key and instructions. A match on order, version, action and trimmed note returns 204 with `Idempotency-Replayed: true`, even after delivery. A competing dispatcher gets 409. The client keeps its key only while the dialog is open, and receipts last for the demo database's lifetime.

The complete snapshot keeps recovery simple for twelve stops. Larger fleets would need pagination, resumable deltas and a shared event channel across API instances. The single-process simulator advances every 18 seconds with subscribers, or on command, until the queue drains. Routes are schematic. This loopback demo has no authentication or real courier integration.

## Verification

After setup, `npm run check` type-checks, builds and runs API tests against a separate temporary PostgreSQL instance. Run `npx playwright install chromium && npx playwright test` for the two-tab race, keyboard navigation, responsive layout and axe checks. The [lost confirmation test](tests/recovery.spec.ts) drops one real response after commit and retries the same request. `npm run record` writes browser recordings to `test-results/` and refreshes screenshots. Walkthrough captions appear only during recording.
