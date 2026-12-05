# Development tooling

All tools in this directory and the related GitHub workflows are development-only. They are installed on the temporary GitHub Actions runner and are not loaded by the production server or sent to site visitors. No paid service or API key is required.

## Included checks

- **Vitest** runs HTTP endpoint checks, static-file checks, malformed WebSocket message checks, disconnect cleanup, room rejoin, and the six-member room limit.
- **Playwright** checks responsive layouts and runs browser compatibility checks in Chromium, Firefox and WebKit.
- **WebRTC browser smoke test** opens two Chromium peers with simulated microphones and checks that both peers connect and receive an audio track. It uses local-only ICE for deterministic CI coverage; it does not prove connectivity across the public internet, mobile carriers or restrictive NAT.
- **axe-core** scans the voice page for common WCAG accessibility issues.
- **Lighthouse** records performance, accessibility and best-practice scores.
- **ESLint** checks server, browser and QA JavaScript.
- **Prettier** checks QA configuration formatting.
- **npm audit** checks production dependency advisories.
- **CodeQL** performs scheduled and change-triggered static security analysis.
- **Dependabot** checks npm dependencies and GitHub Actions for updates.

## Run locally

The QA tools are intentionally not production dependencies. On a development machine, install them temporarily with:

```sh
npm install
npm install --no-save vitest eslint prettier playwright axe-core lighthouse
npx playwright install chromium firefox webkit
npx vitest run --globals tools/qa/server.test.cjs tools/qa/http-security.test.cjs
npx eslint server/server.js public/voice.js tools/qa/*.cjs
node tools/qa/check-ui.cjs
node tools/qa/browser-compat.cjs
node tools/qa/webrtc.e2e.cjs
npm audit --omit=dev
```

GitHub Actions installs these packages on its disposable runner. They are intentionally not added to the production dependency list, which keeps the small Windows laptop and deployed app lighter.

## Known feature gaps

- The current repository does not yet contain login, account roles, a profile route, a PWA manifest or a service worker. Therefore automated authentication/role tests and install/offline PWA tests cannot be meaningful yet; the current HTTP checks do not claim those features are secure or implemented.
- The current WebRTC test validates two browser peers on the same CI host using fake microphones and local ICE. It does **not** test two phones across different networks.
- The app currently configures STUN only. Some mobile/carrier networks may require a TURN relay, so a successful local CI test does not guarantee public-network calls will work.
- These tests cover the existing standalone voice test page, not a fully integrated Dark-Spot chat/account experience.
