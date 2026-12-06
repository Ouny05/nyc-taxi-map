# Pulse of the City: NYC Yellow Taxi Spatiotemporal Analysis

## 🚀 Live Demo

**[Click here to explore the interactive dashboard](https://ouny05.github.io/nyc-taxi-map/)**

Explore NYC Yellow Taxi trip patterns through three interactive, linked visualizations.

An interactive visual analytics web application built with D3.js to explore spatiotemporal demand, earnings, and tipping patterns of New York City yellow taxis (September 2026).

## Team Members & Responsibilities
* **Siyu Wang** – Led data acquisition, exploratory analysis, Python preprocessing (`prepare_data.py`), dashboard layout, and the weekly temporal heatmap (`heatmapView.js`) and choropleth map (`mapView.js`) views.
* **Ruiyang Luo** – Developed the 24-hour shift profile (`lineView.js`), shared-state management (`state.js`), synchronized cross-view interactions, global metric and borough filters, interactive selection and reset functionality, and GitHub Pages deployment.
* **Joint Contributions** – Both members collaborated on view integration, interaction testing, debugging, and preparing the final report and presentation.

## Project Overview & Coordinated Views
The dashboard consists of three linked views synchronized via a centralized reactive state (`state.js`):
1. **Weekly Temporal Heatmap (`heatmapView.js`)**: A 7×24 grid showing weekly patterns across days of the week and hours of the day. Clicking a day label or individual cell filters the spatial map and overlays a shift comparison curve.
2. **NYC Taxi Zone Map (`mapView.js`)**: An interactive choropleth map supporting pan/zoom and borough filtering. Clicking a specific taxi zone filters the temporal heatmap and hourly trend line.
3. **24-Hour Shift Comparison Line Chart (`lineView.js`)**: Compares the selected day or zone's hourly trend against the citywide weekly baseline, highlighting peak/off-peak shifts and selected hours.

## Repository Structure
* `index.html` – Main dashboard layout and control bar (metric switcher, borough filter, reset button).
* `styles.css` – Responsive CSS grid layout and visual styling.
* `main.js` – Application entry point, data loading, and global UI event bindings.
* `state.js` – Centralized state store and pub/sub listener pattern for cross-view coordination.
* `heatmapView.js` / `mapView.js` / `lineView.js` – Modular D3.js visualization components.
* `prepare_data.py` – Python script used to clean raw TLC trip records and aggregate metrics into `data/zone_day_hour.csv`.
* `data/zone_day_hour.csv` – Pre-aggregated spatiotemporal taxi metrics.
* `taxi_zones.json` – GeoJSON boundaries for NYC TLC Taxi Zones (WGS84).

## How to Run Locally
Because the application uses ES6 modules and fetches local CSV/JSON files, it must be served over HTTP rather than opened directly via `file://`:

```bash
# Navigate to the project directory and start a local server
python3 -m http.server 8080
