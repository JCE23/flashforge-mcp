import fs from "node:fs";
import { join } from "node:path";
import { profile, names, slice } from "./engine.mjs";
import { validate, store, home } from "./settings.mjs";
import { scan } from "./paths.mjs";
import { project } from "./project.mjs";
export function records(group, { action, id, data, out }) {
  let path = join(home, group);
  let ids = fs.existsSync(path)
    ? fs
        .readdirSync(path)
        .filter((x) => x.endsWith(".json"))
        .map((x) => x.slice(0, -5))
    : [];
  if (action === "list") return ids;
  if (action === "export")
    return Object.fromEntries(ids.map((k) => [k, store(group, k)]));
  if (action === "import") {
    for (let [k, v] of Object.entries(data)) {
      if (ids.includes(k)) throw Error("Conflit " + k);
      store(group, k, v);
    }
    return Object.keys(data);
  }
  if (action === "profile") {
    let record = store(group, id),
      base = record.base || names.filament;
    let values = validate(profile("filament", base), record.settings || {});
    let result = {
      type: "filament",
      name: id,
      from: "user",
      inherits: base,
      instantiation: "true",
      ...values,
    };
    if (out) {
      if (!out.endsWith(".json")) throw Error("JSON requis");
      fs.writeFileSync(out, JSON.stringify(result, null, 2), { flag: "wx" });
    }
    return result;
  }
  if (action === "save") {
    if (!data || typeof data !== "object") throw Error("Données requises");
    if (data.head != null && ![1, 2, 3, 4].includes(data.head))
      throw Error("Tête invalide");
    return store(group, id, {
      ...(ids.includes(id) ? store(group, id) : {}),
      ...data,
      updated: new Date().toISOString(),
    });
  }
  return store(group, id);
}
export function compare(
  { file, variants, priceKg, interfaceHead },
  supports = false,
) {
  if (supports)
    variants = ["normal(auto)", "tree(auto)"].map((support_type) => ({
      enable_support: "1",
      support_type,
      ...(interfaceHead
        ? { support_interface_filament: String(interfaceHead) }
        : {}),
    }));
  if (!variants?.length || variants.length > 12)
    throw Error("1 à 12 variantes");
  let results = variants.map((settings) => {
    try {
      if (interfaceHead && !/\.3mf$/i.test(file))
        throw Error("Projet multi-filament requis");
      let r = /\.3mf$/i.test(file)
        ? project("slice", project("edit", { file, settings }))
        : slice({
            file,
            settings: validate(profile("process", names.process), settings),
          });
      let { summary, changes, supportMM, primeMM } = scan(r.gcode[0]);
      let header = fs.readFileSync(r.gcode[0], "utf8").slice(0, 100000);
      let actual = Object.fromEntries(
        [...header.matchAll(/^; (\w+) = (.+)$/gm)].map((m) => [
          m[1],
          m[2].trim(),
        ]),
      );
      let differences = Object.keys(settings).filter(
        (k) => String(settings[k]) !== actual[k],
      );
      let wallLoops = Number(actual.wall_loops),
        infillPct = parseFloat(actual.sparse_infill_density);
      return {
        settings,
        differences,
        gcode: r.gcode,
        estimates: {
          ...summary,
          cost:
            priceKg == null
              ? null
              : (priceKg * Number(summary["total filament used [g]"])) / 1000,
          quality: { verticalResolutionMm: Number(actual.layer_height) },
          strength: {
            wallLoops,
            infillPct,
            warning: "Indicateurs géométriques seulement",
          },
        },
        measured: { changes, supportMM, primeMM },
      };
    } catch (e) {
      return { settings, error: e.message };
    }
  });
  if (!supports) return results;
  let best = results
    .filter((x) => x.measured && !x.differences.length)
    .sort(
      (a, b) =>
        a.measured.changes - b.measured.changes ||
        a.measured.supportMM - b.measured.supportMM,
    )[0];
  return {
    results,
    recommended: best?.settings,
    criterion:
      "Moins de changements puis moins de filament de support. Détachabilité non mesurée.",
  };
}
const commands = ["upload", "start", "pause", "resume", "cancel", "light"];
export async function device({ action }, command = false) {
  if (command) {
    if (!commands.includes(action)) throw Error("Commande inconnue");
    return { action, simulation: true, sent: false };
  }
  let {
    FF_HOST: host,
    FF_SERIAL: serialNumber,
    FF_CODE: checkCode,
  } = process.env;
  if (!host || !serialNumber || !checkCode || !/^[\w.-]+$/.test(host))
    throw Error("Configuration LAN absente");
  let signal = AbortSignal.timeout(8000);
  if (action === "camera") {
    let res = await fetch("http://" + host + ":8080/?action=stream", {
        signal,
        redirect: "error",
      }),
      data = Buffer.alloc(0);
    for await (let chunk of res.body) {
      data = Buffer.concat([data, chunk]);
      if (data.length > 8000000) break;
      let start = data.indexOf(Buffer.from([255, 216])),
        end = data.indexOf(Buffer.from([255, 217]), start + 2);
      if (start >= 0 && end > start)
        return {
          content: [
            {
              type: "image",
              mimeType: "image/jpeg",
              data: data.subarray(start, end + 2).toString("base64"),
            },
          ],
        };
    }
    throw Error("Image absente");
  }
  let files = action === "files";
  let res = await fetch(
    "http://" + host + ":8898/" + (files ? "gcodeList" : "detail"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serialNumber, checkCode }),
      signal,
      redirect: "error",
    },
  );
  let j = await res.json();
  if (j.code !== 0) throw Error("LAN code " + j.code);
  if (files) return j.gcodeList ?? j.fileList ?? [];
  if (action === "events") {
    let d = j.detail;
    if (!d) throw Error("Réponse vide");
    let current = {
      status: d.status,
      progress: d.printProgress,
      error: d.errorCode,
    };
    let events = [];
    if (
      current.error &&
      current.error !== "0" &&
      current.error !== device.previous?.error
    )
      events.push("error");
    if (
      Number(current.progress) === 100 &&
      Number(device.previous?.progress) < 100
    )
      events.push("finished");
    device.previous = current;
    return { events, current };
  }
  let keys =
    "status machineStatus nozzleTemps nozzleTargetTemps platTemp platTargetTemp chamberTemp chamberTargetTemp printProgress printLayer targetPrintLayer printFileName progress estimatedTime printTime remainingTime lightStatus errorCode fileName".split(
      " ",
    );
  return Object.fromEntries(keys.map((k) => [k, j.detail?.[k] ?? null]));
}
