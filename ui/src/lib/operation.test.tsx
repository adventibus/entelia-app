// A retry after a lost answer sends the same operation id; only a success starts a new intent.
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { newRunId, useOperation } from "./operation";
import { ActionButton } from "../components/ActionButton";
import { actions } from "../store/actions";

afterEach(() => vi.unstubAllGlobals());

test("the id stays for retries and changes after success", async () => {
  const { result } = renderHook(() => useOperation());
  const first = result.current.op;
  const sent: string[] = [];
  await act(() => result.current.run(async (op) => (sent.push(op), undefined)));
  await act(() => result.current.run(async (op) => (sent.push(op), undefined)));
  await act(() => result.current.run(async (op) => (sent.push(op), "ok")));
  await act(() => result.current.run(async (op) => (sent.push(op), "ok")));
  expect(sent.slice(0, 3)).toEqual([first, first, first]);
  expect(sent[3]).not.toBe(first);
});

test("a button sends the same operation when the first answer was lost, and is disabled in flight", async () => {
  const bodies: { operation: string; signal: string }[] = [];
  let answer: (r: Response) => void = () => {};
  let calls = 0;
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    calls += 1;
    if (calls === 1) return Promise.reject(new TypeError("network error: the answer was lost"));
    return new Promise<Response>((resolve) => (answer = resolve));
  });
  render(<ActionButton act={(op) => actions.signal("r", "r/0.1", "CONT", undefined, op)}>Run Step Again</ActionButton>);
  const button = screen.getByRole("button", { name: "Run Step Again" });
  await act(async () => void fireEvent.click(button));
  await act(async () => void fireEvent.click(button));
  expect(button).toHaveProperty("disabled", true);
  fireEvent.click(button);
  expect(bodies).toHaveLength(2);
  await act(async () => answer(new Response(JSON.stringify({ queued: true }), { status: 200 })));
  expect(button).toHaveProperty("disabled", false);
  expect(bodies[0]!.operation).toBe(bodies[1]!.operation);
  expect(bodies[0]!.signal).toBe("CONT");
});

test("a run the person did not name gets an id from its agent", () => {
  expect(newRunId("quickstart:total")).toMatch(/^total-[a-z0-9]{8}$/);
  expect(newRunId("quickstart:total")).not.toBe(newRunId("quickstart:total"));
});
