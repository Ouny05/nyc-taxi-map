import { state, updateState } from "./state.js";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FULL_DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];
const HOURS = d3.range(24);

// 红色系渐变插值（保留 0.08 起始亮度，使低值区与无数据灰底明显区分）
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

export class HeatmapView {
  constructor(containerSelector, rawData) {
    this.container = d3.select(containerSelector);
    this.rawData = rawData;
    this.tooltip = d3.select("#tooltip");
    this.callout = d3.select("#selection-callout");

    this.margin = { top: 44, right: 30, bottom: 72, left: 68 };
    this.cellWidth = 38;
    this.cellHeight = 40;
    this.width = this.cellWidth * 24;
    this.height = this.cellHeight * 7;

    this._initSvg();
    this.render();
  }

  _initSvg() {
    this.container.selectAll("*").remove();

    const totalWidth = this.width + this.margin.left + this.margin.right;
    const totalHeight = this.height + this.margin.top + this.margin.bottom;

    this.svg = this.container
      .append("svg")
      .attr("viewBox", `0 0 ${totalWidth} ${totalHeight}`)
      .style("width", "100%")
      .style("max-width", `${totalWidth}px`)
      .style("height", "auto");

    const defs = this.svg.append("defs");
    this.legendGradient = defs
      .append("linearGradient")
      .attr("id", "heatmap-reds-gradient")
      .attr("x1", "0%")
      .attr("x2", "100%")
      .attr("y1", "0%")
      .attr("y2", "0%");

    const stops = d3.range(0, 1.01, 0.1);
    this.legendGradient
      .selectAll("stop")
      .data(stops)
      .join("stop")
      .attr("offset", (d) => `${d * 100}%`)
      .attr("stop-color", (d) => redInterpolator(d));

    this.g = this.svg
      .append("g")
      .attr("transform", `translate(${this.margin.left},${this.margin.top})`);

    this.xScale = d3
      .scaleBand()
      .domain(HOURS)
      .range([0, this.width])
      .padding(0.06);

    this.yScale = d3
      .scaleBand()
      .domain(d3.range(7))
      .range([0, this.height])
      .padding(0.08);

    const xAxisGroup = this.g.append("g").attr("class", "x-axis");
    xAxisGroup
      .selectAll("text")
      .data(HOURS)
      .join("text")
      .attr("class", "hour-label")
      .attr("x", (h) => this.xScale(h) + this.xScale.bandwidth() / 2)
      .attr("y", -12)
      .attr("text-anchor", "middle")
      .text((h) => String(h).padStart(2, "0"));

    this.g
      .append("text")
      .attr("x", this.width / 2)
      .attr("y", -30)
      .attr("text-anchor", "middle")
      .style("font-size", "12px")
      .style("font-weight", "600")
      .style("fill", "#64748b")
      .text("Hour of Day (00:00 – 23:00)");

    const yAxisGroup = this.g.append("g").attr("class", "y-axis");
    this.dayLabels = yAxisGroup
      .selectAll("text")
      .data(d3.range(7))
      .join("text")
      .attr("class", "day-label")
      .attr("x", -12)
      .attr("y", (d) => this.yScale(d) + this.yScale.bandwidth() / 2)
      .attr("dy", "0.35em")
      .attr("text-anchor", "end")
      .text((d) => DAY_NAMES[d])
      .on("click", (_, dayIdx) => {
        const isSameRow = state.selectedDay === dayIdx && state.selectedHour === null;
        updateState({
          selectedDay: isSameRow ? null : dayIdx,
          selectedHour: null
        });
      });

    this.cellsGroup = this.g.append("g").attr("class", "cells-layer");
    this.highlightGroup = this.g
      .append("g")
      .attr("class", "selection-layer")
      .style("pointer-events", "none");

    this.legendGroup = this.svg
      .append("g")
      .attr(
        "transform",
        `translate(${this.margin.left}, ${this.margin.top + this.height + 24})`
      );

    this.legendWidth = 260;
    this.legendHeight = 12;

    this.legendTitle = this.legendGroup
      .append("text")
      .attr("x", 0)
      .attr("y", -6)
      .style("font-size", "12px")
      .style("font-weight", "600")
      .style("fill", "#334155");

    this.legendGroup
      .append("rect")
      .attr("width", this.legendWidth)
      .attr("height", this.legendHeight)
      .attr("rx", 3)
      .style("fill", "url(#heatmap-reds-gradient)")
      .style("stroke", "#cbd5e1");

    this.legendMinText = this.legendGroup
      .append("text")
      .attr("x", 0)
      .attr("y", this.legendHeight + 15)
      .style("font-size", "11px")
      .style("fill", "#475569");

    this.legendMidText = this.legendGroup
      .append("text")
      .attr("x", this.legendWidth / 2)
      .attr("y", this.legendHeight + 15)
      .attr("text-anchor", "middle")
      .style("font-size", "11px")
      .style("fill", "#475569");

    this.legendMaxText = this.legendGroup
      .append("text")
      .attr("x", this.legendWidth)
      .attr("y", this.legendHeight + 15)
      .attr("text-anchor", "end")
      .style("font-size", "11px")
      .style("fill", "#475569");
  }

  _aggregateMatrix() {
    let filtered = this.rawData;

    if (state.selectedZoneId !== null) {
      filtered = filtered.filter((d) => d.zone_id === state.selectedZoneId);
    } else if (state.selectedBorough !== "All") {
      filtered = filtered.filter((d) => d.borough === state.selectedBorough);
    }

    const grouped = d3.rollup(
      filtered,
      (rows) => {
        const avgPickups = d3.sum(rows, (r) => r.avg_pickups);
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
      (d) => d.day_of_week,
      (d) => d.hour
    );

    const matrix = [];
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) {
        const stats = grouped.get(day)?.get(hour) || {
          pickups: 0,
          earnings: 0,
          tip: 0,
          totalPickups: 0
        };
        matrix.push({
          day,
          hour,
          ...stats
        });
      }
    }
    return matrix;
  }

  render() {
    const matrix = this._aggregateMatrix();
    const metric = state.activeMetric;
    const cfg = METRIC_CONFIG[metric];

    const values = matrix.map((d) => d[metric]).filter((v) => v > 0);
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

    this.cellsGroup
      .selectAll("rect.heatmap-cell")
      .data(matrix, (d) => `${d.day}-${d.hour}`)
      .join("rect")
      .attr("class", "heatmap-cell")
      .attr("x", (d) => this.xScale(d.hour))
      .attr("y", (d) => this.yScale(d.day))
      .attr("width", this.xScale.bandwidth())
      .attr("height", this.yScale.bandwidth())
      .attr("rx", 4)
      .attr("fill", (d) => (d.totalPickups === 0 ? "#f1f5f9" : colorScale(d[metric])))
      .attr("opacity", (d) => {
        if (state.selectedDay === null) return 1;
        if (state.selectedHour !== null) {
          return d.day === state.selectedDay && d.hour === state.selectedHour ? 1 : 0.42;
        }
        return d.day === state.selectedDay ? 1 : 0.42;
      })
      .on("mouseenter", (event, d) => this._showTooltip(event, d))
      .on("mousemove", (event) => this._moveTooltip(event))
      .on("mouseleave", () => this._hideTooltip())
      .on("click", (_, d) => {
        const isSameCell =
          state.selectedDay === d.day && state.selectedHour === d.hour;
        updateState({
          selectedDay: isSameCell ? null : d.day,
          selectedHour: isSameCell ? null : d.hour
        });
      });

    this._updateSelectionHighlight(matrix);
  }

  _updateSelectionHighlight(matrix) {
    this.highlightGroup.selectAll("*").remove();

    this.dayLabels.classed("selected-day", (d) => state.selectedDay === d);

    const zoneRow =
      state.selectedZoneId !== null
        ? this.rawData.find((d) => d.zone_id === state.selectedZoneId)
        : null;

    const scopeLabel =
      state.selectedZoneId !== null
        ? `${zoneRow?.zone_name || "Zone"} (#${state.selectedZoneId})`
        : state.selectedBorough === "All"
        ? "Citywide"
        : state.selectedBorough;

    if (state.selectedDay === null) {
      this.callout.classed("is-selected", false);
      this.callout.html(
        `Scope: <strong>${scopeLabel}</strong> — Full Week Overview (All Hours)`
      );
      return;
    }

    this.callout.classed("is-selected", true);
    const fullDay = FULL_DAY_NAMES[state.selectedDay];
    const cfg = METRIC_CONFIG[state.activeMetric];

    if (state.selectedHour !== null) {
      const x = this.xScale(state.selectedHour);
      const y = this.yScale(state.selectedDay);
      const w = this.xScale.bandwidth();
      const h = this.yScale.bandwidth();

      this.highlightGroup
        .append("rect")
        .attr("x", x - 1.5)
        .attr("y", y - 1.5)
        .attr("width", w + 3)
        .attr("height", h + 3)
        .attr("rx", 5)
        .attr("fill", "none")
        .attr("stroke", "#ffffff")
        .attr("stroke-width", 4);

      this.highlightGroup
        .append("rect")
        .attr("x", x - 1.5)
        .attr("y", y - 1.5)
        .attr("width", w + 3)
        .attr("height", h + 3)
        .attr("rx", 5)
        .attr("fill", "none")
        .attr("stroke", "#1d4ed8")
        .attr("stroke-width", 2.5);

      const cellData = matrix.find(
        (m) => m.day === state.selectedDay && m.hour === state.selectedHour
      );
      const hourStr = `${String(state.selectedHour).padStart(2, "0")}:00`;
      const valStr = cellData ? cfg.format(cellData[state.activeMetric]) : "N/A";

      this.callout.html(
        `Selected: <strong>${scopeLabel} · ${fullDay} ${hourStr}</strong> (${cfg.label}: <strong>${valStr}</strong>)`
      );
    } else {
      const y = this.yScale(state.selectedDay);
      const h = this.yScale.bandwidth();

      this.highlightGroup
        .append("rect")
        .attr("x", -2)
        .attr("y", y - 2)
        .attr("width", this.width + 4)
        .attr("height", h + 4)
        .attr("rx", 6)
        .attr("fill", "none")
        .attr("stroke", "#1d4ed8")
        .attr("stroke-width", 2.5);

      this.callout.html(
        `Selected Weekday: <strong>${scopeLabel} · ${fullDay} (00:00 – 23:00)</strong>`
      );
    }
  }

  _showTooltip(event, d) {
    const active = state.activeMetric;
    const hourStart = String(d.hour).padStart(2, "0");
    const hourEnd = String((d.hour + 1) % 24).padStart(2, "0");

    this.tooltip
      .classed("hidden", false)
      .html(`
        <div class="tooltip-title">${FULL_DAY_NAMES[d.day]} · ${hourStart}:00 – ${hourEnd}:00</div>
        <div class="tooltip-row ${active === "pickups" ? "active-metric" : ""}">
          <span>Hourly Avg Pickups:</span>
          <span>${METRIC_CONFIG.pickups.format(d.pickups)} / hr</span>
        </div>
        <div class="tooltip-row ${active === "earnings" ? "active-metric" : ""}">
          <span>Avg Earnings / Trip:</span>
          <span>${METRIC_CONFIG.earnings.format(d.earnings)}</span>
        </div>
        <div class="tooltip-row ${active === "tip" ? "active-metric" : ""}">
          <span>Weighted Tip %:</span>
          <span>${METRIC_CONFIG.tip.format(d.tip)}</span>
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