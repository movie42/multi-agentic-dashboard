import type { ReactNode } from "react";
import { isSvg } from "@/common/files/imageTypes";
import { rawFileUrl } from "../api/fileQueries";

interface SvgBesideProps {
  file: string;
  /** The picture reloads when the file on disk changes, such as after a ⌘S of its code. */
  mtimeMs: number;
  /** The code editor. */
  children: ReactNode;
}

/** An SVG's code with its picture beside it, scaled to the pane since a vector stays sharp; any other file shows only the code. */
export function SvgBeside({ file, mtimeMs, children }: SvgBesideProps) {
  if (!isSvg(file)) return children;
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
      <div className="flex w-2/5 shrink-0 items-start justify-center overflow-auto border-l border-hair p-6">
        <img src={`${rawFileUrl(file)}&v=${mtimeMs}`} alt={file} className="w-full border border-hair" />
      </div>
    </div>
  );
}
