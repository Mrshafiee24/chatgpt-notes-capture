"use strict";

// Pure function shared by capture code and Node tests.
function planSegments(totalHeight, boundaries, maxHeight, minFill = 0.35, protectedRanges = [], sectionStarts = []) {
  if (!Number.isFinite(totalHeight) || totalHeight < 0 || !Number.isInteger(maxHeight) || maxHeight < 1 || !Number.isFinite(minFill) || minFill < 0 || minFill > 1) throw new Error("Invalid segment dimensions");
  const total = Math.ceil(totalHeight);
  const ranges = protectedRanges.filter(r => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start).map(r => ({start:Math.max(0,Math.floor(r.start)),end:Math.min(total,Math.ceil(r.end))})).filter(r=>r.end>r.start);
  const safe = y => !ranges.some(r => r.start < y && y < r.end);
  const sections = [...new Set(sectionStarts.filter(Number.isFinite).map(Math.floor).filter(v=>v>0 && v<total && safe(v)))].sort((a,b)=>a-b);
  const stops = [...new Set([...boundaries,...ranges.flatMap(r=>[r.start,r.end]),total].filter(Number.isFinite).map(Math.round).filter(v => v > 0 && v <= total && safe(v)))].sort((a, b) => a - b);
  const segments = [];
  let start = 0;
  while (start < total) {
    const sectionEnd = sections.find(v=>v>start) ?? total;
    const limit = Math.min(sectionEnd, start + maxHeight);
    const eligible = stops.filter(v => v > start && v <= limit);
    const preferred = eligible.filter(v => v >= start + maxHeight * minFill);
    // Never cut a protected element merely to fill a page. An oversized element
    // with no reachable safe edge is split explicitly at the height limit.
    const end = limit === sectionEnd ? sectionEnd : (preferred.at(-1) ?? eligible.at(-1) ?? limit);
    segments.push({start, end, forced: !stops.includes(end) && end !== sectionEnd});
    start = end;
  }
  return segments;
}
// Compute the intersection of one output page and a viewport tile in CSS pixels.
function tileIntersection(plan, tileTop, viewportHeight) {
  const start = Math.max(plan.start,tileTop);
  const end = Math.min(plan.end,tileTop+viewportHeight);
  return end > start ? {sourceY:start-tileTop,destinationY:start-plan.start,height:end-start} : null;
}
if (typeof module !== "undefined") module.exports = {planSegments,tileIntersection};
