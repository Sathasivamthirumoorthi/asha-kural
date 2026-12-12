// Run: node --test "frontend/tests/*.test.mjs"
// The AI switch (Auto / Online / Offline): which engine fills the form.
import assert from "node:assert/strict";
import { test } from "node:test";
import { extractSection } from "../src/extract_client.js";
import { cloudFailed, isCloudDown, netMode, setNetMode, useCloud } from "../src/net_mode.js";

const ancFields = [{ key: "fits", type: "yes_no", voice_cues: ["fits"] }, { key: "fever", type: "yes_no", voice_cues: ["fever"] }];

async function withEnv({ online = true, fgOn = false, mode = "auto", serverOk = true }, fn) {
  const saved = { nav: Object.getOwnPropertyDescriptor(globalThis, "navigator"), ls: globalThis.localStorage, fetch: globalThis.fetch };
  const ls = new Map(fgOn ? [["asha-kural-fg-on", "1"]] : []);
  globalThis.localStorage = { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)) };
  Object.defineProperty(globalThis, "navigator", { value: { onLine: online }, configurable: true, writable: true });
  setNetMode(mode); // also clears Auto's rest from earlier tests
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (!serverOk) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, json: async () => ({ values: { fever: "yes" }, snippets: {}, needs_review: [], model: "server-llm" }) };
  };
  try {
    return await fn(calls);
  } finally {
    if (saved.nav) Object.defineProperty(globalThis, "navigator", saved.nav);
    else delete globalThis.navigator;
    globalThis.localStorage = saved.ls;
    globalThis.fetch = saved.fetch;
  }
}

test("default is Auto; unknown values fall back to Auto", () =>
  withEnv({}, async () => {
    localStorage.setItem("asha-kural-net-mode", "nonsense");
    assert.equal(netMode(), "auto");
  }));

test("Auto with internet: the server fills the gaps, as before", () =>
  withEnv({ mode: "auto" }, async (calls) => {
    const r = await extractSection("B", "no fits", ancFields, { templateId: "anc_home_visit" }).final;
    assert.deepEqual(calls, ["/api/extract"]);
    assert.equal(r.engine, "rules+llm");
  }));

test("Offline switch with internet: no server call, rules stay", () =>
  withEnv({ mode: "offline", online: true }, async (calls) => {
    const r = await extractSection("B", "no fits", ancFields, { templateId: "hbnc_home_visit" }).final;
    assert.equal(calls.length, 0);
    assert.equal(r.fallback, "offline");
    assert.deepEqual(r.values, { fits: "no", fever: null });
  }));

test("Online switch with no network: no server call (nothing to reach)", () =>
  withEnv({ mode: "online", online: false }, async (calls) => {
    await extractSection("B", "no fits", ancFields, { templateId: "hbnc_home_visit" }).final;
    assert.equal(calls.length, 0);
  }));

test("Auto: after a server failure the next section stays on the phone", () =>
  withEnv({ mode: "auto", serverOk: false }, async (calls) => {
    const first = await extractSection("B", "no fits", ancFields, { templateId: "hbnc_home_visit" }).final;
    assert.equal(first.fallback, "server 503");
    assert.equal(useCloud(), false);
    const second = await extractSection("B", "no fits", ancFields, { templateId: "hbnc_home_visit" }).final;
    assert.equal(calls.length, 1); // no second wait for the server
    assert.equal(second.fallback, "offline");
  }));

test("Online switch: no rest after a failure, the server is tried every time", () =>
  withEnv({ mode: "online", serverOk: false }, async (calls) => {
    await extractSection("B", "no fits", ancFields, { templateId: "hbnc_home_visit" }).final;
    await extractSection("B", "no fits", ancFields, { templateId: "hbnc_home_visit" }).final;
    assert.equal(calls.length, 2);
  }));

test("server fails on the pregnancy form with offline AI on: the phone's AI is tried, rules kept", () =>
  withEnv({ mode: "online", serverOk: false, fgOn: true }, async () => {
    const r = await extractSection("B", "no fits", ancFields, { templateId: "anc_home_visit" }).final;
    // In node the model cannot load, so the rules stay; the reason names both steps.
    assert.match(r.fallback, /^server 503; functiongemma/);
    assert.deepEqual(r.values, { fits: "no", fever: null });
  }));

test("only real outages start Auto's rest (not a bad request)", () =>
  withEnv({ mode: "auto" }, async () => {
    assert.equal(isCloudDown(new Error("server 400")), false);
    assert.equal(isCloudDown(new Error("server 429")), true);
    assert.equal(isCloudDown(Object.assign(new Error("x"), { name: "AbortError" })), true);
    cloudFailed(new Error("server 413"));
    assert.equal(useCloud(), true);
    cloudFailed(new Error("server 502"));
    assert.equal(useCloud(), false);
    setNetMode("auto");
    assert.equal(useCloud(), true);
  }));
