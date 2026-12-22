const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  avif: "image/avif",
};

/** The content type of a file the browser can show as a picture, by its extension; null for anything else. */
export function imageTypeOf(file: string): string | null {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  return IMAGE_TYPES[name.slice(dot + 1).toLowerCase()] ?? null;
}

/** An HTML file opens as the page it draws, with its code behind an edit button. */
export function isHtml(file: string): boolean {
  return /\.html?$/i.test(file);
}

/** An SVG is a picture written as text: it reads and diffs as code, with the picture shown beside it. */
export function isSvg(file: string): boolean {
  return imageTypeOf(file) === IMAGE_TYPES.svg;
}
