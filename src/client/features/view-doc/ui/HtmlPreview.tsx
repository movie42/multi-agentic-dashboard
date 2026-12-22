import { docUrl, isViewableDoc } from "../lib/docUrl";

interface HtmlPreviewProps {
  file: string;
  /** The page reloads when the file on disk changes. */
  mtimeMs: number;
}

/** An HTML file as the page it draws. Outside `docs/` the server sandboxes it, since any local file can end up here. */
export function HtmlPreview({ file, mtimeMs }: HtmlPreviewProps) {
  const url = isViewableDoc(file) ? docUrl(file) : `/api/files/page${file.split("/").map(encodeURIComponent).join("/")}`;
  return <iframe src={`${url}?v=${mtimeMs}`} title={file} className="min-h-0 w-full flex-1 border-0 bg-white" />;
}
