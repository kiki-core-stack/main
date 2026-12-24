// Usage: scripts/kit/run.sh scripts/commit-all-dependency-upgrades.ts

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import {
    attempt,
    isPlainObject,
} from 'es-toolkit';
import { execa } from 'execa';
import {
    objectEntries,
    objectValues,
} from 'ts-extras';
import type { UnknownRecord } from 'type-fest';

import type { Repo } from './libs/repos';
import {
    listRepos,
    mainRepo,
} from './libs/repos';

const commitMessage = 'chore: upgrade deps';
const dependencyFilePattern = /(?:^|\/)(?:Cargo\.lock|Cargo\.toml|bun\.lock|package\.json|pnpm-lock\.yaml)$/;
const manifestFilePattern = /(?:^|\/)(?:Cargo\.toml|package\.json)$/;
const packageJsonSections = [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
    'overrides',
];

const cargoSections = [
    'dependencies',
    'dev-dependencies',
    'build-dependencies',
];

const skippedNames: string[] = [];

new Command().description(`Commits dependency upgrades in main and every repository under repos/ as "${commitMessage}", after a fast-forward pull. A repository is skipped when it has staged changes or a deleted manifest or lockfile, cannot be fast-forwarded, or a manifest changes more than dependency versions; the others are still committed, then the command fails.`).parse();

async function commitRepo({ dir, name }: Repo) {
    const git = execa({ cwd: dir.value });
    if ((await git({ reject: false })`git diff --cached --quiet`).failed) {
        skip(name, 'has staged changes');
        return;
    }

    if ((await git({ reject: false })`git pull --ff-only --quiet`).failed) {
        skip(name, 'cannot be fast-forwarded');
        return;
    }

    // An upgrade that failed halfway leaves its lockfile deleted.
    const { stdout: deleted } = await git`git diff --name-only --diff-filter=D -z`;
    const deletedFiles = deleted.split('\0').filter((file) => dependencyFilePattern.test(file));
    if (deletedFiles.length) {
        skip(name, `${deletedFiles.join(', ')} deleted`);
        return;
    }

    const { stdout: modified } = await git`git diff --name-only --diff-filter=M -z`;
    const files = modified.split('\0').filter((file) => dependencyFilePattern.test(file));
    if (!files.length) {
        logger.info(`${name} has no dependency changes`);
        return;
    }

    for (const file of files.filter((file) => manifestFilePattern.test(file))) {
        const { stdout: original } = await git`git show HEAD:${file}`;
        const current = await dir.join(file).readFile('utf8');
        // A manifest that no longer parses is not a version-only change either.
        const [, versionOnly] = attempt(() => Bun.deepEquals(normalizeManifest(file, original), normalizeManifest(file, current)));
        if (!versionOnly) {
            skip(name, `${file} changes more than dependency versions or does not parse`);
            return;
        }
    }

    // Only these paths, even if something else gets staged meanwhile.
    await git`git commit --quiet --only -m ${commitMessage} -- ${files}`;
    logger.success(`Committed dependency upgrades in ${name}`);
}

function normalizeCargoDependencies(table: unknown) {
    if (!isPlainObject(table)) return;
    for (const section of cargoSections) {
        const dependencies: unknown = table[section];
        if (!isPlainObject(dependencies)) continue;
        for (const [name, spec] of objectEntries(dependencies)) {
            dependencies[name] = isPlainObject(spec)
                ? Object.fromEntries(objectEntries(spec).filter(([key]) => ![
                    'branch',
                    'rev',
                    'tag',
                    'version',
                ].includes(key)))
                : stripVersion(spec);
        }
    }
}

// Keeps everything but the versions and git revisions in dependency specs, so a manifest whose normalized form is unchanged only changed those.
function normalizeManifest(file: string, text: string) {
    if (file.endsWith('Cargo.toml')) {
        const manifest = Bun.TOML.parse(text) as UnknownRecord;
        normalizeCargoDependencies(manifest);
        normalizeCargoDependencies(manifest.workspace);
        for (const target of objectValues(manifest.target ?? {})) normalizeCargoDependencies(target);
        return manifest;
    }

    const manifest = JSON.parse(text) as UnknownRecord;
    for (const section of packageJsonSections) manifest[section] = stripVersions(manifest[section]);
    if (isPlainObject(manifest.pnpm)) manifest.pnpm.overrides = stripVersions(manifest.pnpm.overrides);
    if (typeof manifest.packageManager === 'string') manifest.packageManager = manifest.packageManager.split('@')[0];
    return manifest;
}

function skip(name: string, reason: string) {
    logger.warn(`Skipped ${name}: ${reason}`);
    skippedNames.push(name);
}

// Keeps the kind of spec and its source, so a range turned into a git or link source is not a version change.
function stripVersion(spec: unknown) {
    return typeof spec === 'string' ? spec.replace(/#.*$/, '#').replaceAll(/\d+(?:\.[\w-]+)*/g, '0') : spec;
}

function stripVersions(section: unknown) {
    return isPlainObject(section)
        ? Object.fromEntries(objectEntries(section).map(([name, spec]) => [
            name,
            stripVersion(spec),
        ]))
        : section;
}

// Sequential, so each repository's lines stay together.
for (const repo of [
    mainRepo,
    ...await listRepos(),
]) await commitRepo(repo);

if (skippedNames.length) throw new Error(`Skipped ${skippedNames.join(', ')}; resolve them in each repository and rerun`);

logger.success('Done');
