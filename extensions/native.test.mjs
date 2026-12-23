import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { temp, names } from "./engine.mjs";
test(
  "profils natifs en bac à sable",
  { skip: !process.env.FLASH_TEST },
  async () => {
    let root = temp();
    process.env.FLASHFORGE_MCP_HOME = root;
    const { native } = await import("./native.mjs");
    fs.writeFileSync(
      root + "/Orca-Flashforge.conf",
      '{"app":{"preset_folder":"default"}}\n# checksum',
    );
    for (let role of ["filament", "process"]) {
      let args = { role, name: "MCP Test " + role };
      assert.throws(() =>
        native({ ...args, action: "create", name: names[role] }, root),
      );
      assert.throws(() =>
        native({ ...args, action: "create", name: "../escape" }, root),
      );
      native({ ...args, action: "create" }, root);
      let values =
        role === "process"
          ? { initial_layer_print_height: "0.18" }
          : { filament_flow_ratio: ["0.98"] };
      let { backup } = native({ ...args, action: "update", values }, root);
      assert.equal(fs.readdirSync(backup).length, 2);
      assert.deepEqual(
        native({ ...args, action: "get" }, root)[Object.keys(values)[0]],
        Object.values(values)[0],
      );
    }
  },
);
test("profil utilisateur complet dans filament/base", async () => {
  const { native } = await import("./native.mjs");
  const root = temp();
  fs.writeFileSync(root + "/Orca-Flashforge.conf", '{"app":{"preset_folder":"default"}}');
  const dir = root + "/user/default/filament/base";
  fs.mkdirSync(dir, { recursive: true });
  const name = "Test PLA+";
  const entry = { name, from: "User", compatible_printers: [names.machine], filament_flow_ratio: ["1"] };
  fs.writeFileSync(dir + "/" + name + ".json", JSON.stringify(entry));
  const args = { role: "filament", name };
  assert.deepEqual(native({ ...args, action: "list" }, root), [name]);
  assert.deepEqual(native({ ...args, action: "get" }, root), entry);
  assert.throws(() => native({ ...args, action: "create" }, root));
  native({ ...args, action: "update", values: { filament_flow_ratio: ["0.98"] } }, root);
  assert.deepEqual(native({ ...args, action: "get" }, root).filament_flow_ratio, ["0.98"]);
  assert.ok(!fs.existsSync(dir + "/../" + name + ".json"));
});
