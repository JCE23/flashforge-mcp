import fs from "node:fs";
import { join, resolve, basename } from "node:path";
import { spawn } from "node:child_process";
import { zipSync, unzipSync, strToU8 as bytes, strFromU8 as str } from "fflate";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { profile, names, temp, bin, slice } from "./engine.mjs";
import { validate } from "./settings.mjs";
const model = "3D/3dmodel.model",
  config = "Metadata/project_settings.config",
  meta = "Metadata/model_settings.config",
  events = "Metadata/custom_gcode_per_layer.xml";
const ns = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02",
  prod = "http://schemas.microsoft.com/3dmanufacturing/production/2015/06";
const identity = "1 0 0 0 1 0 0 0 1 0 0 0";
function mesh(file) {
  let data = fs.readFileSync(file),
    vs = [],
    ts = [],
    ids = new Map(),
    lo = [Infinity, Infinity, Infinity],
    hi = lo.map((x) => -x);
  function vertex(p) {
    if (p.length !== 3 || !p.every(Number.isFinite))
      throw Error("Sommet invalide");
    p.forEach((v, i) => {
      lo[i] = Math.min(lo[i], v);
      hi[i] = Math.max(hi[i], v);
    });
    vs.push('<vertex x="' + p[0] + '" y="' + p[1] + '" z="' + p[2] + '"/>');
    return vs.length - 1;
  }
  function tri(a, b, c) {
    if (![a, b, c].every((x) => Number.isInteger(x) && x >= 0 && x < vs.length))
      throw Error("Face invalide");
    ts.push('<triangle v1="' + a + '" v2="' + b + '" v3="' + c + '"/>');
  }
  let face = [];
  function point(p) {
    let key = p.join(",");
    if (!ids.has(key)) ids.set(key, vertex(p));
    face.push(ids.get(key));
    if (face.length === 3) {
      tri(...face);
      face = [];
    }
  }
  if (data.length >= 84 && 84 + 50 * data.readUInt32LE(80) === data.length) {
    for (let i = 84; i < data.length; i += 50)
      for (let j = i + 12; j < i + 48; j += 12)
        point([0, 4, 8].map((k) => +data.readFloatLE(j + k).toFixed(6)));
  } else
    for (let line of data.toString().split(/\r?\n/)) {
      let [op, ...fields] = line.trim().split(/\s+/);
      if (op === "v") vertex(fields.slice(0, 3).map(Number));
      if (op === "vertex") point(fields.map(Number));
      if (op === "f") {
        let a = fields
          .map((x) => parseInt(x))
          .map((n) => (n < 0 ? vs.length + n : n - 1));
        for (let i = 2; i < a.length; i++) tri(a[0], a[i - 1], a[i]);
      }
    }
  if (hi[0] - lo[0] > 256 || hi[1] - lo[1] > 256 || hi[2] - lo[2] > 256)
    throw Error("Hors volume");
  if (!ts.length || face.length) throw Error("STL ou OBJ requis");
  return {
    width: hi[0] - lo[0],
    offset: [128 - (hi[0] + lo[0]) / 2, 128 - (hi[1] + lo[1]) / 2, -lo[2]],
    xml:
      "<mesh><vertices>" +
      vs.join("") +
      "</vertices><triangles>" +
      ts.join("") +
      "</triangles></mesh>",
  };
}
const rels = (paths) =>
  bytes(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      paths
        .map(
          (path, i) =>
            '<Relationship Target="/' +
            path +
            '" Id="rel' +
            i +
            '" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>',
        )
        .join("") +
      "</Relationships>",
  );
function defaults(colors, settings, filaments = []) {
  if (
    !colors.length ||
    colors.length > 4 ||
    !colors.every((c) => /^#[0-9a-f]{6}$/i.test(c))
  )
    throw Error("Une à quatre couleurs HEX requises");
  if (filaments.length && filaments.length !== colors.length)
    throw Error("Un profil par couleur");
  let m = profile("machine", names.machine),
    p = profile("process", names.process),
    f = profile("filament", names.filament);
  let loaded = colors.map((_, i) => {
    let { name = names.filament, values = {} } = filaments[i] || {},
      base = profile("filament", name);
    if (!base.compatible_printers?.includes(names.machine))
      throw Error("Filament incompatible");
    return { ...base, ...validate(base, values) };
  });
  let cfg = {
    ...m,
    ...p,
    ...Object.fromEntries(
      Object.entries(f)
        .filter(([k, v]) => Array.isArray(v) && v.length === 1)
        .map(([k, v]) => [k, loaded.map((j) => j[k]?.[0] ?? v[0])]),
    ),
    ...validate(p, settings),
  };
  for (let k of [
    "name",
    "type",
    "from",
    "instantiation",
    "compatible_printers",
    "setting_id",
    "version",
  ])
    delete cfg[k];
  return {
    ...cfg,
    nozzle_volume_type: m.default_nozzle_volume_type,
    printer_settings_id: names.machine,
    print_settings_id: "C5P Projet personnalisé",
    inherits_group: [names.process, ...Array(colors.length + 1).fill("")],
    different_settings_to_system: [
      Object.keys(settings).join(";"),
      ...Array(colors.length + 1).fill(""),
    ],
    filament_settings_id: loaded.map((j) => j.name),
    filament_colour: colors,
    filament_map: colors.map((_, i) => String(i + 1)),
    filament_map_mode: "Manual",
    wipe_tower_x: ["195"],
    wipe_tower_y: ["100"],
    prime_tower_width: "25",
  };
}
const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
const all = (d, k) => Array.from(d.getElementsByTagName(k));
function set(d, node, key, value) {
  let m = Array.from(node.childNodes).find(
    (n) => n.nodeName === "metadata" && n.getAttribute("key") === key,
  );
  if (!m) {
    m = d.createElement("metadata");
    node.appendChild(m);
    m.setAttribute("key", key);
  }
  m.setAttribute("value", String(value));
}
export function project(
  op,
  {
    file,
    out,
    source,
    colors = ["#FFFFFF"],
    settings = {},
    filaments,
    head,
    id,
    part,
    plate,
    transform,
    changes,
    objectSettings,
  },
) {
  if (op === "open") {
    if (!/\.3mf$/i.test(file) || !fs.existsSync(file))
      throw Error("3MF requis");
    let child = spawn(bin, [resolve(file)], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return { pid: child.pid };
  }
  if (op === "slice") {
    let z = unzipSync(fs.readFileSync(file), {
      filter: (x) => x.name === config,
    });
    let cfg = JSON.parse(str(z[config]));
    if (cfg.post_process?.length) throw Error("Scripts externes refusés");
    return slice({ file, project: true });
  }
  if (!file || !fs.existsSync(file)) throw Error("Fichier introuvable");
  if (op === "create" && /\.3mf$/i.test(file))
    return project("edit", { file, out, settings });
  if (op === "remove" && !id) throw Error("Identifiant requis");
  let fresh = op === "create",
    z = fresh
      ? {
          "[Content_Types].xml": bytes(
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
          ),
          "_rels/.rels": rels([model]),
          [model]: bytes(
            '<model unit="millimeter" xmlns="' +
              ns +
              '" xmlns:p="' +
              prod +
              '" requiredextensions="p"><metadata name="Application">OrcaSlicer-2.2.0</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><resources/><build/></model>',
          ),
          [meta]: bytes("<config/>"),
          [config]: bytes(
            JSON.stringify(defaults(colors, settings, filaments)),
          ),
        }
      : unzipSync(fs.readFileSync(file));
  if (op === "read")
    return {
      entries: Object.keys(z),
      metadata: z[meta] ? str(z[meta]) : null,
      settings: z[config] ? JSON.parse(str(z[config])) : null,
      changes: z[events] ? str(z[events]) : null,
    };
  if (!z[meta] || !z[config] || !z[model])
    throw Error("Projet éditable requis");
  let d = xml(str(z[model])),
    md = xml(str(z[meta])),
    cfg = JSON.parse(str(z[config]));
  if (!fresh) {
    Object.assign(cfg, validate(cfg, settings));
    if (Object.keys(settings).length) {
      let keys =
        cfg.different_settings_to_system ??
        Array((cfg.filament_colour?.length || 1) + 2).fill("");
      keys[0] = [
        ...new Set([
          ...(keys[0] || "").split(";").filter(Boolean),
          ...Object.keys(settings),
        ]),
      ].join(";");
      cfg.different_settings_to_system = keys;
    }
  }
  let objects = all(d, "object");
  if (fresh || source) {
    let m = mesh(source || file);
    if (changes && !transform) {
      if (m.width > 186)
        throw Error("Positionner explicitement la pièce et vérifier la tour");
      m.offset[0] -= 30;
    }
    id = Math.max(0, ...objects.map((o) => +o.getAttribute("id"))) + 2;
    let path = "3D/Objects/object_" + id + ".model";
    if (z[path]) throw Error("Identifiant déjà utilisé");
    z[path] = bytes(
      '<model unit="millimeter" xmlns="' +
        ns +
        '"><resources><object type="model" id="' +
        (id - 1) +
        '">' +
        m.xml +
        "</object></resources><build/></model>",
    );
    let o = d.createElement("object");
    o.setAttribute("id", String(id));
    o.setAttribute("type", "model");
    let c = d.createElement("components"),
      child = d.createElement("component");
    child.setAttributeNS(prod, "p:path", "/" + path);
    child.setAttribute("objectid", String(id - 1));
    child.setAttribute("transform", identity);
    c.appendChild(child);
    o.appendChild(c);
    all(d, "resources")[0].appendChild(o);
    let item = d.createElement("item");
    item.setAttribute("objectid", String(id));
    item.setAttribute(
      "transform",
      identity.split(" ").slice(0, 9).concat(m.offset).join(" "),
    );
    all(d, "build")[0].appendChild(item);
    let obj = md.createElement("object");
    obj.setAttribute("id", String(id));
    md.documentElement.appendChild(obj);
    set(md, obj, "name", basename(source || file));
    set(md, obj, "extruder", head || 1);
    let piece = md.createElement("part");
    piece.setAttribute("id", String(id - 1));
    piece.setAttribute("subtype", "normal_part");
    obj.appendChild(piece);
    set(md, piece, "name", basename(source || file));
    plate ??= 1;
    let rel = "3D/_rels/3dmodel.model.rels";
    if (!z[rel]) z[rel] = rels([path]);
    else {
      let doc = xml(str(z[rel])),
        link = xml(str(rels([path]))).documentElement.firstChild;
      link.setAttribute("Id", "obj" + id);
      doc.documentElement.appendChild(doc.importNode(link, true));
      z[rel] = bytes(new XMLSerializer().serializeToString(doc));
    }
  }
  if (id) {
    if (
      all(d, "item").filter((o) => +o.getAttribute("objectid") === id).length >
      1
    )
      throw Error("Instances multiples à séparer avant modification");
    let find = (doc, k, attr = "id") =>
      all(doc, k).find((o) => +o.getAttribute(attr) === id);
    let obj = find(md, "object"),
      item = find(d, "item", "objectid"),
      target = part
        ? all(obj, "part").find((x) => +x.getAttribute("id") === part)
        : obj;
    if (!target || !item) throw Error("Objet absent");
    if (head !== undefined) {
      if (![1, 2, 3, 4].includes(head) || head > cfg.filament_colour.length)
        throw Error("Tête indisponible");
      set(md, target, "extruder", head);
    }
    for (let [k, v] of Object.entries(validate(cfg, objectSettings || {})))
      set(md, target, k, v);
    if (transform) {
      if (transform.length !== 12 || !transform.every(Number.isFinite))
        throw Error("Matrice 3MF attendue");
      item.setAttribute("transform", transform.join(" "));
    }
    if (plate || op === "remove") {
      for (let n of all(md, "model_instance"))
        if (
          all(n, "metadata").some(
            (x) =>
              x.getAttribute("key") === "object_id" &&
              +x.getAttribute("value") === id,
          )
        )
          n.parentNode.removeChild(n);
      if (op === "remove") {
        for (let n of [obj, item, find(d, "object")])
          n.parentNode.removeChild(n);
      } else {
        let pl = all(md, "plate").find((n) =>
          all(n, "metadata").some(
            (x) =>
              x.getAttribute("key") === "plater_id" &&
              +x.getAttribute("value") === plate,
          ),
        );
        if (!pl) {
          pl = md.createElement("plate");
          md.documentElement.appendChild(pl);
          set(md, pl, "plater_id", plate);
        }
        let inst = md.createElement("model_instance");
        pl.appendChild(inst);
        set(md, inst, "object_id", id);
        set(md, inst, "instance_id", 0);
        set(md, inst, "identify_id", id);
      }
    }
  }
  if (changes)
    z[events] = bytes(
      '<custom_gcodes_per_layer><plate><plate_info id="1"/>' +
        changes
          .map(
            ({ z, head }) =>
              '<layer top_z="' +
              Number(z) +
              '" type="2" extruder="' +
              Number(head) +
              '" color="" extra="" gcode="tool_change"/>',
          )
          .join("") +
        '<mode value="MultiAsSingle"/></plate></custom_gcodes_per_layer>',
    );
  for (let k of Object.keys(z))
    if (/\.gcode(\.md5)?$|slice_info\.config$/.test(k)) delete z[k];
  z[config] = bytes(JSON.stringify(cfg, null, 2));
  for (let [k, doc] of [
    [model, d],
    [meta, md],
  ])
    z[k] = bytes(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        new XMLSerializer().serializeToString(doc).replace(/^<\?xml.*?\?>/, ""),
    );
  out = out || join(temp(), "project.3mf");
  if (!/\.3mf$/i.test(out)) throw Error("Sortie 3MF requise");
  let backup;
  if (!fresh) {
    backup = join(temp(), "original.3mf");
    fs.copyFileSync(file, backup);
  }
  fs.writeFileSync(out, zipSync(z, { level: 1 }), { flag: "wx" });
  return { file: out, id, backup };
}
