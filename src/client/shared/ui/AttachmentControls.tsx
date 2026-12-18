"use client";

import { useRef } from "react";

interface AttachButtonProps {
  onFiles: (files: File[]) => void;
  className?: string;
}

export function AttachButton({ onFiles, className = "" }: AttachButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    onFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  };

  return (
    <>
      <button
        type="button"
        aria-label="파일 첨부"
        title="파일 첨부 · 끌어다 놓거나 붙여넣어도 돼요"
        onClick={() => inputRef.current?.click()}
        className={`grid size-7 shrink-0 place-items-center rounded-full text-[18px] leading-none text-muted hover:bg-tint-2 hover:text-fg ${className}`}
      >
        +
      </button>
      <input ref={inputRef} type="file" multiple onChange={onChange} className="hidden" />
    </>
  );
}
