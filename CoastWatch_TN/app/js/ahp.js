/* Analytic Hierarchy Process (AHP) Calculator */
const AHP = (function () {
  const RI = { 1: 0, 2: 0, 3: 0.58, 4: 0.90, 5: 1.12, 6: 1.24, 7: 1.32, 8: 1.41, 9: 1.45, 10: 1.49 };

  function geometricMeanWeights(matrix) {
    const n = matrix.length;
    const geo = matrix.map(row => {
      const prod = row.reduce((a, b) => a * b, 1);
      return Math.pow(prod, 1 / n);
    });
    const total = geo.reduce((a, b) => a + b, 0);
    return geo.map(g => g / total);
  }

  function lambdaMax(matrix, weights) {
    const n = matrix.length;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < n; j++) s += matrix[i][j] * weights[j];
      sum += s / weights[i];
    }
    return sum / n;
  }

  function compute(matrix) {
    const n = matrix.length;
    if (n < 2) throw new Error("Need at least 2 criteria");
    // Validate reciprocal
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i === j && Math.abs(matrix[i][j] - 1) > 1e-6) {
          throw new Error("Diagonal must be 1");
        }
      }
    }
    const weights = geometricMeanWeights(matrix);
    const lmax = lambdaMax(matrix, weights);
    const ci = (lmax - n) / (n - 1);
    const ri = RI[n] || 1.49;
    const cr = ri === 0 ? 0 : ci / ri;
    return {
      weights: weights.map(w => Math.round(w * 10000) / 10000),
      lambdaMax: Math.round(lmax * 10000) / 10000,
      ci: Math.round(ci * 10000) / 10000,
      cr: Math.round(cr * 10000) / 10000,
      consistent: cr < 0.10,
      n
    };
  }

  // Default coastal vulnerability criteria
  const DEFAULT_CRITERIA = [
    "Elevation / Slope",
    "Population Density",
    "Infrastructure Density",
    "Land Use Sensitivity",
    "Shoreline Change Rate"
  ];

  // Reasonable default pairwise matrix (example)
  const DEFAULT_MATRIX = [
    [1,   3,   2,   2,   4],
    [1/3, 1,   1/2, 1/2, 2],
    [1/2, 2,   1,   1,   3],
    [1/2, 2,   1,   1,   3],
    [1/4, 1/2, 1/3, 1/3, 1]
  ];

  return { compute, DEFAULT_CRITERIA, DEFAULT_MATRIX, RI };
})();
