import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request } from "./messages.ts";
import { patientSave } from "./patience.ts";

const never = new Promise<never>(() => {});
const done = (photos = 0) => ({ ok: true, status: { saved: { w: { photos: Array(photos).fill({}) } } } });
const save = { kind: "save", ops: [], photos: { wordId: "w", images: ["a", "b"] } } as Extract<Request, { kind: "save" }>;

function background(answers: Partial<Record<Request["kind"], (req: Request) => unknown>>) {
  const asked: Request[] = [];
  const send = (async (req: Request) => (asked.push(req), answers[req.kind]!(req))) as <T>(req: Request) => Promise<T>;
  return { asked, send, of: (kind: string) => asked.filter((r) => r.kind === kind) };
}
const at = { back: async () => {}, pause: 10 };

test("a slow save is waited for, and asked about to keep it awake", async () => {
  const b = background({ save: () => new Promise((r) => setTimeout(() => r(done(2)), 60)), working: () => true });
  assert.equal((await patientSave(save, { ...at, send: b.send })).ok, true);
  assert.ok(b.of("working").length >= 2);
  assert.equal(b.of("finish").length, 0);
});

test("stopped halfway: only the photos that didn't arrive are sent again", async () => {
  let calls = 0;
  const b = background({ save: () => never, working: () => false, finish: () => done(calls++ ? 5 : 4) });
  await patientSave(save, { ...at, send: b.send, had: 3 });
  assert.deepEqual(b.of("finish").map((r) => (r as { photos?: { images: string[] } }).photos?.images), [undefined, ["b"]]);
});

test("stopped after everything arrived: nothing is sent twice", async () => {
  const b = background({ save: () => never, working: () => false, finish: () => done(2) });
  await patientSave(save, { ...at, send: b.send });
  assert.equal(b.of("finish").length, 1);
});

test("stopped while you sign in: waits until you are back on the page", async () => {
  let back = () => {};
  const b = background({ save: () => Promise.reject(new Error("gone")), working: () => false, finish: () => done(2) });
  const saved = patientSave(save, { send: b.send, pause: 10, back: () => new Promise((r) => (back = r)) });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(b.of("finish").length, 0);
  back();
  assert.equal((await saved).ok, true);
});

test("a problem is reported, not tried again", async () => {
  const b = background({ save: () => never, working: () => false, finish: () => ({ ok: false, error: "no sign-in", status: { saved: {} } }) });
  assert.equal((await patientSave(save, { ...at, send: b.send })).ok, false);
  assert.equal(b.of("finish").length, 1);
});
