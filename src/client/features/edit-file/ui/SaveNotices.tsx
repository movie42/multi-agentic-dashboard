"use client";

import type { Buffer } from "../model/buffer";

const LINK = "underline decoration-faint underline-offset-[3px] hover:decoration-current";

interface SaveNoticesProps {
  buffer: Buffer;
  onOverwrite: () => void;
  onTakeDisk: () => void;
}

/** What to do when the disk changed under unsaved edits. */
export function SaveNotices({ buffer, onOverwrite, onTakeDisk }: SaveNoticesProps) {
  if (buffer.conflict) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-hair bg-ask/15 px-3 py-1.5 text-[12px]">
        <span className="font-semibold">연 뒤에 디스크의 파일이 바뀌어서 저장하지 않았어요.</span>
        <button type="button" onClick={onOverwrite} className={LINK}>
          내 내용으로 덮어쓰기
        </button>
        <button type="button" onClick={onTakeDisk} className={LINK}>
          디스크 내용 불러오기 (내 변경 버림)
        </button>
      </div>
    );
  }
  if (!buffer.external) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 border-b border-hair bg-tint px-3 py-1.5 text-[12px]">
      <span>저장하지 않은 변경이 있는 동안 디스크의 파일이 바뀌었어요.</span>
      <button type="button" onClick={onTakeDisk} className={LINK}>
        디스크 내용 불러오기 (내 변경 버림)
      </button>
    </div>
  );
}
