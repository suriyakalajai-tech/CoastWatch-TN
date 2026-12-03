# CoastWatch TN — Academic Demonstration Edition

A complete classroom simulation of a Tamil Nadu coastal-intelligence platform. This edition deliberately uses a deterministic, hardcoded demonstration dataset so the modules work consistently without depending on external GIS downloads or API availability.

## Run on Windows
1. Install Python 3.10+.
2. Extract the ZIP.
3. Double-click `start.bat`, or run `python server.py`.
4. Open `http://127.0.0.1:8765`.

No API keys or external Python packages are required for the core demo. Leaflet/Chart.js and OpenStreetMap tiles are loaded from their public CDNs, so map tiles and charts need internet access. The simulated backend data works offline. PDF export requires `pip install -r requirements.txt` (ReportLab).

## What is functional
- Python backend and SQLite database.
- Registration, login, logout, first-user admin role, saved items and reports.
- All 38 Tamil Nadu districts in one central registry; 14 coastal districts receive simulated coastal metrics.
- Four preset scenarios (0.5, 1.0, 1.5 and 2.0 m) and custom water levels.
- Dynamic simulated area, population exposure, facilities-at-risk, vulnerability and risk-class values.
- Interactive Leaflet map with connected-cell inundation extent, relative depth bands, terrain proxy, shoreline mask and illustrative facility markers.
- Weather, marine, elevation and public-facility demo panels for 14 coastal locations.
- Facility category filtering.
- Editable AHP pairwise comparison and consistency ratio calculation.
- TOPSIS ranking using the same district demo indicators.
- Scenario comparison charts and complete district tables.
- CSV export and PDF scenario report.
- Light/dark theme and responsive layout.

## Data and scientific honesty
All impact, exposure, vulnerability, risk, weather, marine, elevation and facility values are synthetic classroom data generated deterministically from the included district registry. They are designed to demonstrate user flows, calculations, charts and reports; they are not observed, official, validated, forecast or predictive data. The map uses bundled district boundary geometry and a coarse synthetic terrain proxy. It does not contain a surveyed DEM or validated real-world inundation polygons. AHP and TOPSIS demonstrate the algorithms using synthetic inputs. Do not use the application for emergency response, engineering design or real-world planning.

The UI displays an Academic Demonstration Mode banner. Reports and CSV files also identify the data as simulated.

## Main API routes
- `/api/health`
- `/api/districts`
- `/api/coastal-locations`
- `/api/impact?scenario=1.0m` (also 0.5m, 1.5m, 2.0m; custom via `scenario=custom&level=1.2`)
- `/api/live/conditions?district=chennai`
- `/api/live/elevation?district=chennai`
- `/api/live/facilities?district=chennai&category=hospital`
- `/api/export/districts.csv`
- `/api/report.pdf?scenario=1.0m`

## Deployment
`render.yaml`, `netlify.toml` and `.env.example` are retained as deployment starting points. Public academic demo: https://coastwatch-tn-demo-2ob0.onrender.com/ (Render free-tier service; may sleep when idle).


## Free public deployment (Render)

This project is a full-stack Python application, so deploy it as a **Web Service**, not as a static site.

1. Create a GitHub repository and upload the contents of this `CoastWatch_TN` folder to its root.
2. Sign in to Render and choose **New → Blueprint**.
3. Connect the GitHub repository containing `render.yaml`.
4. Review the detected service `coastwatch-tn-demo` and deploy using the **Free** plan.
5. After deployment, open the generated `https://...onrender.com` URL. The health check is `/api/health`.

The included `render.yaml` binds the server to `0.0.0.0`, uses Render's assigned port, and checks application health. No Netlify frontend is needed because the Python server serves both the website and API.

### Free-tier limitations

Render free web services sleep after 15 minutes without traffic and can take about a minute to wake. Their local filesystem is temporary: SQLite users, saved scenarios, uploaded files and generated local reports can be lost when the service sleeps, restarts or redeploys. This is acceptable for a classroom simulation, but do not use it as permanent storage. The demonstration dataset and application source are included in the repository and redeploy with the app.

Render's free plan is intended for testing and hobby projects, not production-critical systems. Review current limits before deployment: https://render.com/docs/free

### Windows startup troubleshooting

If double-clicking `start.bat` still fails, open Command Prompt in this folder and run:
`py -3 --version`
then:
`py -3 server.py`

If the `py` launcher is unavailable, try:
`python --version`
then:
`python server.py`

The application prints the local URL and any startup error in the console. Keep that window open while using the site.
