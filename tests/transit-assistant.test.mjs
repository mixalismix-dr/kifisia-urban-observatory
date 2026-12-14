import assert from 'node:assert/strict';
import test from 'node:test';
import { transitIntent, findMetroStop } from '../src/transit-assistant.js';

test('Greek and English transit questions select the supported API query', () => {
  assert.deepEqual(transitIntent('Πού είναι το 721;'), { type: 'bus', line: '721' });
  assert.deepEqual(transitIntent('Where is bus 721?'), { type: 'bus', line: '721' });
  assert.deepEqual(transitIntent('Πότε φεύγει ο επόμενος συρμός από την Κηφισιά;'), { type: 'metro' });
  assert.deepEqual(transitIntent('next train from Kifissia'), { type: 'metro' });
  assert.deepEqual(transitIntent('What is the weather?'), { type: 'unknown' });
  const line = { stops: { kifissia: { name: 'Κηφισιά', name_en: 'Kifissia' } } };
  assert.equal(findMetroStop(line, 'από την Κηφισιά;'), line.stops.kifissia);
  assert.equal(findMetroStop(line, 'from Kifissia?'), line.stops.kifissia);
});
