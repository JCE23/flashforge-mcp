import fs from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { names, profile } from "./engine.mjs";
import { validate, home } from "./settings.mjs";
export function native(
  { action, role, name, base, values = {} },
  root = join(process.env.APPDATA, "Orca-Flashforge"),
) {
  if (!["filament", "process"].includes(role)) throw Error("Rôle invalide");
  let raw = fs
    .readFileSync(join(root, "Orca-Flashforge.conf"), "utf8")
    .replace(/^\uFEFF/, "");
  let { app } = JSON.parse(raw.slice(0, raw.lastIndexOf("}") + 1));
  if (app.preset_folder === "") app.preset_folder = "default";
  if (!/^[a-zA-Z0-9_-]+$/.test(app.preset_folder || ""))
    throw Error("Compte local non identifié");
  let dir = join(root, "user", app.preset_folder, role);
  for (let d of [
    root,
    join(root, "user"),
    join(root, "user", app.preset_folder),
    dir,
  ])
    if (fs.existsSync(d) && fs.lstatSync(d).isSymbolicLink())
      throw Error("Lien refusé");
  const folders = role === "filament" ? [dir, join(dir, "base")] : [dir];
  const files = [];
  for (const folder of folders) {
    if (!fs.existsSync(folder)) continue;
    if (fs.lstatSync(folder).isSymbolicLink()) throw Error("Lien refusé");
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".json"))
        files.push({ folder, name: entry.name.slice(0, -5) });
    }
  }
  if (action === "list") return files.map((f) => f.name);
  if (
    typeof name !== "string" ||
    !/^[\p{L}0-9][\p{L}\d _@+().-]{0,99}$/u.test(name) ||
    /[. ]$/.test(name) ||
    !name
  )
    throw Error("Nom de profil invalide");
  const matches = files.filter((f) => f.name.toLowerCase() === name.toLowerCase());
  if (matches.length > 1) throw Error("Profil ambigu dans plusieurs dossiers");
  if (matches.length) dir = matches[0].folder;
  let file = join(dir, name + ".json"),
    info = join(dir, name + ".info");
  for (let f of [file, info])
    if (fs.existsSync(f) && !fs.lstatSync(f).isFile())
      throw Error("Fichier invalide");
  let old = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : null;
  if (action === "get") return old;
  if (
    !["create", "update"].includes(action) ||
    (action === "create" && (old || fs.existsSync(info))) ||
    (action === "update" && (!old || old.from !== "User" || old.name !== name))
  )
    throw Error("Création ou mise à jour incompatible");
  if (String(app.sync_user_preset) === "true")
    throw Error("Synchronisation distante active");
  base = old?.inherits || base || names[role];
  let parent = old && !old.inherits ? old : profile(role, base);
  if (!old) {
    let exists = false;
    try {
      profile(role, name);
      exists = true;
    } catch {}
    if (exists) throw Error("Profil système protégé");
  }
  if (!parent.compatible_printers?.includes(names.machine))
    throw Error("Parent incompatible C5P");
  let preset = {
    ...(old || {
      from: "User",
      inherits: base,
      name,
      version: parent.version || "2.4.0.10",
    }),
    ...validate(parent, values),
  };
  if (role === "process") preset.print_settings_id = name;
  else {
    preset.filament_settings_id = [name];
    preset.filament_id ??= parent.filament_id;
  }
  fs.mkdirSync(dir, { recursive: true });
  let backup = null,
    infoText =
      "sync_info = \nuser_id = \nsetting_id = " +
      randomUUID() +
      "\nbase_id = \nupdated_time = " +
      Date.now() +
      "\n";
  if (old) {
    backup = join(home, "backups", randomUUID());
    fs.mkdirSync(backup, { recursive: true });
    fs.copyFileSync(file, join(backup, name + ".json"));
    if (fs.existsSync(info)) {
      fs.copyFileSync(info, join(backup, name + ".info"));
      infoText = fs
        .readFileSync(info, "utf8")
        .replace(/^updated_time\s*=.*$/m, "updated_time = " + Date.now());
    }
  }
  let staging = file + "." + randomUUID() + ".tmp";
  fs.writeFileSync(staging, JSON.stringify(preset, null, 4), { flag: "wx" });
  if (old) fs.renameSync(staging, file);
  else {
    fs.copyFileSync(staging, file, fs.constants.COPYFILE_EXCL);
    fs.unlinkSync(staging);
  }
  try {
    fs.writeFileSync(info, infoText, { flag: old ? "w" : "wx" });
  } catch (e) {
    if (old) {
      fs.copyFileSync(join(backup, name + ".json"), file);
      if (fs.existsSync(join(backup, name + ".info")))
        fs.copyFileSync(join(backup, name + ".info"), info);
    } else fs.unlinkSync(file);
    throw e;
  }
  return {
    name,
    role,
    backup,
    reload: "Redémarrer Flash Studio et vérifier le profil dans le menu.",
  };
}
