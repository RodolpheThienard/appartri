#!/usr/bin/env node
/**
 * Versions and pushes the current state of main. Every push to main is a release.
 *
 *   npm run release              # patch: 0.3.0 → 0.3.1
 *   npm run release -- minor     # 0.3.0 → 0.4.0
 *   npm run release -- major     # 0.3.0 → 1.0.0
 *   npm run release -- 1.2.3     # explicit version
 *   npm run release -- minor --no-push
 *
 * Steps: checks (clean tree, on main, CHANGELOG [Unreleased] not empty), bumps VERSION,
 * package.json/package-lock.json, the README, ROADMAP.md and the version shown on the website,
 * moves [Unreleased] under the new version,
 * runs typecheck + unit tests, commits "Release vX.Y.Z", creates the annotated tag and pushes
 * main with the tag.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const REPO_URL = 'https://github.com/RodolpheThienard/appartri';

const args = process.argv.slice(2);
const push = !args.includes('--no-push');
const bump = args.find((a) => !a.startsWith('--')) ?? 'patch';

const run = (cmd, cmdArgs, opts = {}) =>
  execFileSync(cmd, cmdArgs, { cwd: root, encoding: 'utf8', stdio: opts.inherit ? 'inherit' : 'pipe' });
const read = (file) => readFileSync(resolve(root, file), 'utf8');
const write = (file, content) => writeFileSync(resolve(root, file), content);
const fail = (message) => {
  console.error(`release: ${message}`);
  process.exit(1);
};

// --- Checks ---------------------------------------------------------------
if (run('git', ['branch', '--show-current']).trim() !== 'main') fail('releases are made from main.');
if (run('git', ['status', '--porcelain']).trim()) fail('the working tree is not clean: commit or stash first.');

const current = read('VERSION').trim();
const semver = /^(\d+)\.(\d+)\.(\d+)$/;
const match = semver.exec(current);
if (!match) fail(`VERSION "${current}" is not semver.`);
const [major, minor, patch] = match.slice(1).map(Number);

let next;
if (bump === 'patch') next = `${major}.${minor}.${patch + 1}`;
else if (bump === 'minor') next = `${major}.${minor + 1}.0`;
else if (bump === 'major') next = `${major + 1}.0.0`;
else if (semver.test(bump)) next = bump;
else fail(`unknown bump "${bump}" (patch, minor, major or X.Y.Z).`);

if (run('git', ['tag', '--list', `v${next}`]).trim()) fail(`tag v${next} already exists.`);

const changelog = read('CHANGELOG.md');
const unreleased = /## \[Unreleased\]\n([\s\S]*?)(?=\n## \[)/.exec(changelog);
if (!unreleased) fail('CHANGELOG.md has no [Unreleased] section followed by a version.');
if (!unreleased[1].trim()) fail('CHANGELOG.md [Unreleased] is empty: describe the changes first.');

// --- Bump -----------------------------------------------------------------
const today = new Date().toISOString().slice(0, 10);
write('VERSION', `${next}\n`);
run('npm', ['version', next, '--no-git-tag-version', '--allow-same-version']);

write(
  'README.md',
  read('README.md')
    .replace(/badge\/version-[\d.]+-blue/, `badge/version-${next}-blue`)
    .replace(/Current version: \*\*[\d.]+\*\*/, `Current version: **${next}**`),
);

// Version shown on the website (refreshed from GitHub by the pages, this is their fallback).
const SITE_PAGES = ['website/index.html', 'website/roadmap/index.html'];
for (const page of SITE_PAGES) write(page, read(page).replace(/(data-version>)[\d.]+</g, `$1${next}<`));
write('ROADMAP.md', read('ROADMAP.md').replace(/Current version: \*\*[\d.]+\*\*/, `Current version: **${next}**`));

write(
  'CHANGELOG.md',
  changelog
    .replace('## [Unreleased]\n', `## [Unreleased]\n\n## [${next}] - ${today}\n`)
    .replace(
      /\[Unreleased\]: .*\n/,
      `[Unreleased]: ${REPO_URL}/compare/v${next}...HEAD\n[${next}]: ${REPO_URL}/compare/v${current}...v${next}\n`,
    ),
);

// --- Verify, commit, tag, push ---------------------------------------------
console.log(`release: ${current} → ${next}, running typecheck and unit tests…`);
try {
  run('npm', ['run', 'compile'], { inherit: true });
  run('npm', ['test'], { inherit: true });
} catch {
  run('git', ['checkout', '--', '.']);
  fail('checks failed, version bump reverted.');
}

run('git', ['add', 'VERSION', 'package.json', 'package-lock.json', 'README.md', 'CHANGELOG.md', 'ROADMAP.md', ...SITE_PAGES]);
run('git', ['commit', '-m', `Release v${next}`]);
run('git', ['tag', '-a', `v${next}`, '-m', `v${next}`]);
console.log(`release: committed and tagged v${next}.`);
// The local build (.output/firefox-mv3, loaded in Firefox) and the AMO archives get the new version.
run('npm', ['run', 'zip'], { inherit: true });
console.log(`release: built .output/firefox-mv3 and .output/appartri-${next}-firefox.zip.`);

if (push) {
  run('git', ['push', 'origin', 'main', '--follow-tags'], { inherit: true });
  console.log(`release: pushed v${next}.`);
} else {
  console.log('release: not pushed (--no-push). Push with: git push origin main --follow-tags');
}
