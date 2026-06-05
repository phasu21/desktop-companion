import { describe, expect, it } from "vitest";
import { FakeClock, FakeInputObserver, FakeRenderer } from "../../src/agent/foundation/fakes";

describe("foundation fakes", () => {
  it("FakeClock advances", () => {
    const c = new FakeClock(100);
    c.advance(50);
    expect(c.now()).toBe(150);
  });

  it("FakeInputObserver delivers resume callbacks", () => {
    const io = new FakeInputObserver();
    let fired = 0;
    io.onActivityResume(() => (fired += 1));
    io.emitResume();
    expect(fired).toBe(1);
  });

  it("FakeRenderer records bubble text", () => {
    const r = new FakeRenderer();
    r.showBubble("hi", { label: "ok", onInvoke: () => {} });
    expect(r.bubble?.text).toBe("hi");
  });
});
