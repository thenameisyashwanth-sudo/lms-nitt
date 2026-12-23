// Tiles screenshots into one picture: node tests/sheet.mjs <out.png> <columnWidth> <maxHeight> <shots...>
import sharp from "sharp";
const [out, w, maxH, ...files] = process.argv.slice(2);
const width = Number(w), gap = 12;
const tiles = await Promise.all(files.map(async (f) => {
  const { data, info } = await sharp(f).resize({ width }).toBuffer({ resolveWithObject: true });
  const height = Math.min(info.height, Number(maxH));
  return { height, input: await sharp(data).extract({ left: 0, top: 0, width: info.width, height }).toBuffer() };
}));
await sharp({ create: { width: files.length * (width + gap) - gap, height: Math.max(...tiles.map((t) => t.height)), channels: 3, background: "#c0c" } })
  .composite(tiles.map((t, i) => ({ input: t.input, left: i * (width + gap), top: 0 }))).png().toFile(out);
