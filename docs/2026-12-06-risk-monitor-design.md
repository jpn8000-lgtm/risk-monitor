# Global Risk Monitor — Design (Phase A)

## Intent
Real-time, highly visual monitoring of global disaster, conflict, food, economic, space-weather and humanitarian risk, for personal preparedness, investment/business decisions, and general situational awareness. Inspired by "Apocalypse Early Warning System" (real-time + glanceable).

## Approaches
- A. Static single HTML file fetching public CORS APIs in browser (CHOSEN for now)
- B. Always-on collector server + DB + notifications (later phase)
- C. Grafana (rejected: weak at map+event visuals)
Constraint: Claude artifacts block external fetch, so A is delivered as a local HTML file (optionally host on GitHub Pages).

## Design
- Dark command-center UI. Top: composite risk gauge (5 levels) + 6 domain meters.
- Center: world map (Leaflet, dark tiles) with colored/sized markers by severity.
- Right: event timeline feed, click → map flyTo.
- Bottom: TradingView widgets (S&P500, VIX, WTI, Gold, USDJPY, BTC) + indicators.
- Sources: USGS, GDACS, NASA EONET, ReliefWeb, GDELT, NOAA SWPC, Frankfurter, CoinGecko, World Bank.
- Refresh every 5 min, last-updated stamp, per-source status; formula visible.
- Each source fails independently.
## Non-goals (Phase A)
Push notifications, history storage.
