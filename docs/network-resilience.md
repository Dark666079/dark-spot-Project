# Dark-Spot network resilience plan

## Goal

Keep the shared chat usable on slow, unstable connections and make the application ready for a second, independently reachable server path if a suitable domestic hosting and inter-network route can be verified.

This document is an engineering plan, not a claim that emergency connectivity is already available.

## Important network limitation

Friends are in different cities and use different providers. A laptop-hosted server is reachable only while the laptop, launcher, network connection, and inbound route are all working. If international connectivity is unavailable, an international domain, DNS provider, tunnel, STUN service, or other external dependency may also become unreachable.

A domestic server can help only if each participating provider can route to it during the disruption. If providers cannot reach one another, a central server cannot bridge those isolated networks. This must be tested from the actual providers and regions; it cannot be guaranteed by client-side code.

## Target architecture

- **Primary path:** the existing owner-gated laptop server and the normal public hostname/tunnel when those services are reachable.
- **Emergency path (conditional):** a separately hosted server on a network that is reachable from all participating providers during the relevant disruption. Do not expose the local Owner control interface on either path.
- **Shared application protocol:** keep authentication, room membership, message format, and client behavior independent of which approved server endpoint is active. Endpoint switching must not silently send credentials to an untrusted host.
- **Text-first fallback:** prioritize small text messages and history. Treat calls and media as optional features that may be unavailable on weak or restricted routes.

## Client resilience requirements

1. Show connection state clearly: connected, reconnecting, offline, and message pending.
2. Keep the last successfully loaded chat view available when offline; make clear that this is cached content, not live communication.
3. Add a bounded per-account text outbox. Queue messages locally while disconnected and retry after reconnection.
4. Give each queued message a stable client-generated ID. The server must enforce idempotency so a reconnect/retry cannot create duplicate messages.
5. A queued message is removed only after the server acknowledges durable storage. Rejected messages remain visible with an actionable error instead of being silently discarded.
6. Use bounded reconnect backoff and avoid repeatedly downloading the full history. Fetch only the missing/newest required messages where possible.
7. Load media only on demand. Do not automatically upload media while offline.
8. Keep video disabled by default on poor connections; let users fall back to audio or text.

## Server and data requirements

- Keep SQLite as the current lightweight persistence layer; no Redis dependency is required for the first resilience phase.
- Add a unique key on each user's client message ID for text-message idempotency, with a migration safe for existing databases.
- Acknowledge a message only after the database write succeeds.
- Keep the existing authentication, role checks, rate limits, and six-account/six-call-participant limits.
- Do not add a second server endpoint until its TLS, authentication, backup, data synchronization, privacy, and provider reachability have been reviewed.

## Phased implementation

### Phase 1 — client and server reliability
- Add connection-state feedback.
- Add a bounded local text outbox and retry behavior.
- Add server-side idempotency and acknowledgements.
- Add integration tests for duplicate retries, reconnect delivery, and offline queue retention.
- Preserve the existing UI and original login artwork.

### Phase 2 — low-bandwidth behavior
- Reduce unnecessary history refreshes and payload sizes.
- Add pagination or incremental history loading.
- Keep media lazy-loaded and provide a text-only mode.
- Test on throttled and intermittently disconnected networks.

### Phase 3 — emergency endpoint feasibility
- Identify a hosting provider and network route that are actually reachable from every participating provider.
- Test DNS resolution, TLS, login, message delivery, and reconnection from each city/provider.
- Decide whether a second server can safely share or synchronize the same conversation history.
- Only then implement endpoint selection/failover. Do not promise automatic failover before these tests pass.

## Acceptance criteria

- A text message submitted while temporarily disconnected remains visibly pending.
- After reconnection, it is stored once and appears in chat.
- Retrying the same client message ID never creates a duplicate.
- The UI distinguishes cached/offline state from confirmed delivery.
- Existing login, invitation, permissions, history, and media tests continue to pass.
- No emergency-route availability claim is made until real provider-to-server tests succeed.
