// Writes each draft as standalone SVG files into drafts/: bare mark (light, dark) and app-icon tiles.
// Run: node docs/sia-character/export-svg.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

const dir = path.dirname(new URL(import.meta.url).pathname);
const sandbox = {};
vm.runInNewContext(readFileSync(path.join(dir, "marks.js"), "utf8"), sandbox);
const { marks, palettes, markSvg, tileSvg } = sandbox.SIA;
const out = path.join(dir, "drafts");
mkdirSync(out, { recursive: true });
for (const mark of marks) {
  writeFileSync(path.join(out, `${mark.id}-mark-light.svg`), markSvg(mark, palettes.light));
  writeFileSync(path.join(out, `${mark.id}-mark-dark.svg`), markSvg(mark, palettes.dark));
  for (const tile of ["light", "dark", "brand"]) {
    writeFileSync(path.join(out, `${mark.id}-icon-${tile}.svg`), tileSvg(mark, palettes[tile]));
  }
}
console.log(`wrote ${marks.length * 5} files to ${out}`);
