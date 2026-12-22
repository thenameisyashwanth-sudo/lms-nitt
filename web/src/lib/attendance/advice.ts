/**
 * How many classes in a row bring attendance back to the limit, or how many can be
 * missed. Whole-number arithmetic, because 0.8 and friends are not exact in floating point.
 */
export function advice(held: number, attended: number, low: number): string {
  if (!held) return "No classes held yet";
  const margin = 100 * attended - low * held;
  if (margin < 0) {
    if (low >= 100) return "Attend every class";
    const need = Math.ceil(-margin / (100 - low));
    return `Attend the next ${need} ${need === 1 ? "class" : "classes"} to reach ${low}%`;
  }
  const spare = Math.floor(margin / low);
  return spare > 0 ? `You can miss ${spare} more and stay at ${low}%` : `Missing the next class takes you below ${low}%`;
}
