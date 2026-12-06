import { state, updateState } from "./state.js";

const FULL_DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

// 红色系渐变插值
const redInterpolator = (t) => d3.interpolateReds(0.08 + t * 0.92);

const METRIC_CONFIG = {
  pickups: {
    label: "Hourly Avg Pickups",
    unit: "trips/hr",
    format: (v) => d3.format(",.1f")(v),
    legendFormat: (v) => d3.format(".2s")(v)
  },
  earnings: {
    label: "Avg Earnings / Trip",
    unit: "$ / trip",
    format: (v) => `$${d3.format(",.2f")(v)}`,
    legendFormat: (v) => `$${d3.format(".0f")(v)}`
  },
  tip: {
    label: "Weighted Tip %",
    unit: "% (Credit Card)",
    format: (v) => `${d3.format(".1f")(v)}%`,
    legendFormat: (v) => `${d3.format(".0f")(v)}%`
  }
};

function isLonLatGeoJSON(features) {
  for (const f of features) {
    const geom = f.geometry;
    if (!geom || !geom.coordinates) continue;
    let pt = geom.coordinates;
    while (Array.isArray(pt[0])) {
      pt = pt[0];
    }
    if (Array.isArray(pt) && pt.length >= 2) {
      return Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90;
    }
  }
  return true;
}

function ringSignedArea(ring) {
  let area = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % n];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

function fixPolygonRings(rings) {
  return rings.map((ring, idx) => {
    const area = ringSignedArea(ring);
    if (idx === 0 && area > 0) {
      return ring.slice().reverse();
    }
    if (idx > 0 && area < 0) {
      return ring.slice().reverse();
    }
    return ring;
  });
}

function normalizeFeatureWinding(feature) {
  if (!feature || !feature.geometry) return feature;
  const { type, coordinates } = feature.geometry;
  if (type === "Polygon") {
    return {
      ...feature,
      geometry: {
        ...feature.geometry,
        coordinates: fixPolygonRings(coordinates)
      }
    };
  }
  if (type === "MultiPolygon") {
    return {
      ...feature,
      geometry: {
        ...feature.geometry,
        coordinates: coordinates.map((poly) => fixPolygonRings(poly))
      }
    };
  }
  return feature;
}

export class MapView {
  constructor(containerSelector, geoData, rawData) {
    this.container = d3.select(containerSelector);
    this.rawData = rawData;
    this.tooltip = d3.select("#tooltip");
    this.callout = d3.select("#map-selection-callout");

    const parsed = (geoData.features || [])
      .map((f) => {
        const props = f.properties || {};
        const zoneId = Number(props.zone_id ?? props.LocationID ?? props.objectid);
        const zoneName = props.zone_name ?? props.zone ?? props.Zone ?? `Zone #${zoneId}`;
        const borough = props.borough ?? props.Borough ?? "Unknown";
        return {
          ...f,
          properties: {
            ...props,
            zone_id: zoneId,
            zone_name: zoneName,
            borough
          }
        };
      })
      .filter((f) => Number.isFinite(f.properties.zone_id));

    this.useMercator = isLonLatGeoJSON(parsed);
    this.features = this.useMercator
      ? parsed.map((f) => normalizeFeatureWinding(f))
      : parsed;

    this.geoCollection = {
      type: "FeatureCollection",
      features: this.features
    };

    this.width = 640;
    this.height = 560;
    this.lastBorough = null;

    this._initSvg();
    this.render();
  }

  _buildProjection(collection, extent) {
    const proj = this.useMercator
      ? d3.geoMercator()
      : d3.geoIdentity().reflectY(true);
    return proj.fitExtent(extent, collection);
  }

  _initSvg() {
    this.container.selectAll("*").remove();

    this.svg = this.container
      .append("svg")
      .attr("viewBox", `0 0 ${this.width} ${this.height}`)
      .style("width", "100%")
      .style("height", "auto")
      .style("background", "#f8fafc")
      .style("border-radius", "8px")
      .style("border", "1px solid #e2e8f0");

    const defs = this.svg.append("defs");
    this.legendGradient = defs
      .append("linearGradient")
      .attr("id", "map-reds-gradient")
      .attr("x1", "0%")
      .attr("x2", "100%")
      .attr("y1", "0%")
      .attr("y2", "0%");

    d3.range(0, 1.01, 0.1).forEach((stop) => {
      this.legendGradient
        .append("stop")
        .attr("offset", `${stop * 100}%`)
        .attr("stop-color", redInterpolator(stop));
    });

    this.projection = this._buildProjection(this.geoCollection, [
      [24, 24],
      [this.width - 24, this.height - 64]
    ]);
    this.pathGenerator = d3.geoPath().projection(this.projection);

    this.mapLayer = this.svg.append("g").attr("class", "map-zoom-layer");
    this.zonesGroup = this.mapLayer.append("g").attr("class", "zones-layer");

    this.zoom = d3
      .zoom()
      .scaleExtent([1, 8])
      .on("zoom", (event) => {
        this.mapLayer.attr("transform", event.transform);
      });

    this.svg.call(this.zoom);

    this.legendGroup = this.svg
      .append("g")
      .attr("transform", "translate(18, 22)");

    this.legendGroup
      .append("rect")
      .attr("x", -10)
      .attr("y", -14)
      .attr("width", 230)
      .attr("height", 54)
      .attr("rx", 6)
      .attr("fill", "rgba(255, 255, 255, 0.92)")
      .attr("stroke", "#cbd5e1");

    this.legendWidth = 210;
    this.legendHeight = 11;

    this.legendTitle = this.legendGroup
      .append("text")
      .attr("x", 0)
      .attr("y", 0)
      .style("font-size", "11.5px")
      .style("font-weight", "600")
      .style("fill", "#334155");

    this.legendGroup
      .append("rect")
      .attr("x", 0)
      .attr("y", 7)
      .attr("width", this.legendWidth)
      .attr("height", this.legendHeight)
      .attr("rx", 3)
      .style("fill", "url(#map-reds-gradient)")
      .style("stroke", "#cbd5e1");

    this.legendMinText = this.legendGroup
      .append("text")
      .attr("x", 0)
      .attr("y", 31)
      .style("font-size", "10.5px")
      .style("fill", "#475569");

    this.legendMidText = this.legendGroup
      .append("text")
      .attr("x", this.legendWidth / 2)
      .attr("y", 31)
      .attr("text-anchor", "middle")
      .style("font-size", "10.5px")
      .style("fill", "#475569");

    this.legendMaxText = this.legendGroup
      .append("text")
      .attr("x", this.legendWidth)
      .attr("y", 31)
      .attr("text-anchor", "end")
      .style("font-size", "10.5px")
      .style("fill", "#475569");

    const resetZoomBtn = this.svg
      .append("g")
      .attr("class", "map-reset-zoom")
      .attr("transform", `translate(${this.width - 108}, ${this.height - 38})`)
      .style("cursor", "pointer")
      .on("click", () => {
        this.svg.transition().duration(350).call(this.zoom.transform, d3.zoomIdentity);
      });

    resetZoomBtn
      .append("rect")
      .attr("width", 92)
      .attr("height", 26)
      .attr("rx", 5)
      .attr("fill", "#ffffff")
      .attr("stroke", "#cbd5e1");

    resetZoomBtn
      .append("text")
      .attr("x", 46)
      .attr("y", 17)
      .attr("text-anchor", "middle")
      .style("font-size", "11px")
      .style("font-weight", "600")
      .style("fill", "#334155")
      .text("Reset Zoom");
  }

  _aggregateByZone() {
    let filtered = this.rawData;

    if (state.selectedDay !== null) {
      filtered = filtered.filter((d) => d.day_of_week === state.selectedDay);
    }
    if (state.selectedHour !== null) {
      filtered = filtered.filter((d) => d.hour === state.selectedHour);
    }

    return d3.rollup(
      filtered,
      (rows) => {
        const avgPickups = d3.mean(rows, (r) => r.avg_pickups) || 0;
        const totalPickups = d3.sum(rows, (r) => r.total_pickups);
        const totalPayment = d3.sum(rows, (r) => r.total_payment);
        const ccFare = d3.sum(rows, (r) => r.cc_fare_amount);
        const ccTip = d3.sum(rows, (r) => r.cc_tip_amount);

        const avgEarnings = totalPickups > 0 ? totalPayment / totalPickups : 0;
        const weightedTip = ccFare > 0 ? (ccTip / ccFare) * 100 : 0;

        return {
          pickups: avgPickups,
          earnings: avgEarnings,
          tip: weightedTip,
          totalPickups
        };
      },
      (d) => d.zone_id
    );
  }

  _fitProjectionToBorough() {
    if (this.lastBorough === state.selectedBorough) return;
    this.lastBorough = state.selectedBorough;

    const targetFeatures =
      state.selectedBorough === "All"
        ? this.features
        : this.features.filter((f) => f.properties.borough === state.selectedBorough);

    const collection = {
      type: "FeatureCollection",
      features: targetFeatures.length ? targetFeatures : this.features
    };

    this.projection = this._buildProjection(collection, [
      [24, 36],
      [this.width - 24, this.height - 24]
    ]);
    this.pathGenerator = d3.geoPath().projection(this.projection);

    this.svg.transition().duration(400).call(this.zoom.transform, d3.zoomIdentity);
  }

  render() {
    this._fitProjectionToBorough();

    const zoneStatsMap = this._aggregateByZone();
    const metric = state.activeMetric;
    const cfg = METRIC_CONFIG[metric];

    const activeFeatures =
      state.selectedBorough === "All"
        ? this.features
        : this.features.filter((f) => f.properties.borough === state.selectedBorough);

    const values = activeFeatures
      .map((f) => zoneStatsMap.get(f.properties.zone_id)?.[metric] ?? 0)
      .filter((v) => v > 0);

    const minVal = values.length ? d3.min(values) : 0;
    const maxVal = values.length ? d3.max(values) : 1;
    const domain = minVal === maxVal ? [0, maxVal || 1] : [minVal, maxVal];

    const colorScale = d3
      .scaleSequential()
      .domain(domain)
      .interpolator(redInterpolator);

    this.legendTitle.text(`${cfg.label} (${cfg.unit})`);
    this.legendMinText.text(cfg.legendFormat(domain[0]));
    this.legendMidText.text(cfg.legendFormat((domain[0] + domain[1]) / 2));
    this.legendMaxText.text(cfg.legendFormat(domain[1]));

    const paths = this.zonesGroup
      .selectAll("path.zone-polygon")
      .data(this.features, (d) => d.properties.zone_id)
      .join("path")
      .attr("class", "zone-polygon")
      .attr("d", this.pathGenerator)
      .attr("fill", (d) => {
        const zId = d.properties.zone_id;
        const inBorough =
          state.selectedBorough === "All" ||
          d.properties.borough === state.selectedBorough;
        if (!inBorough) return "#e2e8f0";

        const stats = zoneStatsMap.get(zId);
        if (!stats || stats.totalPickups === 0) return "#f1f5f9";
        return colorScale(stats[metric]);
      })
      .attr("stroke", (d) =>
        d.properties.zone_id === state.selectedZoneId ? "#1d4ed8" : "#64748b"
      )
      .attr("stroke-width", (d) =>
        d.properties.zone_id === state.selectedZoneId ? 2.5 : 0.45
      )
      .attr("opacity", (d) => {
        const inBorough =
          state.selectedBorough === "All" ||
          d.properties.borough === state.selectedBorough;
        if (!inBorough) return 0.25;
        if (state.selectedZoneId !== null) {
          return d.properties.zone_id === state.selectedZoneId ? 1 : 0.72;
        }
        return 1;
      })
      .on("mouseenter", (event, d) => {
        const stats = zoneStatsMap.get(d.properties.zone_id) || {
          pickups: 0,
          earnings: 0,
          tip: 0,
          totalPickups: 0
        };
        this._showTooltip(event, d.properties, stats);
      })
      .on("mousemove", (event) => this._moveTooltip(event))
      .on("mouseleave", () => this._hideTooltip())
      .on("click", (_, d) => {
        const clickedId = d.properties.zone_id;
        const isSame = state.selectedZoneId === clickedId;
        const nextBorough =
          !isSame &&
          state.selectedBorough !== "All" &&
          state.selectedBorough !== d.properties.borough
            ? d.properties.borough
            : state.selectedBorough;

        updateState({
          selectedZoneId: isSame ? null : clickedId,
          selectedBorough: nextBorough
        });
      });

    if (state.selectedZoneId !== null) {
      paths
        .filter((d) => d.properties.zone_id === state.selectedZoneId)
        .raise();
    }

    this._updateCallout(zoneStatsMap);
  }

  _updateCallout(zoneStatsMap) {
    if (!this.callout.node()) return;

    let timeSlice = "Full Week Avg";
    if (state.selectedDay !== null) {
      const dayName = FULL_DAY_NAMES[state.selectedDay];
      timeSlice =
        state.selectedHour !== null
          ? `${dayName} ${String(state.selectedHour).padStart(2, "0")}:00`
          : `${dayName} (All Hours)`;
    }

    if (state.selectedZoneId !== null) {
      const feature = this.features.find(
        (f) => f.properties.zone_id === state.selectedZoneId
      );
      const zoneLabel = feature
        ? `${feature.properties.zone_name} (#${state.selectedZoneId})`
        : `Zone #${state.selectedZoneId}`;
      const stats = zoneStatsMap.get(state.selectedZoneId);
      const cfg = METRIC_CONFIG[state.activeMetric];
      const valStr = stats ? cfg.format(stats[state.activeMetric]) : "N/A";

      this.callout.classed("is-selected", true);
      this.callout.html(
        `Selected Zone: <strong>${zoneLabel}</strong> · ${timeSlice} (<strong>${valStr}</strong>)`
      );
    } else {
      this.callout.classed("is-selected", false);
      this.callout.html(
        `Time Window: <strong>${timeSlice}</strong> — Click any zone to filter Heatmap`
      );
    }
  }

  _showTooltip(event, props, stats) {
    const active = state.activeMetric;
    this.tooltip
      .classed("hidden", false)
      .html(`
        <div class="tooltip-title">${props.zone_name} (#${props.zone_id})</div>
        <div style="font-size:0.76rem; color:#94a3b8; margin-bottom:5px;">Borough: ${props.borough}</div>
        <div class="tooltip-row ${active === "pickups" ? "active-metric" : ""}">
          <span>Hourly Avg Pickups:</span>
          <span>${METRIC_CONFIG.pickups.format(stats.pickups)} / hr</span>
        </div>
        <div class="tooltip-row ${active === "earnings" ? "active-metric" : ""}">
          <span>Avg Earnings / Trip:</span>
          <span>${METRIC_CONFIG.earnings.format(stats.earnings)}</span>
        </div>
        <div class="tooltip-row ${active === "tip" ? "active-metric" : ""}">
          <span>Weighted Tip %:</span>
          <span>${METRIC_CONFIG.tip.format(stats.tip)}</span>
        </div>
      `);

    this._moveTooltip(event);
  }

  _moveTooltip(event) {
    const pad = 14;
    const tooltipNode = this.tooltip.node();
    const rect = tooltipNode.getBoundingClientRect();

    let left = event.clientX + pad;
    let top = event.clientY + pad;

    if (left + rect.width > window.innerWidth - 10) {
      left = event.clientX - rect.width - pad;
    }
    if (top + rect.height > window.innerHeight - 10) {
      top = event.clientY - rect.height - pad;
    }

    this.tooltip.style("left", `${left}px`).style("top", `${top}px`);
  }

  _hideTooltip() {
    this.tooltip.classed("hidden", true);
  }
}