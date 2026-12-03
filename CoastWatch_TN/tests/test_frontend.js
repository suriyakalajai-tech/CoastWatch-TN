const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
function loadGlobal(file, name) {
  const context = {};
  const source = fs.readFileSync(path.join(root, "app", "js", file), "utf8");
  vm.runInNewContext(source + "\nglobalThis." + name + " = " + name + ";", context, { filename: file });
  return context[name];
}

const AHP = loadGlobal("ahp.js", "AHP");
const ahp = AHP.compute(AHP.DEFAULT_MATRIX);
assert.equal(ahp.n, 4);
assert.ok(Math.abs(ahp.weights.reduce((a, b) => a + b, 0) - 1) < 1e-3);
assert.ok(ahp.consistent, "default AHP matrix should be consistent");
assert.throws(() => AHP.compute([[1, 2], [1, 1]]), /reciprocal/i);
assert.throws(() => AHP.compute([[1, 2, 3], [0.5, 1, 2]]), /square/i);

const TOPSIS = loadGlobal("topsis.js", "TOPSIS");
const matrix = [
  [20, 5000, 2, 1.2],
  [10, 3000, 1, 2.4],
  [40, 8000, 5, 0.8]
];
const ranking = TOPSIS.compute(matrix, [0.3, 0.3, 0.25, 0.15], [true, true, true, false]);
assert.equal(ranking.scores.length, 3);
assert.equal(ranking.ranking.length, 3);
assert.ok(ranking.scores.every(score => score >= 0 && score <= 1));
assert.throws(() => TOPSIS.compute([[1, 2], [3]], [0.5, 0.5], [true, false]), /numeric|matrix/i);

const comparison = fs.readFileSync(path.join(root, "app", "comparison.html"), "utf8");
assert.match(comparison, /CWMap\.init\("compareMapA"\)/);
assert.doesNotMatch(comparison, /CWMap\.svgMarkup/);
const scenario = fs.readFileSync(path.join(root, "app", "scenario.html"), "utf8");
assert.match(scenario, /CWMap\.showScenario\(level\)/);
assert.match(scenario, /result\.data/);
const topsisPage = fs.readFileSync(path.join(root, "app", "topsis.html"), "utf8");
assert.match(topsisPage, /CWData\.loadScenario\(1\.0\)/);
const map = fs.readFileSync(path.join(root, "app", "js", "map.js"), "utf8");
assert.match(map, /function syncLayers\(s\)/);
assert.match(map, /if\(s\.result\)syncLayers\(s\)/);

console.log("Frontend AHP, TOPSIS and scenario/map integration checks passed.");
