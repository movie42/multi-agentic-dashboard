"use client";

import { use } from "react";
import { FeatureMapView } from "./FeatureMapView";
import { FlowView } from "./FlowView";
import { HunkRow, MECHANICAL_LABEL, PlanItemBlock } from "./IntentDiffView";
import { Reading } from "./ChangesReading";

interface ReadingItemProps {
  /** A sidebar group's key: `item:<id>`, `group:<id>`, `cluster:<id>` or `bucket:<name>`. */
  itemKey: string;
}

/** One part of '변경 읽기' in a tab: a plan item's flow, a feature's files, or a bucket's hunks. */
export function ReadingItem({ itemKey }: ReadingItemProps) {
  const result = use(Reading)?.state.result ?? null;
  if (!result) return <p className="text-[14px] text-muted">변경과 세션 기록을 읽는 중이에요…</p>;
  const [kind, id] = [itemKey.slice(0, itemKey.indexOf(":")), itemKey.slice(itemKey.indexOf(":") + 1)];
  const gone = <p className="text-[14px] text-muted">이 항목이 지금 범위의 변경에 없어요. 사이드바에서 다시 골라 주세요.</p>;

  if (kind === "group") {
    const group = result.groups.find((candidate) => candidate.id === id);
    if (!group) return gone;
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-[18px] font-bold">{group.title}</h2>
        {group.notes.map((note) => (
          <p key={note} className="text-[13px] text-muted">
            {note}
          </p>
        ))}
        {group.hunks.map((ref) => (
          <HunkRow key={ref.hunkId} hunkId={ref.hunkId} />
        ))}
      </div>
    );
  }
  if (kind === "item") {
    const item = result.plan?.phases.flatMap((phase) => phase.items).find((candidate) => candidate.id === id);
    return item ? <PlanItemBlock item={item} flow={result.flow} /> : gone;
  }
  if (kind === "cluster") {
    const cluster = result.featureMap.clusters.find((candidate) => candidate.id === id);
    return cluster ? <FeatureMapView map={{ ...result.featureMap, clusters: [cluster], loose: [] }} /> : gone;
  }
  if (itemKey === "bucket:unplanned") return <FlowView flow={result.flow.flows.unplanned} data={result.flow} />;
  if (itemKey === "bucket:mechanical") {
    return (
      <div className="flex flex-col gap-3">
        {result.mechanical.map((ref) => (
          <HunkRow key={ref.hunkId} hunkId={ref.hunkId} note={MECHANICAL_LABEL[ref.reason]} />
        ))}
      </div>
    );
  }
  if (itemKey === "bucket:unknown") {
    return (
      <div className="flex flex-col gap-3">
        {result.unknown.map((ref) => (
          <HunkRow key={ref.hunkId} hunkId={ref.hunkId} />
        ))}
      </div>
    );
  }
  return gone;
}
