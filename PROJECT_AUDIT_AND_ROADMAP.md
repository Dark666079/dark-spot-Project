# Dark Spot — Audit Notes & Next Steps

Last checked: 2026-12-06
Repository: https://github.com/Dark666079/dark-spot-Project
Branch: main
Audit commit checked: 8cffc6a7c894c51b9e2b83c8de4e72298b2f0b62

## Current verified state

- GitHub Actions workflow completed successfully.
- Playwright: 4/4 tests passed:
  - /health responds with the expected Dark Spot service status.
  - Voice test page loads and exposes its expected controls.
  - Microphone control is disabled before joining a room.
  - No horizontal overflow at a 320px viewport.
- axe accessibility test reported no serious or critical violations for the standalone voice page.
- Lighthouse audit ran and its HTML report was uploaded as the dark-spot-lighthouse-report workflow artifact.
- These checks ran in GitHub's Linux CI environment, not on the user's Windows laptop or on real phones over separate networks.

## Important scope limitation

The current repository is still a lightweight Node.js bootstrap plus a standalone WebRTC group-audio test page. It is not yet the complete Dark Spot product: the full account system, owner/admin/member roles, integrated group chat, and finished dashboard are not present in this checked repository state. Do not describe the current test results as verification of those missing features.

## Issues found / risks

### P0 — Voice call reliability
- Signaling currently relies on STUN only; there is no TURN relay. Some carrier, mobile, NAT, or restrictive networks may fail to establish peer-to-peer media.
- Review WebRTC ICE candidate handling and signaling order. Ensure candidates arriving before remote description are queued and flushed safely.
- Review reconnect/disconnect handling for WebSocket signaling.
- Ensure peer connections and local media tracks are cleaned up correctly when a participant leaves, loses connection, or closes the page.
- Add meaningful connection states and error messages so users can tell whether they are joining, connecting, connected, or disconnected.

### P1 — Product completeness / integration
- Build and verify the actual Dark Spot login/account flow and Owner Gate.
- Implement and verify Owner/Admin/Member permissions and the exact six-account limit.
- Implement and verify the shared group chat, message history, edit-own-message, and owner/admin moderation.
- Integrate voice calling into the real Dark Spot UI rather than leaving it as a standalone test page.
- Verify that the six-participant call limit is enforced by the server, not just by the interface.

### P2 — UI, mobile, and quality
- Test the real dashboard and login pages at narrow mobile widths, not only the standalone voice page.
- Investigate layout stability / cumulative layout shift.
- Add a favicon and a useful page meta description.
- Re-run Lighthouse after UI changes and compare results.
- Review browser console/network errors and missing assets on the public HTTPS tunnel.


## Additional code review — 2026-12-06

The following points were confirmed by reading the current source (not by a live two-device test):

- `public/voice.js` calls `addIceCandidate()` immediately. It does not queue ICE candidates that arrive before `setRemoteDescription()` completes; this is a real signaling-order race to cover with a regression test.
- `connectPeer()` creates peer connections without an explicit pending-candidate queue or a bounded connection timeout.
- The client only configures a public STUN server. There is no TURN fallback in the current repository.
- The WebSocket server accepts room names and display names without account authentication. The six-client cap is per room and counts connected signaling clients; it is not the product's six-account limit.
- WebSocket signaling has no heartbeat/reconnect protocol. A transient network interruption requires the user to rejoin manually.
- The README previously said Node.js 18+, while `package.json` requires Node.js 22+. README has now been corrected to Node.js 22+.

### Next code change (not yet implemented)

Before changing production voice code, add focused tests for ICE candidates arriving before the remote description, then implement candidate queueing and flush after remote description is set. Verify in GitHub Actions. After that, add coverage for disconnect/rejoin and cleanup. Real audio still requires two-device testing by the user.

## Recommended execution order

1. Inspect and fix WebRTC signaling/ICE candidate ordering and reconnect cleanup.
2. Decide on a free TURN strategy and document its limits; do not assume STUN alone works on every network.
3. Add automated tests for signaling edge cases and participant join/leave behavior.
4. Test audio calls with two real devices on different networks; CI smoke tests do not prove real-world audio connectivity.
5. Integrate the verified voice flow into the actual Dark Spot application.
6. Implement and test accounts, roles, Owner Gate, group chat, and the six-user/six-call-participant limits.
7. Audit mobile UI, missing assets, console/network errors, and Lighthouse again.

## Local commands still required on the user's Windows laptop

Run these in CMD from the repository folder when ready:

```cmd
npm install
npx playwright install chromium
npm test
```

The assistant can inspect and change repository files and inspect GitHub Actions, but cannot execute commands directly on the user's laptop or claim local-device testing without results supplied from that machine.
