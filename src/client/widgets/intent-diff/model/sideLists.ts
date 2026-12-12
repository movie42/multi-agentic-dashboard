import type { HunkPrecision, HunkRef, IntentDiffResult, IntentGroup } from "@/common/intentDiff/types";

export interface SideGroup {
  /** The reading tab this group opens; null when it has none. */
  key: string | null;
  label: string | null;
  title: string;
  files: string[];
}

export interface SideSection {
  title: string | null;
  groups: SideGroup[];
}

export type StatChip = keyof IntentDiffResult["stats"];

/** Hunk ids are not parsed: a file name may itself hold `#`. */
function fileOfHunk(result: IntentDiffResult): Map<string, string> {
  return new Map(result.files.flatMap((file) => file.hunks.map((hunk) => [hunk.id, file.file] as const)));
}

function filesOf(result: IntentDiffResult, refs: { hunkId: string }[]): string[] {
  const owner = fileOfHunk(result);
  return [...new Set(refs.flatMap((ref) => owner.get(ref.hunkId) ?? []))];
}

const groupHunks = (groups: IntentGroup[]): HunkRef[] => groups.flatMap((group) => group.hunks);

export function planSections(result: IntentDiffResult): SideSection[] {
  const leftovers: SideGroup[] = [
    { key: "bucket:mechanical", label: null, title: "기계적 변경", files: filesOf(result, result.mechanical) },
    { key: "bucket:unknown", label: null, title: "의도 미상", files: filesOf(result, result.unknown) },
  ];
  if (!result.plan) {
    return [
      { title: "세션 요청", groups: result.groups.map((group) => ({ key: `group:${group.id}`, label: null, title: group.title, files: filesOf(result, group.hunks) })) },
      { title: null, groups: leftovers },
    ];
  }
  const buckets: SideSection = {
    title: null,
    groups: [{ key: "bucket:unplanned", label: null, title: "계획 밖 변경", files: filesOf(result, groupHunks(result.unplanned)) }, ...leftovers],
  };
  return [
    ...result.plan.phases.map((phase) => ({
      title: phase.title,
      groups: phase.items.map((item) => ({ key: `item:${item.id}`, label: item.id, title: item.title, files: filesOf(result, groupHunks(item.groups)) })),
    })),
    buckets,
  ];
}

export function featureSections(result: IntentDiffResult): SideSection[] {
  const { clusters, loose } = result.featureMap;
  return [
    {
      title: null,
      groups: [
        ...clusters.map((cluster) => ({ key: `cluster:${cluster.id}`, label: null, title: cluster.title, files: cluster.files })),
        ...(loose.length > 0 ? [{ key: null, label: null, title: "import 연결 없음", files: loose }] : []),
      ],
    },
  ];
}

function placedHunks(result: IntentDiffResult, precision: HunkPrecision): HunkRef[] {
  const items = result.plan?.phases.flatMap((phase) => phase.items.flatMap((item) => item.groups)) ?? [];
  return groupHunks([...items, ...result.groups, ...result.unplanned]).filter((ref) => ref.precision === precision);
}

export function chipFiles(result: IntentDiffResult, chip: StatChip): string[] {
  if (chip === "hunks") return result.files.map((file) => file.file);
  if (chip === "mechanical") return filesOf(result, result.mechanical);
  if (chip === "none") return filesOf(result, result.unknown);
  return filesOf(result, placedHunks(result, chip));
}
