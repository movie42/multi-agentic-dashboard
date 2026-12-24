import path from "node:path";
import { z } from "zod";
import type { SimulatorBezel } from "@/common/simulator/types";
import type { ExecFileFn, FileSystemPort } from "@/server/shared/ports";

/** Where Xcode keeps the pictures Device Hub draws a device's body with. */
const CHROME_DIR = "/Library/Developer/DeviceKit/Chrome";
/** Pixels per point of the drawn body, so it stays sharp when the canvas is zoomed in. */
const DRAWN_SCALE = 3;
const DRAW_TIMEOUT_MS = 30_000;

const imageName = z.string().optional();
const chromeSchema = z.object({
  images: z.object({
    composite: imageName,
    topLeft: imageName,
    top: imageName,
    topRight: imageName,
    right: imageName,
    bottomRight: imageName,
    bottom: imageName,
    bottomLeft: imageName,
    left: imageName,
    sizing: z.object({ leftWidth: z.number(), rightWidth: z.number(), topHeight: z.number(), bottomHeight: z.number() }),
  }),
  inputs: z.array(
    z.object({
      accessibilityTitle: z.string(),
      usagePage: z.number(),
      usage: z.number(),
      image: z.string(),
      onTop: z.boolean(),
      anchor: z.enum(["left", "right", "top", "bottom"]),
      align: z.string(),
      offsets: z.object({ rollover: z.object({ x: z.number(), y: z.number() }) }),
    }),
  ),
});
export type Chrome = z.infer<typeof chromeSchema>;

const deviceTypesSchema = z.object({ devicetypes: z.array(z.object({ identifier: z.string(), bundlePath: z.string() })) });
const displaysSchema = z.array(
  z.object({ width: z.number(), height: z.number(), scale: z.number().optional(), chromeIdentifier: z.string().optional(), framebufferMaskIdentifier: z.string().optional() }),
);

interface Size {
  width: number;
  height: number;
}
interface Box extends Size {
  x: number;
  y: number;
}
interface Part extends Box {
  image: string;
}

/** Places the body's pictures and the screen around each other, in points, as Device Hub does. */
export function layoutBezel({ images, inputs }: Chrome, sizes: ReadonlyMap<string, Size>, screen: Size): Size & { screen: Box; parts: Part[]; buttons: SimulatorBezel["buttons"] } {
  const { sizing, composite } = images;
  const sizeOf = (image: string | undefined): Size => (image && sizes.get(image)) || { width: 0, height: 0 };
  // A foldable's inner body is drawn smaller than its screen's points, so the body decides and the screen fills its opening.
  const body = composite ? sizeOf(composite) : { width: screen.width + sizing.leftWidth + sizing.rightWidth, height: screen.height + sizing.topHeight + sizing.bottomHeight };

  const pieces = (): Part[] => {
    if (composite) return [{ image: composite, x: 0, y: 0, ...body }];
    const [topLeft, topRight, bottomLeft, bottomRight] = [images.topLeft, images.topRight, images.bottomLeft, images.bottomRight].map(sizeOf);
    if (!topLeft || !topRight || !bottomLeft || !bottomRight) return [];
    const top = { x: topLeft.width, y: 0, width: body.width - topLeft.width - topRight.width, height: sizeOf(images.top).height };
    const bottomHeight = sizeOf(images.bottom).height;
    const bottom = { x: bottomLeft.width, y: body.height - bottomHeight, width: body.width - bottomLeft.width - bottomRight.width, height: bottomHeight };
    const left = { x: 0, y: topLeft.height, width: sizeOf(images.left).width, height: body.height - topLeft.height - bottomLeft.height };
    const rightWidth = sizeOf(images.right).width;
    const right = { x: body.width - rightWidth, y: topRight.height, width: rightWidth, height: body.height - topRight.height - bottomRight.height };
    const placed: [string | undefined, Box][] = [
      [images.topLeft, { x: 0, y: 0, ...topLeft }],
      [images.topRight, { x: body.width - topRight.width, y: 0, ...topRight }],
      [images.bottomLeft, { x: 0, y: body.height - bottomLeft.height, ...bottomLeft }],
      [images.bottomRight, { x: body.width - bottomRight.width, y: body.height - bottomRight.height, ...bottomRight }],
      [images.top, top],
      [images.bottom, bottom],
      [images.left, left],
      [images.right, right],
    ];
    return placed.flatMap(([image, box]) => (image ? [{ image, ...box }] : []));
  };

  const buttons = inputs.map(({ image, onTop, anchor, align, offsets, accessibilityTitle: name, usagePage: page, usage }) => {
    const drawn = sizeOf(image);
    // Some of Apple's button pictures lie across the edge they belong to.
    const across = !onTop && (anchor === "left" || anchor === "right" ? drawn.width > drawn.height : drawn.height > drawn.width);
    const size = across ? { width: drawn.height, height: drawn.width } : drawn;
    const { x, y } = offsets.rollover;
    // Along its edge a button is placed by its side, across the edge by its middle.
    const along = (length: number, own: number, offset: number) => (align === "center" ? (length - own) / 2 : align === "trailing" ? length - own : 0) + offset;
    const box = {
      left: { x: x - size.width / 2, y: along(body.height, size.height, y) },
      right: { x: body.width + x - size.width / 2, y: along(body.height, size.height, y) },
      top: { x: along(body.width, size.width, x), y: y - size.height / 2 },
      // Only the home button, which lies on the body.
      bottom: { x: along(body.width, size.width, x), y: body.height + y },
    }[anchor];
    return { onTop, part: { image, ...box, ...size }, input: { name, page, usage } };
  });
  const parts = [...buttons.filter(({ onTop }) => !onTop).map(({ part }) => part), ...pieces(), ...buttons.filter(({ onTop }) => onTop).map(({ part }) => part)];

  const x = Math.min(0, ...parts.map((part) => part.x));
  const y = Math.min(0, ...parts.map((part) => part.y));
  return {
    width: Math.max(body.width, ...parts.map((part) => part.x + part.width)) - x,
    height: Math.max(body.height, ...parts.map((part) => part.y + part.height)) - y,
    screen: { x: sizing.leftWidth - x, y: sizing.topHeight - y, width: body.width - sizing.leftWidth - sizing.rightWidth, height: body.height - sizing.topHeight - sizing.bottomHeight },
    buttons: buttons.map(({ input, part }) => ({ ...input, x: part.x - x, y: part.y - y, width: part.width, height: part.height })),
    parts: parts.map((part) => ({ ...part, x: part.x - x, y: part.y - y })),
  };
}

/** Draws PDF pictures into one PNG with the Mac's own AppKit and prints it as base64: a browser shows no PDF as a picture. */
const DRAW_SCRIPT = `
ObjC.import("AppKit");
function run([input]) {
  const { width, height, scale, parts } = JSON.parse(input);
  const picture = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, Math.round(width * scale), Math.round(height * scale), 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0);
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(picture));
  for (const part of parts) {
    const image = $.NSImage.alloc.initWithContentsOfFile(part.file);
    const box = $.NSMakeRect(part.x * scale, (height - part.y - part.height) * scale, part.width * scale, part.height * scale);
    image.drawInRectFromRectOperationFraction(box, $.NSZeroRect, $.NSCompositingOperationSourceOver, 1);
  }
  $.NSGraphicsContext.currentContext.flushGraphics;
  return picture.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).base64EncodedStringWithOptions(0).js;
}`;

interface BezelOptions {
  execFile: ExecFileFn;
  readFile: FileSystemPort["readFile"];
}

/** The body Device Hub draws around a panel of this size; null when Xcode has no picture for it. */
export async function drawBezel({ execFile, readFile }: BezelOptions, deviceType: string, panel: Size): Promise<SimulatorBezel | null> {
  const listed = await execFile("xcrun", ["simctl", "list", "devicetypes", "--json"], { timeout: 10_000, maxBuffer: 10_000_000 });
  const bundle = deviceTypesSchema.parse(JSON.parse(listed.stdout)).devicetypes.find(({ identifier }) => identifier === deviceType)?.bundlePath;
  if (!bundle) return null;
  const resources = path.join(bundle, "Contents", "Resources");
  const capabilities = await execFile("plutil", ["-extract", "capabilities.displays", "json", "-o", "-", path.join(resources, "capabilities.plist")], { timeout: 5000 });
  const display = displaysSchema.parse(JSON.parse(capabilities.stdout)).find(({ width, height, chromeIdentifier }) => chromeIdentifier && width === panel.width && height === panel.height);
  if (!display?.chromeIdentifier) return null;

  const chromeResources = path.join(CHROME_DIR, `${display.chromeIdentifier.split(".").at(-1)}.devicechrome`, "Contents", "Resources");
  const chrome = chromeSchema.parse(JSON.parse(await readFile(path.join(chromeResources, "chrome.json"))));
  const fileOf = (image: string) => path.join(chromeResources, `${image}.pdf`);
  const { composite, topLeft, top, topRight, right, bottomRight, bottom, bottomLeft, left } = chrome.images;
  const body = composite ? [composite] : [topLeft, top, topRight, right, bottomRight, bottom, bottomLeft, left].filter((name) => name !== undefined);
  const names = [...new Set([...body, ...chrome.inputs.map(({ image }) => image)])];
  const sizes = new Map(
    await Promise.all(
      names.map(async (name) => {
        const { stdout } = await execFile("sips", ["-g", "pixelWidth", "-g", "pixelHeight", fileOf(name)], { timeout: 10_000 });
        const [width, height] = [/pixelWidth: (\d+)/, /pixelHeight: (\d+)/].map((pattern) => Number(pattern.exec(stdout)?.[1] ?? 0));
        return [name, { width: width ?? 0, height: height ?? 0 }] as const;
      }),
    ),
  );
  const scale = display.scale ?? 1;
  const { parts, screen, buttons, width, height } = layoutBezel(chrome, sizes, { width: panel.width / scale, height: panel.height / scale });

  const draw = async (size: Size, drawn: (Box & { file: string })[]) => {
    const input = JSON.stringify({ ...size, scale: DRAWN_SCALE, parts: drawn });
    const { stdout } = await execFile("osascript", ["-l", "JavaScript", "-e", DRAW_SCRIPT, input], { timeout: DRAW_TIMEOUT_MS, maxBuffer: 50_000_000 });
    return `data:image/png;base64,${stdout.trim()}`;
  };
  const mask = display.framebufferMaskIdentifier;
  const opening = { width: screen.width, height: screen.height };
  const [image, outline] = await Promise.all([
    draw({ width, height }, parts.map(({ image: name, ...box }) => ({ ...box, file: fileOf(name) }))),
    mask ? draw(opening, [{ x: 0, y: 0, ...opening, file: path.join(resources, `${mask}.pdf`) }]) : null,
  ]);
  return { image, mask: outline, width, height, screen, buttons };
}
