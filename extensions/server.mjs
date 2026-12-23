import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { settings } from "./settings.mjs";
import { project } from "./project.mjs";
import { hue } from "./hue.mjs";
import { scan, preview } from "./paths.mjs";
import { records, compare, device } from "./services.mjs";
import { native } from "./native.mjs";
const child = spawn(
  process.execPath,
  [fileURLToPath(new URL("../server.mjs", import.meta.url))],
  { stdio: ["pipe", "pipe", "inherit"], windowsHide: true },
);
let seq = 0,
  pending = new Map();
function rpc(method, params) {
  return new Promise((resolve, reject) => {
    let id = ++seq;
    pending.set(id, { resolve, reject });
    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method, params, id }) + "\n",
    );
  });
}
createInterface({ input: child.stdout }).on("line", (line) => {
  let { id, result, error } = JSON.parse(line),
    p = pending.get(id);
  pending.delete(id);
  if (p) error ? p.reject(Error(error.message)) : p.resolve(result);
});
child.on("exit", () => process.exit(process.stdin.readableEnded ? 0 : 1));
process.stdin.on("end", () => child.kill());
let tools = [],
  handlers = new Map();
function add(name, description, fields, handler) {
  let properties = {};
  for (let token of fields.split(" ")) {
    let [k, t = "string"] = token.split(":");
    properties[k] = t.includes("|")
      ? { type: "string", enum: t.split("|") }
      : t === "array"
        ? { type: t, items: {} }
        : { type: t };
  }
  tools.push({
    name: "flash_" + name,
    description,
    inputSchema: { type: "object", properties, additionalProperties: false },
  });
  handlers.set("flash_" + name, handler);
}
for (let op of [
  "catalogue",
  "list",
  "search",
  "get",
  "set",
  "validate",
  "diff",
  "load",
  "save",
  "verify",
])
  add(
    "settings_" + op,
    "Paramètres Flash Studio • " +
      op +
      ". values = modifications, current = surcharges, file = G-code pour verify.",
    "role:machine|process|filament name values:object current:object query id file",
    (a) => settings(op, a),
  );
for (let op of ["create", "read", "edit", "remove", "open", "slice"])
  add(
    "project_" + op,
    "Projet 3MF • " +
      op +
      ". file = entrée, source = objet STL/OBJ à ajouter, transform = matrice 3MF de 12 nombres, head = 1..4. Nouvelle sortie obligatoire si out fourni.",
    "file out source colors:array filaments:array settings:object objectSettings:object id:integer head:integer plate:integer part:integer transform:array",
    (a) => project(op, a),
  );
for (let op of ["parse", "plan", "preview", "create", "verify"])
  add(
    "hueforge_" + op,
    "HueForge • " +
      op +
      ". Texte FR/EN ou start et swaps [[couche,tête,Z optionnel]]. labels et colors par tête. file STL pour create, G-code pour verify.",
    "text start:integer swaps:array labels:array colors:array filaments:array height:number first:number file out transform:array settings:object",
    (a) => hue(op, a),
  );
add(
  "preview",
  "PNG des trajectoires de G-code. Première couche = 1.",
  "file layer:integer view:top|front|side|perspective filter:model|support|travel|prime colors:array",
  preview,
);
add(
  "paths",
  "Dépôts par couche et consommation calculée depuis le G-code",
  "file",
  (a) => scan(a.file),
);
for (let group of ["materials", "history"])
  add(
    group,
    group === "materials"
      ? "Bobines locales. data contient les propriétés de bobine et settings du profil."
      : "Mémoire complémentaire locale des résultats, préférences et calibrations.",
    "action:list|get|save|export|import|profile id data:object out",
    (a) => records(group, a),
  );
add(
  "optimize",
  "Tranche et compare des variantes de paramètres.",
  "file variants:array priceKg:number",
  (a) => compare(a),
);
add(
  "supports",
  "Compare supports normaux et arborescents par tranchage. Pour les surplombs utiliser flash_analyze.",
  "file interfaceHead:integer priceKg:number",
  (a) => compare(a, true),
);
add(
  "device",
  "Consultation LAN uniquement",
  "action:status|files|camera|events",
  (a) => device(a),
);
add(
  "device_command",
  "Simulation locale uniquement, aucun envoi",
  "action:upload|start|pause|resume|cancel|light",
  (a) => device(a, true),
);
add(
  "native_profile",
  "Gérer un profil utilisateur Flash Studio. Fermer le logiciel avant create/update. Sauvegarde avant update.",
  "action:list|get|create|update role:filament|process name base values:object",
  (a) => native(a),
);
async function handle(method, p) {
  if (method === "initialize" || method === "ping") return rpc(method, p);
  if (method === "tools/list") {
    let orig = await rpc(method, p);
    if (orig.tools.some((t) => handlers.has(t.name)))
      throw Error("Collision de noms upstream");
    return { tools: [...orig.tools, ...tools] };
  }
  if (method !== "tools/call") throw Error("Méthode inconnue");
  if (!handlers.has(p.name)) return rpc(method, p);
  try {
    let v = await handlers.get(p.name)(p.arguments || {});
    return v?.content
      ? v
      : { content: [{ type: "text", text: JSON.stringify(v) }] };
  } catch (e) {
    return { isError: true, content: [{ type: "text", text: e.message }] };
  }
}
createInterface({ input: process.stdin }).on("line", async (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
    if (msg.id === undefined) return;
    let result = await handle(msg.method, msg.params);
    console.log(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
  } catch (e) {
    console.log(
      JSON.stringify({
        jsonrpc: "2.0",
        id: msg?.id ?? null,
        error: { code: -32603, message: e.message },
      }),
    );
  }
});
