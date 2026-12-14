import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = 'https://transit.haroldpoi.dev';
const lineResponse = await fetch(`${base}/v2/lines/stasy%3AM1`);
assert.equal(lineResponse.ok, true, 'Athens Transit Line 1 request failed');
const line = await lineResponse.json();
assert.equal(line.line?.id, 'stasy:M1');
const stops = Object.values(line.stops);
const mapped = JSON.parse(readFileSync(new URL('../public/data/kifisia-metro-stations.geojson', import.meta.url))).features;
for (const feature of mapped) {
  const [lon, lat] = feature.geometry.coordinates;
  const nearest = Math.min(...stops.map((stop) => Math.hypot((stop.lon - lon) * 87800, (stop.lat - lat) * 111000)));
  assert.ok(nearest <= 150, `${feature.properties.name} is too far from the API station`);
}
const route = line.patterns.find((pattern) => pattern.stops?.length === 24 && pattern.stops[0] === 'stasy:κηφισια-metro');
assert.ok(route?.shape?.length > 24, 'Kifissia–Piraeus route shape is missing');
const stopResponse = await fetch(`${base}/v2/stops/${encodeURIComponent(route.stops[0])}`);
assert.equal(stopResponse.ok, true, 'Athens Transit station request failed');
const departures = await stopResponse.json();
assert.equal(departures.stop?.id, route.stops[0]);
assert.ok(Array.isArray(departures.arrivals));
console.log(`Athens Transit Line 1: ${mapped.length} mapped stations matched; Kifissia departures available (${departures.sources?.[0]?.state ?? 'unknown'} source).`);
