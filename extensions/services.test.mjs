import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { temp } from "./engine.mjs";
process.env.FLASHFORGE_MCP_HOME = temp();
const { records, device } = await import("./services.mjs");
test("mémoire et bobines", () => {
  for (let group of ["materials", "history"]) {
    records(group, { action: "save", id: "jade", data: { td: 5 } });
    assert.equal(records(group, { action: "export" }).jade.td, 5);
    assert.throws(() =>
      records(group, { action: "save", id: "../secret", data: {} }),
    );
  }
});
test("commandes inertes", async () =>
  assert.equal((await device({ action: "start" }, true)).sent, false));
test("MCP stdio", { timeout: 10000 }, async (t) => {
  let child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./server.mjs", import.meta.url))],
    { windowsHide: true },
  );
  t.after(() => child.stdin.end());
  let stream = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function rpc(method, params = {}) {
    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) + "\n",
    );
    return JSON.parse((await stream.next()).value).result;
  }
  assert.ok((await rpc("initialize")).capabilities.tools);
  let list = (await rpc("tools/list")).tools.map((t) => t.name);
  for (let name of [
    "profiles",
    "slice",
    "analyze",
    "pack",
    "info",
    "printer",
    "memory",
    "advise",
    "hueforge_create",
    "project_slice",
    "settings_get",
  ])
    assert.ok(list.includes("flash_" + name));
  assert.ok(
    (
      await rpc("tools/call", {
        name: "flash_memory",
        arguments: { action: "status" },
      })
    ).content,
  );
  assert.ok(
    (
      await rpc("tools/call", {
        name: "flash_hueforge_plan",
        arguments: { start: 4, swaps: [[8, 1]] },
      })
    ).content[0].text.includes("0.72"),
  );
});

test("LAN simulé, progression et erreurs", async (t) => {
  Object.assign(process.env, {
    FF_HOST: "localhost",
    FF_SERIAL: "test",
    FF_CODE: "test",
  });
  let printProgress = 50;
  t.mock.method(globalThis, "fetch", async () => ({
    json: async () => ({
      code: 0,
      detail: {
        nozzleTemps: [21, 22, 23, 24],
        printProgress,
        errorCode: printProgress === 100 ? 1 : 0,
      },
      gcodeList: ["cube.gcode"],
    }),
  }));
  assert.deepEqual(
    (await device({ action: "status" })).nozzleTemps,
    [21, 22, 23, 24],
  );
  assert.deepEqual(await device({ action: "files" }), ["cube.gcode"]);
  await device({ action: "events" });
  printProgress = 100;
  assert.deepEqual((await device({ action: "events" })).events, [
    "error",
    "finished",
  ]);
});
