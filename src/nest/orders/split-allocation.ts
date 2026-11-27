export function allocateMinor(totalMinor: number, weights: readonly number[]): number[] {
  if (!Number.isInteger(totalMinor) || totalMinor < 0) {
    throw new RangeError("totalMinor must be a non-negative integer");
  }
  if (weights.some((weight) => !Number.isFinite(weight) || weight < 0)) {
    throw new RangeError("weights must be finite and non-negative");
  }
  if (weights.length === 0) return [];

  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const effectiveWeights = weightSum > 0 ? weights : weights.map(() => 1);
  const denominator = weightSum > 0 ? weightSum : effectiveWeights.length;
  const exact = effectiveWeights.map((weight) => (totalMinor * weight) / denominator);
  const allocated = exact.map((value) => Math.floor(value));

  const remainder = totalMinor - allocated.reduce((sum, value) => sum + value, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);

  for (let offset = 0; offset < remainder; offset += 1) {
    const target = byRemainder[offset % byRemainder.length];
    if (target) allocated[target.index] += 1;
  }
  return allocated;
}

export function splitEvenly(totalMinor: number, count: number): number[] {
  if (!Number.isInteger(count) || count < 1) throw new RangeError("count must be a positive integer");
  return allocateMinor(totalMinor, Array.from({ length: count }, () => 1));
}

export function splitByPercentages(totalMinor: number, percentages: readonly number[]): number[] {
  return allocateMinor(totalMinor, percentages);
}

export function validateCustomAmounts(totalMinor: number, amounts: readonly number[]): boolean {
  return amounts.every((amount) => Number.isInteger(amount) && amount >= 0)
    && amounts.reduce((sum, amount) => sum + amount, 0) === totalMinor;
}
