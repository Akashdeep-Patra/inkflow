import { uninstallInkflow } from "../src/server/uninstall.ts";

const result = await uninstallInkflow();
for (const item of result.removed) console.log(`Removed ${item}`);
for (const warning of result.warnings) console.error(warning);
console.log("Inkflow daemon, routing entries and runtime state are removed.");
console.log("Browser scenes are not touched. Remove the binary with your package manager.");
