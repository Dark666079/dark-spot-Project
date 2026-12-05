# Development tooling

All tools in this directory and the related GitHub workflows are development-only. They are not loaded by the production server or sent to site visitors.

## Included checks

- **Vitest** runs HTTP smoke tests for the health endpoint and voice page, plus WebSocket signaling checks for malformed messages and the six-member room limit.
- **Playwright** checks the voice page at phone, tablet and desktop widths.
- **axe-core** scans the page for common WCAG accessibility issues.
- **Lighthouse** records performance, accessibility and best-practice scores.
- **ESLint** checks the server, browser client and QA tests for selected JavaScript errors.
- **Prettier** is available for consistent formatting; CI checks the ESLint configuration.
- **CodeQL** performs scheduled and change-triggered static security analysis.
- **Dependabot** checks npm dependencies and GitHub Actions for updates.

## Run locally

Install the app dependencies first, then install the temporary QA tools:

```sh
npm install
npm install --no-save vitest eslint prettier playwright axe-core lighthouse
npx playwright install chromium
npx vitest run tools/qa/server.test.cjs
npx eslint server/server.js public/voice.js tools/qa/server.test.cjs
node tools/qa/check-ui.cjs
```

The GitHub Actions workflow installs these QA packages on its temporary runner. They are intentionally not production dependencies.

## Important limit of the voice tests

The WebSocket tests verify room membership, signaling message validation and the six-person cap. They do **not** prove that microphone audio successfully traverses real-world networks between two phones. The current app uses STUN without a TURN relay, so some mobile/carrier networks may still prevent peer-to-peer media. A true end-to-end audio test needs browser microphone simulation and a suitable test network/TURN setup.
