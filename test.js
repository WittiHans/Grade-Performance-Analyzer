// Run with: node test.js
const assert = require('assert'), G = require('./grading.js');
const parts = [{ id: 'w', weight: 20 }, { id: 'p', weight: 60 }, { id: 'e', weight: 20 }];
const items = [['w', 85], ['p', 92], ['e', 80]].map(([partId, score]) => ({ partId, score, total: 100 }));
assert.strictEqual(G.compute(parts, items).initial, 88.2);
assert.strictEqual(G.compute(parts, items.slice(1)).initial, null);
for (const [ig, g] of [[0, 60], [4.68, 61], [65.34, 74], [69.99, 74], [70, 75], [71.18, 76], [98.32, 99], [99.5, 100]])
  assert.strictEqual(G.transmute(ig), g, `${ig}`);
assert.strictEqual(G.final([80, 85, 90], [1, 1, 1]), 85);
assert.strictEqual(G.final([80, null, 90], [1, 1, 1]), null);
console.log('All grading tests passed');
