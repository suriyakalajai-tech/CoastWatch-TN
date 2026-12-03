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
    if (!Array.isArray(matrix)) throw new Error("Provide a square pairwise comparison matrix.");
    const n = matrix.length;
    if (n < 2) throw new Error("Need at least 2 criteria");
    if (matrix.some(row => !Array.isArray(row) || row.length !== n)) throw new Error("Pairwise comparison matrix must be square.");
    // Saaty pairwise values must be positive, reciprocal and have a unit diagonal.
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const value=Number(matrix[i][j]);
        if (!Number.isFinite(value) || value < 1/9 || value > 9) throw new Error("Each comparison must be between 1/9 and 9.");
        if (i === j && Math.abs(value - 1) > 1e-6) throw new Error("Diagonal must be 1");
        if (i !== j && Math.abs(value * Number(matrix[j][i]) - 1) > 1e-5) throw new Error("Pairwise comparisons must be reciprocal.");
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

  // These four indicators intentionally match the TOPSIS decision matrix.
  const DEFAULT_CRITERIA = [
    "Affected Area (km²)",
    "Population Exposure",
    "Facilities at Risk",
    "Low Elevation (m)"
  ];

  // Reciprocal Saaty judgments; the fourth criterion is lower elevation (greater risk).
  const DEFAULT_MATRIX = [
    [1,   2,   3,   4],
    [1/2, 1,   2,   3],
    [1/3, 1/2, 1,   2],
    [1/4, 1/3, 1/2, 1]
  ];

  return { compute, DEFAULT_CRITERIA, DEFAULT_MATRIX, RI };
})();
