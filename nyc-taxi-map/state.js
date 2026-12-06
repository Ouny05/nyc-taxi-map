// Centralized selection state shared across Heatmap, Zone Map, and 24-Hour Shift Profile
const initialState = {
  activeMetric: "pickups", // "pickups" | "earnings" | "tip"
  selectedBorough: "All",  // "All" | "Manhattan" | "Brooklyn" | "Queens" | "Bronx" | "Staten Island"
  selectedDay: null,       // null | 0..6 (Mon..Sun)
  selectedHour: null,      // null | 0..23
  selectedZoneId: null     // null | integer zone_id
};

export const state = { ...initialState };

const listeners = new Set();

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateState(patch) {
  Object.assign(state, patch);
  listeners.forEach((fn) => fn(state));
}

export function resetSelection() {
  updateState({
    selectedBorough: "All",
    selectedDay: null,
    selectedHour: null,
    selectedZoneId: null
  });
}