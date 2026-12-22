import { readFile } from "node:fs/promises";
import { parseLineage, type LineageLink } from "@/common/handoff/lineage";
import { LINEAGE_FILE } from "../projects/paths";
import { missingOr, parseJson, type Report } from "../shared/fallback";

/** The daemon's record of handed-off conversations; none before the first handoff. */
export async function readLineage(warn: Report, file: string = LINEAGE_FILE): Promise<LineageLink[]> {
  const text = await readFile(file, "utf8").catch(missingOr("", warn, "lineage", { file }));
  return text ? parseLineage(parseJson(text)) : [];
}
