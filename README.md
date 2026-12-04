# Dark-Spot

A private Persian/English chat and group-calling website for a small group of friends.

## Current scope

- Responsive Persian (RTL) and English (LTR) interface.
- Username/password sign-in; the first account is created through a one-time Owner setup key.
- New Member registration uses a single-use invitation created by the Owner; invitations expire after 96 hours. Admins can also create Member accounts directly from the member-management panel.
- Maximum of 6 accounts and 6 call participants.
- Shared realtime chat stored in SQLite. Members can edit their own messages; Owner and Admin can delete messages for everyone.
- Group audio/video calling uses peer-to-peer WebRTC. The Owner can moderate other participants' microphone and camera.
- Separate local Owner control website for starting and stopping the server. There is no Windows desktop application or EXE.

## Requirements

- Node.js 22 or newer
- npm

## Run the main website

Install dependencies:

```bash
npm install
```

Set a private random `SESSION_SECRET` (at least 32 characters) and a separate random `OWNER_SETUP_TOKEN`. Two-factor authentication is required by default; `REQUIRE_TWO_FACTOR` is enabled unless explicitly set to `false` for isolated test environments. Never commit the `.env` file or share these values.

Windows PowerShell:

```powershell
$env:SESSION_SECRET="replace-with-a-long-random-secret"
$env:OWNER_SETUP_TOKEN="replace-with-a-separate-random-token-at-least-32-characters"
npm start
```

Linux/macOS:

```bash
export SESSION_SECRET="replace-with-a-long-random-secret"
export OWNER_SETUP_TOKEN="replace-with-a-separate-random-token-at-least-32-characters"
npm start
```

Open http://localhost:3000. On a new database, use the Owner setup key to create the first Owner. Once an Owner exists, the initial setup route is permanently closed for that database.

The SQLite database is stored at `data/dark-spot.sqlite` by default. Keep backups of this file. The server requires a valid session secret before it starts.

## Separate local server-control website

The Owner control website is a separate local web page, not a desktop app:

- On Windows, double-click `Dark-Spot-Control.bat`. It checks Node.js, creates a private `.env` if needed, installs missing dependencies, checks the project, and opens the local control page.
- On any platform, after dependencies and private environment variables are configured, run `npm run launcher`.
- Open http://127.0.0.1:4317. Use the page's Start and Stop controls.
- The controller binds only to `127.0.0.1`; it is not exposed to friends or the public internet.
- Keep the launcher process running while the server is active. The control page requires the Owner username/password after the first Owner has been created. Before that first account exists, the one-time setup key in `OWNER-SETUP-KEY.txt` can unlock the controller; this key is no longer accepted after Owner creation.\n- The browser session uses an HTTP-only, SameSite cookie; the internal process-control token is never sent to browser JavaScript. Mutating requests are same-origin checked, and the control session expires after 30 seconds without a browser heartbeat. Closing the control page therefore stops the server after the heartbeat timeout; closing the launcher or logging out the Owner also stops it.

The control page is intentionally separate from the main Dark-Spot website. Do not expose it through a public tunnel or reverse proxy.

## Network and production notes

The main server listens on the configured host (by default `0.0.0.0`) so it can later be reached through a carefully configured HTTPS tunnel. Do not expose it publicly until HTTPS, tunnel access controls, and security testing are complete.

WebRTC currently uses a public STUN server only. Some network/NAT combinations require a TURN relay, so calls may not connect on every network. Camera and microphone access require HTTPS or localhost.

## Security controls currently implemented

- HTTP security headers with a restrictive Content Security Policy.
- Same-origin checks for browser state-changing API requests.
- Separate rate limits for sign-in failures, initial Owner setup, registrations, and account-change requests.
- Session cookies are HTTP-only and SameSite; production cookies are Secure.
- Role changes and suspensions invalidate existing sessions and disconnect active sockets so an account cannot keep its previous privileges.
- Passwords are hashed with bcrypt before storage; invitation codes are stored as SHA-256 hashes.
- Owner-only routes verify the current role through authenticated server middleware.
- Two-factor sign-in is required by default for every account. TOTP secrets are encrypted at rest using a key derived from `SESSION_SECRET`; authenticator codes are verified with replay protection. Ten one-time recovery codes are generated at enrollment and only their keyed hashes are stored. Users must save the recovery codes when shown; they are not displayed again.

These are baseline safeguards, not a claim that the system has undergone a professional security audit. A production TURN relay and a complete public-deployment review are not implemented yet. Two-factor authentication is implemented, but still needs hands-on testing with authenticator apps and a security review before public exposure.

## Network resilience

The planned slow-network and emergency-connectivity architecture is documented in [docs/network-resilience.md](docs/network-resilience.md). The emergency route is conditional on a server and network path that can be reached from all participating providers; it is not available or guaranteed yet.


### Optional public link from the local Owner launcher

The local Owner control page can start and stop a Cloudflare Quick Tunnel for the main website only. It never tunnels the launcher control port. Install the free `cloudflared` command once on Windows (PowerShell: `winget install --id Cloudflare.cloudflared -e`), restart the launcher, sign in as Owner, start the main server, then choose **فعال‌کردن لینک عمومی**. The generated `trycloudflare.com` address is temporary and changes when the tunnel is restarted; copy it from the control page and share it only with invited friends. Choose **خاموش‌کردن لینک عمومی** to close the tunnel. Stopping the main server, logging out, closing the launcher, or losing the launcher heartbeat also closes the tunnel.

This Quick Tunnel is a temporary public URL, not the reserved `dark-spot.cc.cd` domain. A named, stable domain still requires registering and configuring that domain. A public tunnel does not make the laptop or site available while the laptop, launcher, or internet connection is off.

## Development checks

```bash
npm run check
npm test
```

These checks validate JavaScript syntax and the current integration tests. Passing tests do not replace real-device, browser, security, and network testing.


## Dashboard interface

The signed-in workspace uses the Dark visual direction from the approved reference: a dark charcoal and burgundy palette, left navigation, a shared-room conversation rail, central chat workspace, and a member directory with live online presence. The group-call panel uses a both-view layout: the local camera preview and remote participant video tiles appear together. The original login artwork remains a separate, unchanged asset.
