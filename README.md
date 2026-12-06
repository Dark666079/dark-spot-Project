# Dark-Spot

This repository currently contains a lightweight Node.js bootstrap and a standalone WebRTC group-audio test page.

## Start the voice test

1. Install Node.js 22 or newer (the version required by `package.json`).
2. In this folder run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:3000/voice.html` on the host computer, or open the same path through your existing HTTPS public tunnel on another device.
5. Use the same room code on each device and allow microphone access.

The signaling server limits each room to 6 connected clients. Audio is peer-to-peer WebRTC; STUN is used for connection discovery. Without a TURN relay, some mobile/carrier or restrictive networks may fail to connect. This is a standalone test page, not yet integrated into the full Dark-Spot chat UI or account/role system.

Health check: `/health`.


## Developer testing tools

These tools are development-only and are not shipped to visitors of the site:

- `@playwright/test`: browser-based smoke tests and mobile viewport checks.
- `@axe-core/playwright`: automated accessibility checks.
- `lighthouse`: performance, accessibility, SEO, and best-practice audits.

Install dependencies and the Chromium test browser:

```bash
npm install
npx playwright install chromium
```

Run checks:

```bash
npm test
npm run test:e2e
npm run test:a11y
```

Run a Lighthouse report while the server is running:

```bash
npm run audit:lighthouse -- http://127.0.0.1:3000/voice.html --chrome-flags="--headless"
```

GitHub Actions runs the browser tests and Lighthouse audit on pushes and pull requests to `main`. Reports are saved as workflow artifacts.
