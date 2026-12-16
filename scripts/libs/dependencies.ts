import { runInherited } from '@kikiutils/scripts-kit/exec';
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

import type { Repo } from './repos';
import {
    listRepos,
    mainRepo,
} from './repos';

/**
 * Runs the named script in each repository under repos/ that has one, and then in main. Stops at the first failure. The
 * scripts read .env.development.local, so render the development profile first.
 */
export async function runDependencyScripts(scriptName: 'install-dependencies.sh' | 'upgrade-dependencies.sh', args: string[] = []) {
    // main last: its upgrade with -c removes the node_modules this script runs from.
    for (const { dir, name } of [
        ...await listRepos(),
        mainRepo,
    ]) {
        const scriptPath = dir.join(scriptName);
        if (!await scriptPath.isFile()) continue;
        logger.info(`Running ${scriptName} in ${name}...`);
        await runInherited({ cwd: dir.value })`bash ${scriptPath.value} ${args}`;

        logger.success(`Finished ${scriptName} in ${name}`);
    }
}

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

/**
 * Commits the repository's dependency upgrades as "chore: upgrade deps", after a fast-forward pull. Skipped, with a
 * warning, when it has staged changes, cannot be fast-forwarded, or a manifest changes more than dependency versions.
 */
export async function commitDependencyUpgrades({ dir, name }: Repo) {
    const git = execa({ cwd: dir.value });
    if ((await git({ reject: false })`git diff --cached --quiet`).failed) {
        logger.warn(`Skipped ${name}: has staged changes`);
        return;
    }

    if ((await git({ reject: false })`git pull --ff-only --quiet`).failed) {
        logger.warn(`Skipped ${name}: cannot be fast-forwarded`);
        return;
    }

    // Modified only: a deleted manifest cannot be compared, and a deleted lockfile is no upgrade.
    const { stdout } = await git`git diff --name-only --diff-filter=M -z`;
    const files = stdout.split('\0').filter((file) => dependencyFilePattern.test(file));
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
            logger.warn(`Skipped ${name}: ${file} changes more than dependency versions or does not parse`);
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
