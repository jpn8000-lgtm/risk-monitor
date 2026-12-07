# Global Risk Monitor Implementation Plan

**Goal:** Static browser dashboard (index.html + core.js + app.js + style.css) showing live global risk.
**Architecture:** core.js = pure parsers & scoring (UMD, tested with node:test). app.js = fetching, Leaflet map, feed, gauges. No build step; open index.html.
**Tech:** Leaflet 1.9.4 (cdnjs), CARTO dark tiles, TradingView embed widgets, node:test, Playwright (mocked network) for smoke test.
**Spec:** docs/2026-12-06-risk-monitor-design.md

## Global constraints
- Japanese UI. Refresh 5 min. Each source fails independently and shows status.
- GDELT: max 1 request / 6 s (queue).

## Review focus
- A source returns error/HTML/empty → its status turns red, others render.
- Event with missing coords → listed in feed, not on map.
- Untrusted text (titles) → escaped, never innerHTML raw.
- Duplicate events across refreshes → dedupe by id.
- Narrow screen (360px) → single column, no horizontal scroll.

### Task 1: core.js parsers + scoring (tests: test/core.test.js)
- parseUSGS, parseGDACS, parseEONET, parseReliefWeb, parseGDELTArticles, parseGDELTTimeline -> ratio, parseKp
- Event shape: {id, src, cat, title, lat, lon, time(ms), sev(0..1), url, place}
- scoreDomains(state) -> {disaster, conflict, food, economy, space, humanitarian}; composite(scores) -> {score, level, label}
- geocodeTitle(title) via country centroid table
### Task 2: index.html/style.css/app.js UI
- Gauge, domain meters, map, feed with filters, market widgets, source status, formula <details>
### Task 3: Smoke test with Playwright and mocked APIs (test/smoke.mjs), screenshot
