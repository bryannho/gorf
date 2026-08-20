#!/usr/bin/env node
/**
 * Applies small, unavoidable fixes to third-party sources in node_modules.
 *
 * Runs from `postinstall`, so a fresh `npm install` doesn't silently reintroduce a
 * broken native build. Idempotent: each patch checks for its own result first.
 *
 * Hand-rolled rather than pulling in `patch-package` — CLAUDE.md asks whether a
 * dependency survives "can we hand-roll this in 40 lines?", and this one doesn't.
 *
 * Every entry here is a liability. When upstream ships a real fix, delete the entry
 * and bump the package instead of carrying this forever.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const patches = [
  {
    // Xcode 26.3's Swift reports `abs(x) <= someDouble` as "type of expression is
    // ambiguous without a type annotation", even though both sides are explicitly
    // Double. `.magnitude` is the same value with no overload set to resolve.
    //
    // Blocks every native iOS build on Expo SDK 57 + Xcode 26.3. 57.0.4 is the
    // newest expo-modules-jsi, so there is no upstream release to move to yet.
    name: 'expo-modules-jsi: Swift 26.3 abs() ambiguity',
    file: 'node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI/Coding/JavaScriptCodable+Date.swift',
    find: 'guard milliseconds.isFinite, abs(milliseconds) <= maxJavaScriptDateMilliseconds else {',
    replace: 'guard milliseconds.isFinite, milliseconds.magnitude <= maxJavaScriptDateMilliseconds else {',
  },
];

let applied = 0;
let skipped = 0;

for (const patch of patches) {
  const path = join(root, patch.file);

  if (!existsSync(path)) {
    // The package may not be installed (or may have been renamed upstream).
    console.log(`patch-upstream: skipped "${patch.name}" — file not found`);
    skipped += 1;
    continue;
  }

  const source = readFileSync(path, 'utf8');

  if (source.includes(patch.replace)) {
    skipped += 1;
    continue;
  }

  if (!source.includes(patch.find)) {
    // Upstream changed the line. Say so loudly rather than pretending it worked —
    // a silently-unapplied patch shows up much later as a confusing build failure.
    console.warn(
      `patch-upstream: "${patch.name}" no longer matches. ` +
        'Upstream may have fixed it — verify a native build, then remove this entry.',
    );
    skipped += 1;
    continue;
  }

  writeFileSync(path, source.replace(patch.find, patch.replace));
  console.log(`patch-upstream: applied "${patch.name}"`);
  applied += 1;
}

if (applied > 0 || process.env.VERBOSE) {
  console.log(`patch-upstream: ${applied} applied, ${skipped} already current or skipped`);
}
