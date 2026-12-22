import { describe, expect, it } from "vitest";
import { advice } from "./advice";

describe("attendance advice", () => {
  it.each([[20, 13, 75], [31, 21, 75], [10, 4, 80], [40, 29, 75]])("the promised number of classes is enough, and one fewer is not (%i held, %i attended)", (held, attended, low) => {
    const need = Number(/next (\d+)/.exec(advice(held, attended, low))![1]);
    expect((attended + need) / (held + need)).toBeGreaterThanOrEqual(low / 100);
    expect((attended + need - 1) / (held + need - 1)).toBeLessThan(low / 100);
  });
  it.each([[20, 18, 75], [30, 28, 75], [12, 12, 80]])("the classes it says can be missed really can (%i held, %i attended)", (held, attended, low) => {
    const spare = Number(/miss (\d+)/.exec(advice(held, attended, low))![1]);
    expect(attended / (held + spare)).toBeGreaterThanOrEqual(low / 100);
    expect(attended / (held + spare + 1)).toBeLessThan(low / 100);
  });
  it("handles the edges", () => {
    expect(advice(0, 0, 75)).toBe("No classes held yet");
    expect(advice(4, 3, 75)).toMatch(/Missing the next class/);
    expect(advice(4, 3, 100)).toBe("Attend every class");
  });
});
