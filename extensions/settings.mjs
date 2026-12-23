import fs from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { profile, names, catalogue } from "./engine.mjs";
export const home = join(
  process.env.FLASHFORGE_MCP_HOME || join(homedir(), ".flashforge-mcp"),
  "extensions",
);
export function store(group, id, data) {
  if (!/^[\w-]{1,80}$/.test(id || "")) throw Error("Identifiant requis");
  let path = join(home, group, id + ".json");
  if (data !== undefined) {
    fs.mkdirSync(join(home, group), { recursive: true });
    fs.writeFileSync(path + ".tmp", JSON.stringify(data, null, 2));
    fs.renameSync(path + ".tmp", path);
  }
  return JSON.parse(fs.readFileSync(path));
}
export function validate(base, changes) {
  let result = {};
  for (let [k, v] of Object.entries(changes)) {
    if (
      !Object.hasOwn(base, k) ||
      /gcode|post_process|inherits|^type$|^from$|^name$|^__/.test(k)
    )
      throw Error("Clé inconnue ou protégée " + k);
    function check(x, b) {
      if (Array.isArray(b)) {
        if (!Array.isArray(x) || x.length !== b.length) throw Error(k);
        return x.map((a, i) => check(a, b[i]));
      }
      if (!["string", "number", "boolean"].includes(typeof x)) throw Error(k);
      if (
        k === "support_type" &&
        ![
          "normal(auto)",
          "normal(manual)",
          "tree(auto)",
          "tree(manual)",
        ].includes(x)
      )
        throw Error(k);
      let s = String(x),
        n = Number(s.replace(/%$/, ""));
      if (
        typeof b === "string" &&
        /^-?\d+(\.\d+)?%?$/.test(b) &&
        (!Number.isFinite(n) ||
          !s.trim() ||
          s.endsWith("%") !== String(b).endsWith("%"))
      )
        throw Error(k);
      if (
        (["layer_height", "initial_layer_print_height"].includes(k) &&
          (n < 0.08 || n > 0.28)) ||
        (k === "sparse_infill_density" && (n < 0 || n > 100)) ||
        (/^(enable_|.*_enable$)/.test(k) && !["0", "1"].includes(s))
      )
        throw Error(k);
      return s;
    }
    result[k] = check(v, base[k]);
  }
  return result;
}
export function settings(
  op,
  {
    role = "process",
    name = names[role],
    values = {},
    current = {},
    query = "",
    id,
    file,
  },
) {
  if (op === "catalogue") return catalogue(role, query);
  if (op === "load") return store("settings", id);
  let base = profile(role, name),
    effective = { ...base, ...validate(base, current) };
  if (op === "verify") {
    let text = fs.readFileSync(file, "utf8"),
      found = Object.fromEntries(
        [...text.matchAll(/^;\s*([\w]+)\s*=\s*(.+)$/gm)].map((m) => [
          m[1],
          m[2].trim(),
        ]),
      );
    return Object.entries(values).map(([key, want]) => ({
      key,
      want,
      actual: found[key],
      status: !(key in found)
        ? "absent"
        : String(want) === found[key]
          ? "conforme"
          : "différent",
    }));
  }
  if (op === "diff")
    return [...new Set([...Object.keys(current), ...Object.keys(values)])]
      .filter((k) => JSON.stringify(current[k]) !== JSON.stringify(values[k]))
      .map((key) => ({ key, before: current[key], after: values[key] }));
  if (["list", "search", "get"].includes(op))
    return Object.keys(effective)
      .filter((k) => k.includes(query.toLowerCase()))
      .map((key) =>
        op === "list"
          ? key
          : { key, default: base[key], value: effective[key], name },
      );
  let patch = validate(base, values);
  if (op === "save")
    return store("settings", id, {
      role,
      name,
      values: { ...current, ...patch },
    });
  return op === "validate"
    ? {
        patch,
        scope:
          "Types simples, dimensions des tableaux, hauteurs, remplissage et activation. Autres contraintes à vérifier par slicing.",
      }
    : { ...current, ...patch };
}
