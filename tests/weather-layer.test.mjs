import assert from 'node:assert/strict';
import { test } from 'node:test';
import { weatherKind } from '../src/weather-layer.js';

test('WMO weather codes select the matching 3D effect', () => {
  for (const [code, expected] of [[0, 'clear'], [1, 'clear'], [2, 'cloud'], [3, 'cloud'], [45, 'cloud'], [51, 'rain'], [63, 'rain'], [95, 'rain'], [71, 'snow'], [86, 'snow']]) {
    assert.equal(weatherKind(code), expected, `code ${code}`);
  }
});
