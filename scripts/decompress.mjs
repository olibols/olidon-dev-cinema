/** woff2 -> sfnt, so opentype.js can parse the outlines. */
import { readFileSync, writeFileSync } from "node:fs";
import wawoff from "wawoff2";

const [, , src, dest] = process.argv;
const out = await wawoff.decompress(readFileSync(src));
writeFileSync(dest, Buffer.from(out));
