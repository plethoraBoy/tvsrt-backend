/**
 * Copy the canonical `brand/` library into each app's local asset folder.
 *
 * Run from anywhere with Node >= 20:
 *   node packages/brand/scripts/sync-brand-assets.mjs
 * or, once the workspace is installed:
 *   yarn workspace @restaurant-pos/brand sync:assets
 *
 * Idempotent: re-running overwrites synced files with the canonical versions.
 * Source folders are never modified, and exact filenames/subfolders are kept.
 */
import { cp, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "../../..");
const canonicalRoot = path.join(repositoryRoot, "brand");

// `source/` holds the original supplied vector for provenance only; it is not
// copied into app bundles. Everything an app needs lives in these folders.
const canonicalDirectories = ["svg", "png", "icons"];
const canonicalFiles = ["brand.config.json"];

const targets = [
  "../pos-web/public/brand",
  "apps/desktop/assets/brand",
  "apps/mobile/assets/brand",
];

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function sync() {
  for (const directory of canonicalDirectories) {
    const source = path.join(canonicalRoot, directory);
    if (!(await exists(source))) {
      throw new Error(`Canonical brand directory is missing: ${source}`);
    }
  }
  for (const file of canonicalFiles) {
    const source = path.join(canonicalRoot, file);
    if (!(await exists(source))) {
      throw new Error(`Canonical brand file is missing: ${source}`);
    }
  }

  for (const relativeTarget of targets) {
    const targetRoot = path.join(repositoryRoot, relativeTarget);
    await mkdir(targetRoot, { recursive: true });

    for (const directory of canonicalDirectories) {
      await cp(path.join(canonicalRoot, directory), path.join(targetRoot, directory), {
        recursive: true,
        force: true,
      });
    }
    for (const file of canonicalFiles) {
      await cp(path.join(canonicalRoot, file), path.join(targetRoot, file), { force: true });
    }

    console.log(`Synced canonical brand assets -> ${relativeTarget}`);
  }
}

sync().catch((error) => {
  console.error(`Brand asset sync failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
