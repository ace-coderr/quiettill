// Writes app/src/app/icon.svg from the Tektur Q (same paths as the on-page mark). npx tsx scripts/gen-icon.mts
import { writeFileSync } from "node:fs";
import { markPaths } from "../app/src/lib/wordmark.ts";
const m = markPaths(32);
writeFileSync("app/src/app/icon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="${m.plate}" fill="#000"/><path d="${m.q}" transform="${m.transform}" fill="#ff4a1c" fill-rule="evenodd"/></svg>\n`);
console.log("icon.svg written");
