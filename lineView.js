
import { state } from "./state.js";

const DAY_NAMES = [
  "Monday", "Tuesday", "Wednesday", "Thursday",
  "Friday", "Saturday", "Sunday"
];

const METRIC_CONFIG = {
  pickups: {
    label: "Hourly Average Pickups",
    unit: "trips/hr",
    format: v => d3.format(",.1f")(v)
  },

  earnings: {
    label: "Average Earnings per Trip",
    unit: "$ / trip",
    format: v => `$${d3.format(",.2f")(v)}`
  },

  tip: {
    label: "Weighted Tip Percentage",
    unit: "%",
    format: v => `${d3.format(".1f")(v)}%`
  }
};

export class LineView {

  constructor(containerSelector, rawData) {

    this.container = d3.select(containerSelector);
    this.rawData = rawData;

    this.tooltip = d3.select("#tooltip");
    this.callout = d3.select("#line-selection-callout");

    this.width = 900;
    this.height = 350;

    this.margin = {
      top: 35,
      right: 115,
      bottom: 55,
      left: 75
    };

    this.innerWidth =
      this.width - this.margin.left - this.margin.right;

    this.innerHeight =
      this.height - this.margin.top - this.margin.bottom;

    this._initSvg();
    this.render();
  }

  // =========================
  // Initialize SVG
  // =========================

  _initSvg() {

    this.container.selectAll("*").remove();

    this.svg = this.container
      .append("svg")
      .attr("class", "line-chart")
      .attr("viewBox", `0 0 ${this.width} ${this.height}`)
      .attr("preserveAspectRatio", "xMidYMid meet");

    this.g = this.svg
      .append("g")
      .attr(
        "transform",
        `translate(${this.margin.left},${this.margin.top})`
      );

    this.xScale = d3.scaleLinear()
      .domain([0, 23])
      .range([0, this.innerWidth]);

    this.yScale = d3.scaleLinear()
      .range([this.innerHeight, 0]);

    // X axis
    this.xAxis = this.g
      .append("g")
      .attr("class", "line-axis")
      .attr("transform", `translate(0,${this.innerHeight})`);

    // Y axis
    this.yAxis = this.g
      .append("g")
      .attr("class", "line-axis");

    // Grid
    this.gridGroup = this.g
      .append("g")
      .attr("class", "line-grid");

    // Selected hour marker
    this.selectionGroup = this.g
      .append("g")
      .attr("class", "line-selection-layer");

    // Weekly average line
    this.weeklyPath = this.g
      .append("path")
      .attr("class", "line-series weekly-average");

    // Selected day line
    this.dayPath = this.g
      .append("path")
      .attr("class", "line-series selected-day");

    // End labels
    this.labelGroup = this.g
      .append("g");

    // Hover crosshair
    this.crosshair = this.g
      .append("line")
      .attr("class", "line-crosshair")
      .style("display", "none");

    // Transparent overlay for mouse interaction
    this.overlay = this.g
      .append("rect")
      .attr("class", "line-hover-overlay")
      .attr("width", this.innerWidth)
      .attr("height", this.innerHeight);

    this.overlay
      .on("mousemove", (event) => this._handleHover(event))
      .on("mouseleave", () => this._hideHover());

    this.hoverDots = this.g.append("g");

    // Axis titles
    this.svg.append("text")
      .attr("x", this.margin.left + this.innerWidth / 2)
      .attr("y", this.height - 8)
      .attr("text-anchor", "middle")
      .style("font-size", "12px")
      .style("fill", "#475569")
      .text("Hour of Day");

    this.svg.append("text")
      .attr("transform", "rotate(-90)")
      .attr("x", -(this.margin.top + this.innerHeight / 2))
      .attr("y", 18)
      .attr("text-anchor", "middle")
      .style("font-size", "12px")
      .style("fill", "#475569")
      .text("Selected Metric");
  }

  // =========================
  // Filter data by zone/borough
  // =========================

  _getFilteredData() {

    let filtered = this.rawData;

    if (state.selectedZoneId !== null) {

      filtered = filtered.filter(
        d => d.zone_id === state.selectedZoneId
      );

    } else if (state.selectedBorough !== "All") {

      filtered = filtered.filter(
        d => d.borough === state.selectedBorough
      );

    }

    return filtered;
  }

  // =========================
  // Calculate metric
  // =========================

  _calculateMetric(rows, metric) {

    if (!rows.length) return null;

    if (metric === "pickups") {

      return d3.sum(rows, d => d.avg_pickups);

    }

    if (metric === "earnings") {

      const trips = d3.sum(rows, d => d.total_pickups);
      const payment = d3.sum(rows, d => d.total_payment);

      return trips > 0 ? payment / trips : null;

    }

    if (metric === "tip") {

      const fare = d3.sum(rows, d => d.cc_fare_amount);
      const tip = d3.sum(rows, d => d.cc_tip_amount);

      return fare > 0 ? (tip / fare) * 100 : null;

    }

    return null;
  }

  // =========================
  // Build 24-hour profiles
  // =========================

  _buildProfiles() {

    const filtered = this._getFilteredData();
    const metric = state.activeMetric;

    const grouped = d3.group(
      filtered,
      d => d.day_of_week,
      d => d.hour
    );

    const weeklyData = [];
    const selectedDayData = [];

    for (let hour = 0; hour < 24; hour++) {

      const dailyValues = [];

      for (let day = 0; day < 7; day++) {

        const rows =
          grouped.get(day)?.get(hour) || [];

        const value = this._calculateMetric(rows, metric);

        if (value !== null && Number.isFinite(value)) {
          dailyValues.push(value);
        }

        if (
          state.selectedDay !== null &&
          day === state.selectedDay
        ) {

          selectedDayData.push({
            hour,
            value
          });

        }
      }

      weeklyData.push({
        hour,
        value: dailyValues.length
          ? d3.mean(dailyValues)
          : null
      });

    }

    return {
      weeklyData,
      selectedDayData
    };
  }

  // =========================
  // Main render
  // =========================

  render() {

    const metric = state.activeMetric;
    const cfg = METRIC_CONFIG[metric];

    const {
      weeklyData,
      selectedDayData
    } = this._buildProfiles();

    const allValues = [
      ...weeklyData,
      ...selectedDayData
    ]
      .map(d => d.value)
      .filter(v => Number.isFinite(v));

    const maxValue = d3.max(allValues) || 1;

    this.yScale
      .domain([0, maxValue * 1.15])
      .nice();

    // Axes
    this.xAxis
      .call(
        d3.axisBottom(this.xScale)
          .tickValues([0, 3, 6, 9, 12, 15, 18, 21, 23])
          .tickFormat(h => `${String(h).padStart(2, "0")}:00`)
      );

    this.yAxis
      .call(
        d3.axisLeft(this.yScale)
          .ticks(5)
          .tickFormat(cfg.format)
      );

    // Grid lines
    this.gridGroup
      .call(
        d3.axisLeft(this.yScale)
          .ticks(5)
          .tickSize(-this.innerWidth)
          .tickFormat("")
      );

    // Line generator
    const lineGenerator = d3.line()
      .defined(d => Number.isFinite(d.value))
      .x(d => this.xScale(d.hour))
      .y(d => this.yScale(d.value))
      .curve(d3.curveMonotoneX);

    // Weekly baseline
    this.weeklyPath
      .datum(weeklyData)
      .attr("d", lineGenerator);

    // Selected weekday
    this.dayPath
      .datum(selectedDayData)
      .attr("d", lineGenerator);

    // Update labels
    this.labelGroup.selectAll("*").remove();

    this._addEndLabel(
      weeklyData,
      "weekly-average",
      "Weekly Average"
    );

    if (state.selectedDay !== null) {

      this._addEndLabel(
        selectedDayData,
        "selected-day",
        DAY_NAMES[state.selectedDay]
      );

    }

    // Selected hour marker
    this.selectionGroup.selectAll("*").remove();

    if (state.selectedHour !== null) {

      const x = this.xScale(state.selectedHour);

      this.selectionGroup
        .append("line")
        .attr("class", "line-selected-hour")
        .attr("x1", x)
        .attr("x2", x)
        .attr("y1", 0)
        .attr("y2", this.innerHeight);

    }

    // Legend
    this._renderLegend(cfg);

    // Callout
    const scope =
      state.selectedZoneId !== null
        ? `Zone #${state.selectedZoneId}`
        : state.selectedBorough;

    const dayText =
      state.selectedDay === null
        ? "No weekday selected"
        : DAY_NAMES[state.selectedDay];

    this.callout
      .classed("is-selected", state.selectedDay !== null)
      .text(
        state.selectedDay === null
          ? `${scope} · Weekly Average Baseline`
          : `${scope} · ${dayText} vs. Weekly Average`
      );

    // Refresh hover state
    this._hideHover();
  }

  // =========================
  // Direct end labels
  // =========================

  _addEndLabel(data, className, label) {

    const valid = data.filter(
      d => Number.isFinite(d.value)
    );

    if (!valid.length) return;

    const last = valid[valid.length - 1];

    this.labelGroup
      .append("text")
      .attr("class", `line-end-label ${className}`)
      .attr("x", this.xScale(last.hour) + 8)
      .attr("y", this.yScale(last.value) + 4)
      .text(label);
  }

  // =========================
  // Legend
  // =========================

  _renderLegend(cfg) {

    const legend = this.container
      .selectAll(".line-legend")
      .data([null])
      .join("div")
      .attr("class", "line-legend");

    legend.html(`
      <div class="line-legend-item">
        <span class="line-legend-swatch selected-day"></span>
        <span>Selected Weekday</span>
      </div>

      <div class="line-legend-item">
        <span class="line-legend-swatch weekly-average"></span>
        <span>Weekly Average Baseline</span>
      </div>

      <div class="line-legend-item">
        <span>${cfg.label} (${cfg.unit})</span>
      </div>
    `);
  }

  // =========================
  // Hover interaction
  // =========================

  _handleHover(event) {

    const [mouseX] = d3.pointer(event, this.g);

    const hour = Math.max(
      0,
      Math.min(23, Math.round(this.xScale.invert(mouseX)))
    );

    const {
      weeklyData,
      selectedDayData
    } = this._buildProfiles();

    const weekly = weeklyData[hour];
    const selected = selectedDayData.find(
      d => d.hour === hour
    );

    const x = this.xScale(hour);

    this.crosshair
      .style("display", null)
      .attr("x1", x)
      .attr("x2", x)
      .attr("y1", 0)
      .attr("y2", this.innerHeight);

    this.hoverDots.selectAll("*").remove();

    const cfg = METRIC_CONFIG[state.activeMetric];

    if (selected && Number.isFinite(selected.value)) {

      this.hoverDots
        .append("circle")
        .attr("class", "line-point")
        .attr("cx", x)
        .attr("cy", this.yScale(selected.value))
        .attr("r", 5)
        .attr("fill", "#2563eb");

    }

    if (weekly && Number.isFinite(weekly.value)) {

      this.hoverDots
        .append("circle")
        .attr("class", "line-point")
        .attr("cx", x)
        .attr("cy", this.yScale(weekly.value))
        .attr("r", 5)
        .attr("fill", "#f97316");

    }

    const selectedText =
      selected && Number.isFinite(selected.value)
        ? cfg.format(selected.value)
        : "N/A";

    const weeklyText =
      weekly && Number.isFinite(weekly.value)
        ? cfg.format(weekly.value)
        : "N/A";

    const dayText =
      state.selectedDay === null
        ? "Not selected"
        : DAY_NAMES[state.selectedDay];

    this.tooltip
      .classed("hidden", false)
      .html(`
        <div class="tooltip-title">
          ${String(hour).padStart(2, "0")}:00 – ${String((hour + 1) % 24).padStart(2, "0")}:00
        </div>

        <div class="tooltip-row">
          <span>${dayText}:</span>
          <span>${selectedText}</span>
        </div>

        <div class="tooltip-row">
          <span>Weekly Average:</span>
          <span>${weeklyText}</span>
        </div>
      `);

    const tooltipNode = this.tooltip.node();
    const rect = tooltipNode.getBoundingClientRect();

    let left = event.clientX + 14;
    let top = event.clientY + 14;

    if (left + rect.width > window.innerWidth - 10) {
      left = event.clientX - rect.width - 14;
    }

    if (top + rect.height > window.innerHeight - 10) {
      top = event.clientY - rect.height - 14;
    }

    this.tooltip
      .style("left", `${left}px`)
      .style("top", `${top}px`);
  }

  _hideHover() {

    this.crosshair.style("display", "none");

    this.hoverDots.selectAll("*").remove();

    this.tooltip.classed("hidden", true);

  }

}
