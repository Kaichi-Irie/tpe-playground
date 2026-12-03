import { expect, it } from "vitest";
import { createStrumState, endStrum, startStrum, stepStrum, type StrumDot, type StrumState } from "./labStrum";

const dots: readonly StrumDot[] = [{ id: 1, x: 0, y: 0 }, { id: 2, x: 8, y: 0 }];
const step = (state: StrumState, x: number) => stepStrum(state, 7, { x, y: 0 }, dots, 5);

const start = (pointerId = 7) => startStrum(createStrumState(), pointerId);

it("ignores inactive state and pointers other than the one that started the drag", () => {
  const inactive = createStrumState();
  expect(step(inactive, 0)).toEqual({ state: inactive, triggeredId: null });
  const active = start(8);
  expect(step(active, 0)).toEqual({ state: active, triggeredId: null });
  expect(startStrum(active, 7)).toBe(active);
  expect(endStrum(active, 7)).toBe(active);
});

it("chooses the nearest hit when dots overlap", () => {
  expect(step(start(), 5).triggeredId).toBe(2);
});

it("suppresses stationary holds and jitter on the same dot", () => {
  const { state } = step(start(), 0);
  expect(step(state, 0)).toEqual({ state, triggeredId: null });
  expect(step(state, 1)).toEqual({ state, triggeredId: null });
});

it("triggers A, B, A when sweeping between the two dots", () => {
  const a = step(start(), 0);
  const b = step(a.state, 5);
  const back = step(b.state, 0);
  expect([a.triggeredId, b.triggeredId, back.triggeredId]).toEqual([1, 2, 1]);
});

it("holds the last dot inside the hysteresis band and rearms after leaving it", () => {
  const hit = step(start(), -5);
  expect(hit.triggeredId).toBe(1);
  const edge = step(hit.state, -6.7);
  expect(edge).toEqual({ state: hit.state, triggeredId: null });
  expect(step(edge.state, -5).triggeredId).toBeNull();
  const outside = step(edge.state, -6.8);
  expect(outside.triggeredId).toBeNull();
  expect(outside.state.lastTriggeredId).toBeNull();
  expect(step(outside.state, -5).triggeredId).toBe(1);
});

it("clears the last hit if its dot disappears", () => {
  const hit = step(start(), 0);
  const missing = stepStrum(hit.state, 7, { x: 0, y: 0 }, [], 5);
  expect(missing.state.lastTriggeredId).toBeNull();
  expect(step(missing.state, 0).triggeredId).toBe(1);
});

it("resets the pointer and last hit on matching end", () => {
  const hit = step(start(), 0);
  expect(hit.state.lastTriggeredId).toBe(1);
  expect(endStrum(hit.state, 8)).toBe(hit.state);
  const ended = endStrum(hit.state, 7);
  expect(ended).toEqual(createStrumState());
  expect(step(ended, 0).triggeredId).toBeNull();
  expect(step(start(), 0).triggeredId).toBe(1);
});
