import { subscribe, updateState, resetSelection } from "./state.js";
import { HeatmapView } from "./heatmapView.js";
import { MapView } from "./mapView.js";
import { LineView } from "./lineView.js";

async function loadGeoData() {
  const candidates = [
    "data/nyc_taxi_zones.geojson",
    "data/taxi_zones.json",
    "data/taxi_zones.geojson",
    "taxi_zones.json",
    "taxi_zones.geojson"
  ];
  for (const path of candidates) {
    try {
      const geo = await d3.json(path);
      if (geo && Array.isArray(geo.features) && geo.features.length > 0) {
        return geo;
      }
    } catch (_) {
    }
  }
  return null;
}

async function initDashboard() {
  let rawData;
  try {
    rawData = await d3.csv("data/zone_day_hour.csv", (d) => ({
      zone_id: +d.zone_id,
      zone_name: d.zone_name,
      borough: d.borough,
      day_of_week: +d.day_of_week,
      day_name: d.day_name,
      hour: +d.hour,
      avg_pickups: +d.avg_pickups,
      avg_earnings: +d.avg_earnings,
      weighted_tip_pct: +d.weighted_tip_pct,
      total_pickups: +d.total_pickups,
      total_payment: +d.total_payment,
      cc_fare_amount: +d.cc_fare_amount,
      cc_tip_amount: +d.cc_tip_amount
    }));
  } catch (err) {
    console.error("Failed to load CSV:", err);
    document.getElementById("heatmap-container").innerHTML = `
      <div style="padding:20px; color:#b91c1c; background:#fef2f2; border-radius:8px;">
        <strong>Failed to load CSV data.</strong>
        Please ensure that <code>data/zone_day_hour.csv</code> exists and that the page is opened through a local HTTP server.
      </div>
    `;
    return;
  }

  // 1. Initialize the heatmap independently of the map file
  const heatmapView = new HeatmapView("#heatmap-container", rawData);

  // 2. Load map boundary data independently
  let mapView = null;
  const geoData = await loadGeoData();
  if (geoData) {
    mapView = new MapView("#map-container", geoData, rawData);
  } else {
    document.getElementById("map-container").innerHTML = `
      <div style="padding:20px; color:#92400e; background:#fffbeb; border:1px solid #fcd34d; border-radius:8px; line-height:1.6;">
        <strong>Map boundary file not found.</strong><br/>
        Please place <code>taxi_zones.json</code> in the data directory or alongside <code>index.html</code>, then refresh the page.
      </div>
    `;
  }

  const lineView = new LineView("#line-container", rawData);

  // 3. Synchronize all views when the application state changes
  subscribe((currentState) => {
    document.querySelectorAll(".metric-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.metric === currentState.activeMetric);
    });

    const boroughSelect = document.getElementById("borough-select");
    if (boroughSelect.value !== currentState.selectedBorough) {
      boroughSelect.value = currentState.selectedBorough;
    }

    heatmapView.render();

    if (mapView) {
      mapView.render();
    }

    lineView.render();
  });

  document.querySelectorAll(".metric-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      updateState({ activeMetric: btn.dataset.metric });
    });
  });

  // Borough filter
  document.getElementById("borough-select").addEventListener("change", (e) => {
    updateState({
      selectedBorough: e.target.value,
      selectedZoneId: null
    });
  });

  // Reset all selections
  document.getElementById("reset-btn").addEventListener("click", () => {
    resetSelection();
  });
}

initDashboard();