# Dark-Spot private QA tools

These tools are for development checks only. They are not imported by the application server or delivered to site visitors.

## What the checks do

- Playwright opens the voice test page at 360, 390, 768 and 1365 CSS-pixel widths.
- It saves full-page screenshots and a JSON report containing page, field and button geometry.
- It checks horizontal overflow, button visibility, required-field validation and browser console errors.
- axe-core runs a WCAG 2.1 A/AA accessibility scan.
- Lighthouse records performance, accessibility and best-practice results.

A button target smaller than 44 by 44 CSS pixels is marked in the JSON report for review; it is not currently a CI failure by itself.

## Profile-form checks

The current repository does not yet contain a profile page or profile-creation API. When that feature is implemented, give the form the stable attribute `data-testid="profile-form"`, then run the workflow with the repository variable `DARKSPOT_PROFILE_PATH` set to its route (for example `/profile.html`). The audit will check that the route exists, the form has editable fields and exactly one submit control. It does not create real user accounts or submit data to a production service.

## Run locally

1. Install the project dependencies with `npm install`.
2. Install the QA-only packages with `npm install --no-save playwright axe-core lighthouse`.
3. Install Chromium with `npx playwright install chromium`.
4. Start the server in one terminal using `npm start`.
5. In another terminal run `node tools/qa/check-ui.cjs`.

Reports are written to `qa-reports/`. They are generated output and should not be committed.

## Privacy and resource use

The tools are installed only in the GitHub Actions runner for CI; no browser automation or audit packages are added to production dependencies. Screenshots and reports are retained as workflow artifacts for 14 days.
