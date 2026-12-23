import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "./settings.mjs";
import { profile, names } from "./engine.mjs";
test("hauteur", () =>
  assert.throws(() =>
    validate({ layer_height: "0.2" }, { layer_height: 0.4 }),
  ));
test("héritage local C5P", { skip: !process.env.FLASH_TEST }, () =>
  assert.deepEqual(profile("filament", names.filament).filament_diameter, [
    "1.75",
  ]),
);
