import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forecastPeriods, weatherKind } from '../src/weather-layer.js';

test('WMO weather codes select the matching 3D effect', () => {
  for (const [code, expected] of [[0, 'clear'], [1, 'clear'], [2, 'cloud'], [3, 'cloud'], [45, 'cloud'], [51, 'rain'], [63, 'rain'], [95, 'rain'], [71, 'snow'], [86, 'snow']]) {
    assert.equal(weatherKind(code), expected, `code ${code}`);
  }
});

test('forecast selects upcoming hours and daily highs and lows', () => {
  const data = {
    current: { time: '2026-12-10T11:15' },
    hourly: { time: ['2026-12-10T11:00', '2026-12-10T12:00'], weather_code: [0, 3], temperature_2m: [12, 14], precipitation_probability: [0, 20] },
    daily: { time: ['2026-12-10'], weather_code: [61], temperature_2m_max: [16], temperature_2m_min: [8], precipitation_probability_max: [70] },
  };
  assert.deepEqual(forecastPeriods(data, 'hourly'), [{ time: '2026-12-10T12:00', code: 3, temperature: 14, minimum: null, rain: 20 }]);
  assert.deepEqual(forecastPeriods(data, 'daily'), [{ time: '2026-12-10', code: 61, temperature: 16, minimum: 8, rain: 70 }]);
  data.hourly = { time: Array.from({ length: 10 }, (_, i) => `2026-12-10T${String(i + 11).padStart(2, '0')}:00`), weather_code: Array(10).fill(0), temperature_2m: Array(10).fill(12), precipitation_probability: Array(10).fill(0) };
  data.daily = { time: Array.from({ length: 6 }, (_, i) => `2026-12-${String(i + 10).padStart(2, '0')}`), weather_code: Array(6).fill(0), temperature_2m_max: Array(6).fill(16), temperature_2m_min: Array(6).fill(8), precipitation_probability_max: Array(6).fill(0) };
  assert.equal(forecastPeriods(data, 'hourly').length, 4);
  assert.equal(forecastPeriods(data, 'daily').length, 5);
});
