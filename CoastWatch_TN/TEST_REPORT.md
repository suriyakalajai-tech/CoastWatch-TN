# Test Report — Academic Demonstration Edition

Execution date: 3 December 2026

## Automated backend tests
**26/26 passed** on the CoastWatch professional-improvement branch.

Covered:
- All 38 district records and unique identifiers.
- Exactly 14 coastal districts.
- Four supported preset scenarios.
- Coastal reference-location lookup.
- Health and district API routes.
- All major HTML page routes.
- Custom scenario validation.
- Increasing simulated area across higher water-level scenarios.
- Simulated weather/marine, elevation and category-filtered facility endpoints.
- Scenario-aware CSV export for all 38 districts.
- Cached repeated scenario calculations without duplicate database writes.
- Southern Kanyakumari ocean-mask behaviour and inland district exclusion.
- PDF export for preset and custom scenarios.
- Registration/login and session cookie behaviour.
- AHP calculation and invalid reciprocal matrix handling.
- TOPSIS calculation and dimension validation.

## Frontend checks
- All JavaScript source files and inline scripts passed Node.js syntax checks.
- AHP default matrix consistency and reciprocal validation passed.
- TOPSIS ranking, score range and invalid-matrix checks passed.
- Homepage/scenario/comparison/TOPSIS map integration assertions passed.

## Not tested
- Full visual browser end-to-end testing: Playwright was available, but a Chromium browser binary was not installed in the execution environment.
- Public cloud deployment of this branch; `main` and the live Render deployment were intentionally left untouched.
- Real external API connectivity: the academic demo intentionally uses synthetic data and does not call the live weather, marine, elevation or Overpass services.

## Interpretation
The automated checks establish that the Python APIs, calculations, exports and page routes respond as expected in the local test environment. They do not establish scientific validity of the simulated values or successful public deployment.
