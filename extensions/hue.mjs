import { project } from "./project.mjs";
import { scan } from "./paths.mjs";
export const bruce = {
  start: 4,
  swaps: [
    [8, 1],
    [13, 2],
    [24, 3],
    [29, 4],
  ],
  labels: ["Jade Blanc", "Rouge", "Jaune", "Noir"],
  td: [5, 4.1, 5.5, 0.6],
};
export function plan({
  text,
  labels = bruce.labels,
  start,
  swaps,
  first = 0.16,
  height = 0.08,
}) {
  if (text) {
    let t = text.replace(/(\d),(\d)/g, "$1.$2").toLowerCase();
    height = +(
      t.match(/(?:hauteur de couche de|layer height of)\s*([\d.]+)/)?.[1] ??
      height
    );
    first = +(
      t.match(
        /(?:couche de base de|base layer of|base layer height of|première couche\s*:?)\s*([\d.]+)/,
      )?.[1] ?? first
    );
    let pick = (s) => {
      let matches = labels
        .map((v, i) => (s.includes(v.toLowerCase()) ? i + 1 : null))
        .filter(Boolean);
      if (matches.length !== 1) throw Error("Couleur ambiguë " + s);
      return matches[0];
    };
    start = pick(
      t.match(/(?:commencez par|start with|départ\s*:)(.*)/)?.[1] || "",
    );
    swaps = [];
    for (let line of t.split("\n"))
      if (/(?:passez au|passez à|swap to|change to)/.test(line)) {
        let m = line.match(
          /(?:couche|layer)\s*(?:n°|#)?\s*(\d+)\s*(?:\(([\d.]+)\s*mm\))?(.*)/,
        );
        if (!m) throw Error(line);
        swaps.push([+m[1], pick(m[3]), m[2] ? +m[2] : undefined]);
      }
  }
  if (
    !Array.isArray(swaps) ||
    !swaps.length ||
    ![height, first].every((x) => Number.isFinite(x) && x >= 0.08 && x <= 0.28)
  )
    throw Error("Séquence ou hauteurs invalides");
  return [[1, start], ...swaps].map(([layer, head, expected], i) => {
    let z = +(first + (layer - 1) * height).toFixed(5);
    if (
      !Number.isInteger(layer) ||
      (i && layer <= (i === 1 ? 1 : swaps[i - 2][0])) ||
      ![1, 2, 3, 4].includes(head) ||
      (expected != null && Math.abs(z - expected) > 0.0001)
    )
      throw Error("Couche incohérente " + layer + " Z attendu " + z);
    return {
      layer,
      head,
      z,
      label: labels[head - 1],
      end: swaps[i] ? swaps[i][0] - 1 : null,
    };
  });
}
export function hue(op, a) {
  let ranges = plan(a),
    height = +(ranges[1].z - ranges[0].z).toFixed(5) / (ranges[1].layer - 1);
  if (op === "create") {
    if (a.file?.toLowerCase().endsWith(".3mf")) throw Error("STL attendu");
    let result = project("create", {
      filaments: a.filaments,
      file: a.file,
      out: a.out,
      head: ranges[0].head,
      colors: a.colors || ["#F1F4E8", "#E62529", "#FFD71A", "#151515"],
      settings: {
        ...a.settings,
        layer_height: String(+height.toFixed(5)),
        initial_layer_print_height: String(ranges[0].z),
        sparse_infill_density: "100%",
        sparse_infill_pattern: "rectilinear",
        enable_prime_tower: a.settings?.enable_prime_tower ?? "1",
      },
      changes: ranges.slice(1),
      transform: a.transform,
    });
    return {
      ...result,
      ranges,
      warning:
        "PLA générique. Vérifier la tour, les dépôts et les bobines avant utilisation.",
    };
  }
  if (op === "verify") {
    let stats = scan(a.file),
      errors = [];
    for (let [i, l] of stats.layers.entries()) {
      let r = ranges.findLast((x) => x.layer <= i + 1);
      if (
        l.heads.length !== 1 ||
        l.heads[0] !== r.head ||
        Math.abs(l.z - ranges[0].z - height * i) > 0.0001
      )
        errors.push({ layer: i + 1, expected: r.head, actual: l });
    }
    if (
      stats.layers.length < ranges.at(-1).layer ||
      stats.summary.sparse_infill_density !== "100%"
    )
      errors.push("Couches manquantes ou remplissage incorrect");
    if (stats.changes !== ranges.length - 1)
      errors.push("Nombre de changements différent");
    return { depositsMatch: !errors.length, errors, ranges, ...stats };
  }
  return ranges;
}
