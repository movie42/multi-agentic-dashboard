// sia character drafts. Each mark draws inside a 100x100 box.
// c.ink: main dark/light ink, c.accent: brand orange, c.onAccent: ink drawn on top of the accent.
// Loaded by preview.html as a classic script (works from file://) and by export-svg.mjs.
(function (root) {
  const marks = [
    {
      id: "a-summary",
      name: "A. 결론 먼저",
      kind: "추상 기호형",
      note: "주황 점(시아)이 왼쪽에 서고, 오른쪽에 긴 줄부터 짧은 줄로 정리된 세 줄. 결론을 먼저 말하고 나머지를 줄여 가는 말투를 모양으로 옮겼다.",
      draw: (c) => `
        <circle cx="27" cy="50" r="17" fill="${c.accent}"/>
        <rect x="53" y="28" width="36" height="12" rx="6" fill="${c.ink}"/>
        <rect x="53" y="44" width="25" height="12" rx="6" fill="${c.ink}"/>
        <rect x="53" y="60" width="14" height="12" rx="6" fill="${c.ink}"/>`,
    },
    {
      id: "b-pebble",
      name: "B. 조약돌",
      kind: "작은 생물 · 마스코트형",
      note: "옆으로 넓은 주황 조약돌 몸에 눈을 감은 듯한 두 호, 머리 위에 떠 있는 작은 점 하나. 재촉하지 않고 가만히 기다리는 표정. 입은 그리지 않았다.",
      draw: (c) => `
        <circle cx="70" cy="17" r="6.5" fill="${c.ink}"/>
        <path d="M48 28 C74 27 92 42 92 61 C92 78 74 86 50 86 C26 86 8 78 8 62 C8 43 24 29 48 28 Z" fill="${c.accent}"/>
        <path d="M29 59 Q36 66 43 59" fill="none" stroke="${c.onAccent}" stroke-width="6" stroke-linecap="round"/>
        <path d="M57 59 Q64 66 71 59" fill="none" stroke="${c.onAccent}" stroke-width="6" stroke-linecap="round"/>`,
    },
    {
      id: "c-monogram",
      name: "C. s와 지휘점",
      kind: "글자 s 모노그램형",
      note: "소문자 s 한 획 위 끝에 주황 점을 떼어 놓았다. 지휘봉 끝, 혹은 지금 고른 한 가지. 작은 크기에서는 s와 점만 남는다.",
      draw: (c) => `
        <path d="M63 29 C59 23 55 21 49 21 C38 21 30 27 30 36 C30 46 40 48.5 50 51 C60 53.5 70 56 70 66 C70 75 62 81 50 81 C41 81 33 78 29 70"
              fill="none" stroke="${c.ink}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="74" cy="20" r="8.5" fill="${c.accent}"/>`,
    },
    {
      id: "d-face",
      name: "D. 단발 비서",
      kind: "얼굴형",
      note: "단발머리와 옆으로 넘긴 앞머리, 점 두 개 눈. 입 없이 담담한 얼굴. 사람 비서라는 역할이 가장 바로 읽히는 쪽.",
      draw: (c) => `
        <path d="M14 82 L14 50 C14 27 30 10 50 10 C70 10 86 27 86 50 L86 82 Z" fill="${c.ink}"/>
        <ellipse cx="50" cy="60" rx="25" ry="28" fill="${c.accent}"/>
        <path d="M24 54 C26 36 40 28 58 28 C70 28 78 35 78 46 C64 40 44 43 24 54 Z" fill="${c.ink}"/>
        <circle cx="41" cy="64" r="3.6" fill="${c.onAccent}"/>
        <circle cx="59" cy="64" r="3.6" fill="${c.onAccent}"/>`,
    },
  ];

  // Palettes. Values follow app/globals.css (--fg, --bg, --accent; dark-mode --accent).
  const palettes = {
    light: { ink: "#111111", accent: "#ff4f00", onAccent: "#111111", tile: "#ffffff" },
    dark: { ink: "#f2f2f2", accent: "#ff6a26", onAccent: "#111111", tile: "#161616" },
    brand: { ink: "#111111", accent: "#ffffff", onAccent: "#111111", tile: "#ff4f00" },
    mono: { ink: "#000000", accent: "#000000", onAccent: "#ffffff", tile: "none" },
  };

  /** The bare mark, transparent background. */
  function markSvg(mark, palette, size) {
    const s = size ? ` width="${size}" height="${size}"` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"${s}>${mark.draw(palette)}</svg>`;
  }

  /** macOS app-icon shape: 824/1024 rounded square with ~22.5% corner radius, mark box at ~70%. */
  function tileSvg(mark, palette, size) {
    const s = size ? ` width="${size}" height="${size}"` : "";
    const stroke = palette.tile === "#ffffff" ? ` stroke="#00000014" stroke-width="2"` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"${s}>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="${palette.tile}"${stroke}/>
  <g transform="translate(512 512) scale(5.8) translate(-50 -50)">${mark.draw(palette)}</g>
</svg>`;
  }

  root.SIA = { marks, palettes, markSvg, tileSvg };
})(typeof window !== "undefined" ? window : globalThis);
