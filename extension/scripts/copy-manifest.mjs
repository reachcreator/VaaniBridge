// Copies manifest.json into dist/ after vite build (cross-platform)
import { copyFileSync } from "node:fs";
copyFileSync("manifest.json", "dist/manifest.json");
console.log("manifest.json copied to dist/");
