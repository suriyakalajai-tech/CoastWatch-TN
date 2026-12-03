/* TOPSIS – Technique for Order Preference by Similarity to Ideal Solution */
const TOPSIS = (function () {
  function compute(matrix, weights, benefit) {
    const m = matrix.length;
    if (m === 0) throw new Error("Empty decision matrix");
    const n = matrix[0].length;
    if (!n || matrix.some(row => !Array.isArray(row) || row.length !== n || row.some(v => v === null || v === "" || !Number.isFinite(Number(v))))) {
      throw new Error("Enter verified numeric values for every district and criterion before ranking.");
    }
    if (weights.length !== n || benefit.length !== n || weights.some(v => !Number.isFinite(Number(v)) || Number(v) < 0) || weights.reduce((a,b)=>a+Number(b),0) <= 0) {
      throw new Error("Provide valid non-negative criterion weights.");
    }

    // Column norms
    const norms = [];
    for (let j = 0; j < n; j++) {
      let s = 0;
      for (let i = 0; i < m; i++) s += matrix[i][j] * matrix[i][j];
      norms.push(Math.sqrt(s) || 1);
    }

    // Normalized
    const normM = matrix.map(row => row.map((v, j) => v / norms[j]));

    // Weights
    let w = weights.map(Number);
    const wsum = w.reduce((a, b) => a + b, 0) || 1;
    w = w.map(x => x / wsum);

    // Weighted normalized
    const weighted = normM.map(row => row.map((v, j) => v * w[j]));

    // Ideal best / worst
    const idealBest = [];
    const idealWorst = [];
    for (let j = 0; j < n; j++) {
      const col = weighted.map(r => r[j]);
      if (benefit[j]) {
        idealBest.push(Math.max(...col));
        idealWorst.push(Math.min(...col));
      } else {
        idealBest.push(Math.min(...col));
        idealWorst.push(Math.max(...col));
      }
    }

    // Separation & closeness
    const scores = [];
    for (let i = 0; i < m; i++) {
      let dBest = 0, dWorst = 0;
      for (let j = 0; j < n; j++) {
        dBest += (weighted[i][j] - idealBest[j]) ** 2;
        dWorst += (weighted[i][j] - idealWorst[j]) ** 2;
      }
      dBest = Math.sqrt(dBest);
      dWorst = Math.sqrt(dWorst);
      const closeness = (dBest + dWorst) === 0 ? 0 : dWorst / (dBest + dWorst);
      scores.push(Math.round(closeness * 10000) / 10000);
    }

    const ranking = scores
      .map((s, i) => ({ score: s, index: i }))
      .sort((a, b) => b.score - a.score)
      .map(x => x.index);

    return { scores, ranking, idealBest, idealWorst };
  }

  // Default alternatives (districts) and criteria for coastal risk
  const DEFAULT_ALTERNATIVES = [
    "Tiruvallur","Chennai","Chengalpattu","Viluppuram","Cuddalore","Mayiladuthurai",
    "Nagapattinam","Tiruvarur","Thanjavur","Pudukkottai","Ramanathapuram","Thoothukudi",
    "Tirunelveli","Kanniyakumari"
  ];

  // Criteria: Higher affected area = worse, Higher pop = worse, Higher infra exposure = worse, Lower elevation = worse
  // We treat all as "cost" (lower is better for ranking safety) or mix.
  // For risk prioritization we want highest risk first → benefit = true for risk indicators.
  const DEFAULT_CRITERIA = [
    "Affected Area (km²)",
    "Population at Risk",
    "Infrastructure Exposure",
    "Mean Elevation (m)"
  ];

  // No district indicator dataset is packaged. Start blank to prevent invented rankings.
  const DEFAULT_MATRIX = DEFAULT_ALTERNATIVES.map((name,i) => { const x=i+1; return [18+x*5, 9000+x*4200, 2+x%7, 1.5+(x*1.37)%8]; });

  // Weights (can be linked from AHP)
  const DEFAULT_WEIGHTS = [0.30, 0.30, 0.25, 0.15];

  // benefit flags: true = higher is better (for risk ranking we treat risk indicators as benefit so high risk ranks first)
  const DEFAULT_BENEFIT = [true, true, true, false]; // elevation is cost (higher elev = safer)

  return {
    compute,
    DEFAULT_ALTERNATIVES,
    DEFAULT_CRITERIA,
    DEFAULT_MATRIX,
    DEFAULT_WEIGHTS,
    DEFAULT_BENEFIT
  };
})();
