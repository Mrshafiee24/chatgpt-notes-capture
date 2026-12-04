"use strict";

// Pure function shared by capture code and Node tests.
function planSegments(totalHeight, boundaries, maxHeight, minFill = 0.35) {
  if (!Number.isFinite(totalHeight) || !Number.isFinite(maxHeight) || maxHeight < 1) throw new Error("Invalid segment dimensions");
  const total = Math.ceil(totalHeight);
  const stops = [...new Set(boundaries.filter(Number.isFinite).map(Math.round).filter(v => v > 0 && v <= total))].sort((a, b) => a - b);
  const segments = [];
  let start = 0;
  while (start < total) {
    const limit = Math.min(total, start + maxHeight);
    const eligible = stops.filter(v => v > start && v <= limit);
    const preferred = eligible.filter(v => v >= start + maxHeight * minFill);
    const end = preferred.at(-1) ?? (limit === total ? limit : (eligible.at(-1) ?? limit));
    segments.push({start, end, forced: !stops.includes(end) && end !== total});
    start = end;
  }
  return segments;
}
if (typeof module !== "undefined") module.exports = {planSegments};
