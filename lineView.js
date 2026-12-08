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
      bottom: 65,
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
      .style("display", "none")
      .style("pointer-events", "none");

    // Hover comparison points and connector
    this.hoverDots = this.g
      .append("g")
      .attr("class", "line-hover-points")
      .style("pointer-events", "none");

    // Transparent overlay for mouse interaction
    // It captures mouse movement across the entire plotting area.
    this.overlay = this.g
      .append("rect")
      .attr("class", "line-hover-overlay")
      .attr("x", 0)
      .attr("y", 0)
      .attr("width", this.innerWidth)
      .attr("height", this.innerHeight)
      .style("fill", "transparent")
      .style("pointer-events", "all")
      .style("cursor", "crosshair");

    this.overlay
      .on("mousemove", (event) => this._handleHover(event))
      .on("mouseleave", () => this._hideHover());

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

    // X axis: show all 24 hours
    this.xAxis
      .call(
        d3.axisBottom(this.xScale)
          .tickValues(d3.range(24))
          .tickFormat(
            h => `${String(h).padStart(2, "0")}:00`
          )
      );

    // Rotate labels to avoid overlapping
    this.xAxis
      .selectAll(".tick text")
      .attr("transform", "rotate(-45)")
      .style("text-anchor", "end")
      .attr("dx", "-0.5em")
      .attr("dy", "0.25em");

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

    // Get mouse coordinates relative to the actual overlay element.
    const [mouseX] = d3.pointer(event, this.overlay.node());

    // Keep the mouse position inside the chart.
    const clampedX = Math.max(
      0,
      Math.min(this.innerWidth, mouseX)
    );

    // Find the nearest hour (0 to 23).
    const hour = Math.max(
      0,
      Math.min(
        23,
        Math.round(this.xScale.invert(clampedX))
      )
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

    // Update vertical crosshair
    this.crosshair
      .style("display", null)
      .attr("x1", x)
      .attr("x2", x)
      .attr("y1", 0)
      .attr("y2", this.innerHeight);

    // Clear previous hover elements
    this.hoverDots.selectAll("*").remove();

    const cfg = METRIC_CONFIG[state.activeMetric];

    const hasSelected =
      selected && Number.isFinite(selected.value);

    const hasWeekly =
      weekly && Number.isFinite(weekly.value);

    // Draw vertical comparison connector
    if (hasSelected && hasWeekly) {

      this.hoverDots
        .append("line")
        .attr("class", "line-difference")
        .attr("x1", x)
        .attr("x2", x)
        .attr("y1", this.yScale(selected.value))
        .attr("y2", this.yScale(weekly.value))
        .attr("stroke", "#64748b")
        .attr("stroke-width", 2.5)
        .attr("stroke-dasharray", "4,3");

    }

    // Selected weekday point (blue)
    if (hasSelected) {

      this.hoverDots
        .append("circle")
        .attr("class", "line-point selected-point")
        .attr("cx", x)
        .attr("cy", this.yScale(selected.value))
        .attr("r", 6)
        .attr("fill", "#2563eb")
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 2);

    }

    // Weekly average point (orange)
    if (hasWeekly) {

      this.hoverDots
        .append("circle")
        .attr("class", "line-point weekly-point")
        .attr("cx", x)
        .attr("cy", this.yScale(weekly.value))
        .attr("r", 6)
        .attr("fill", "#f97316")
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 2);

    }

    // Format values
    const selectedText = hasSelected
      ? cfg.format(selected.value)
      : "N/A";

    const weeklyText = hasWeekly
      ? cfg.format(weekly.value)
      : "N/A";

    const dayText =
      state.selectedDay === null
        ? "Not selected"
        : DAY_NAMES[state.selectedDay];

    // Calculate difference
    let differenceHTML = "";

    if (hasSelected && hasWeekly) {

      const difference = selected.value - weekly.value;

      const differenceLabel =
        difference > 0
          ? "Above weekly average"
          : difference < 0
            ? "Below weekly average"
            : "Equal to weekly average";

      const differenceValue =
        `${difference > 0 ? "+" : difference < 0 ? "-" : ""}${cfg.format(Math.abs(difference))}`;

      differenceHTML = `
        <div class="tooltip-row">
          <span>Difference:</span>
          <span>${differenceValue}</span>
        </div>
        <div class="tooltip-row">
          <span>${differenceLabel}</span>
        </div>
      `;
    }

    // Update tooltip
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

        ${differenceHTML}
      `);

    // Position tooltip near the mouse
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

  // =========================
  // Hide hover elements
  // =========================

  _hideHover() {

    this.crosshair.style("display", "none");

    this.hoverDots.selectAll("*").remove();

    this.tooltip.classed("hidden", true);

  }

}
