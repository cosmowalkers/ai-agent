import { copyFile, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Next 16.4.6 passes Windows path separators to its static segment filename
// encoder. The router requests __next.login.__PAGE__.txt, but the export contains
// __next.login/__PAGE__.txt. Keep the expected flat files alongside those exports.
// When Next exports flat names itself, this script has nothing to copy.
const output = fileURLToPath(new URL("../out/", import.meta.url));
let copied = 0;

async function copySegments(directory, routeDirectory, parts) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const source = join(directory, entry.name);
    const filenameParts = [...parts, entry.name];
    if (entry.isDirectory()) {
      await copySegments(source, routeDirectory, filenameParts);
    } else if (entry.isFile() && entry.name.endsWith(".txt")) {
      const destination = join(routeDirectory, filenameParts.join("."));
      const existing = await readFile(destination).catch((error) => {
        if (error.code !== "ENOENT") throw error;
        return null;
      });
      if (existing) {
        if (!existing.equals(await readFile(source))) {
          throw new Error(`Conflicting static segment: ${destination}`);
        }
      } else {
        await copyFile(source, destination);
        copied++;
      }
    }
  }
}

async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = join(directory, entry.name);
    if (entry.name.startsWith("__next.")) {
      await copySegments(child, directory, [entry.name]);
    } else if (entry.name !== "_next") {
      await walk(child);
    }
  }
}

await walk(output);
console.log(`Static export: normalized ${copied} segment file(s).`);
