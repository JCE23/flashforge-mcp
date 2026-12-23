import fs from "node:fs";
import { PNG } from "pngjs";
export function scan(file, draw) {
  let x = 0,
    y = 0,
    e = 0,
    z = 0,
    relative = false,
    relE = false,
    head = null,
    role = "",
    changes = 0,
    layers = [],
    supportMM = 0,
    primeMM = 0,
    layer;
  let text = fs.readFileSync(file, "utf8");
  let header = text.slice(0, 100000);
  let summary = Object.fromEntries(
    [
      ...header.matchAll(
        /^; (total filament used \[g\]|total filament cost|estimated printing time \(normal mode\)|filament_map|layer_height|initial_layer_print_height|sparse_infill_density|filament_diameter) = (.+)$/gm,
      ),
    ].map((m) => [m[1], m[2].trim()]),
  );
  for (let line of text.split("\n")) {
    if (line.startsWith(";Z:")) {
      z = Number(line.slice(3));
      layer = { z, heads: [] };
      layers.push(layer);
      continue;
    }
    if (line.startsWith(";TYPE:")) role = line.slice(6).trim();
    if (!/^[GMT]/.test(line)) continue;
    let [cmd, ...args] = line.split(";", 1)[0].trim().split(/\s+/);
    if (/^T\d+$/.test(cmd)) {
      let h = +cmd.slice(1) + 1;
      if (head && h !== head) changes++;
      head = h;
      continue;
    }
    if (cmd === "G90" || cmd === "G91") {
      relative = cmd === "G91";
      continue;
    }
    if (cmd === "M82" || cmd === "M83") {
      relE = cmd === "M83";
      continue;
    }
    if (!["G0", "G1", "G2", "G3", "G92"].includes(cmd)) continue;
    let a = {};
    for (let token of args) a[token[0]] = Number(token.slice(1));
    if (cmd === "G92") {
      x = a.X ?? x;
      y = a.Y ?? y;
      e = a.E ?? e;
      continue;
    }
    let u = a.X === undefined ? x : a.X + (relative ? x : 0),
      v = a.Y === undefined ? y : a.Y + (relative ? y : 0),
      delta = a.E === undefined ? 0 : a.E - (relE ? 0 : e);
    e += delta;
    if (layer && (x !== u || y !== v)) {
      let kind =
        delta <= 0
          ? "travel"
          : /prime|wipe tower/i.test(role)
            ? "prime"
            : /support/i.test(role)
              ? "support"
              : /custom|skirt|brim/i.test(role)
                ? "other"
                : "model";
      if (kind === "model" && !layer.heads.includes(head))
        layer.heads.push(head);
      if (kind === "prime") primeMM += delta;
      if (kind === "support") supportMM += delta;
      draw?.(x, y, u, v, z, head, kind, layers.length);
    }
    x = u;
    y = v;
  }
  return { summary, changes, supportMM, primeMM, layers };
}
export function preview({
  file,
  layer,
  view = "top",
  filter,
  colors = ["#eeeeee", "#ff4848", "#ffce21", "#171717"],
}) {
  let png = new PNG({ width: 800, height: 800 });
  for (let i = 0; i < png.data.length; i += 4)
    png.data.writeUInt32BE(0x697781ff, i);
  function project(x, y, z) {
    return view === "front"
      ? [x, 256 - z]
      : view === "side"
        ? [y, 256 - z]
        : view === "perspective"
          ? [128 + (x - y) * 0.49, 180 - (x + y) * 0.3 - z * 0.65]
          : [x, 256 - y];
  }
  let stats = scan(file, (x, y, u, v, z, h, k, n) => {
    if (
      (layer && layer !== n) ||
      (filter && k !== filter) ||
      (!filter && k === "travel")
    )
      return;
    let [a, b] = project(x, y, z),
      [c, d] = project(u, v, z),
      steps = Math.min(3000, Math.ceil(Math.hypot(a - c, b - d) * 3) + 1);
    let color = parseInt(
      (
        { travel: "#65ccff", support: "#53de91", prime: "#d47aff" }[k] ||
        colors[h - 1] ||
        "#ffffff"
      ).slice(1),
      16,
    );
    for (let i = 0; i <= steps; i++) {
      let px = Math.round(16 + 3 * (a + ((c - a) * i) / steps)),
        py = Math.round(16 + 3 * (b + ((d - b) * i) / steps));
      if (px >= 0 && px < 800 && py >= 0 && py < 800)
        png.data.writeUInt32BE(color * 256 + 255, (py * 800 + px) * 4);
    }
  });
  if (layer && !stats.layers[layer - 1]) throw Error("Couche absente");
  return {
    content: [
      {
        type: "image",
        mimeType: "image/png",
        data: PNG.sync.write(png).toString("base64"),
      },
    ],
  };
}
