function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

export function bayesLabResult({
  prevalence = 1,
  sensitivity = 90,
  specificity = 90,
  population = 1000
} = {}) {
  const p = clamp(prevalence, 0.1, 100) / 100;
  const se = clamp(sensitivity, 0, 100) / 100;
  const sp = clamp(specificity, 0, 100) / 100;
  const total = Math.max(1, Number(population) || 1000);
  const diseased = total * p;
  const healthy = total - diseased;
  const truePositives = diseased * se;
  const falseNegatives = diseased - truePositives;
  const trueNegatives = healthy * sp;
  const falsePositives = healthy - trueNegatives;
  const positiveTests = truePositives + falsePositives;
  return {
    prevalence: p * 100,
    sensitivity: se * 100,
    specificity: sp * 100,
    population: total,
    truePositives,
    falseNegatives,
    falsePositives,
    trueNegatives,
    positiveTests,
    positivePredictiveValue: positiveTests > 0 ? (truePositives / positiveTests) * 100 : 0
  };
}

export function bayesPpvCurve({
  sensitivity = 90,
  specificity = 90,
  min = 0.5,
  max = 30,
  points = 60
} = {}) {
  const low = clamp(min, 0.1, 100);
  const high = clamp(max, low, 100);
  const count = Math.max(2, Math.floor(points));
  return Array.from({ length: count + 1 }, (_, index) => {
    const prevalence = low + ((high - low) * index) / count;
    return {
      prevalence,
      ppv: bayesLabResult({ prevalence, sensitivity, specificity }).positivePredictiveValue
    };
  });
}

export function supportsBayesLab(sources) {
  const text = (Array.isArray(sources) ? sources : [])
    .map((source) => String(source?.text || ""))
    .join(" ")
    .toLowerCase();
  return (
    text.includes("prevalence") &&
    text.includes("sensitivity") &&
    text.includes("specificity") &&
    (text.includes("bayes") || text.includes("posterior") || text.includes("positive predictive value"))
  );
}
