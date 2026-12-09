// Usage: scripts/kit/run.sh scripts/update-pack-sha.ts

import { parseEnv } from 'node:util';

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import { execa } from 'execa';
import type { PackageJson } from 'type-fest';

import { getProfilePaths } from './libs/profile';
import { listRepos } from './libs/repos';

const cargoDependencyPattern = /^kcs-project-pack\s*=.*$/m;
const packageName = '@kcs-project/pack';

new Command().description(`Pins ${packageName} in each repository's package.json and kcs-project-pack in its Cargo.toml to the commit that PACK_GIT_REF of the development profile points to; run install-all-dependencies.sh afterwards.`).parse();

const revisions = new Map<string, Promise<string>>();

// Once per remote, as the repositories share it.
async function getRevision(remoteUrl: string, ref: string) {
    if (!revisions.has(remoteUrl)) revisions.set(remoteUrl, resolveRevision(remoteUrl, ref));
    return await revisions.get(remoteUrl)!;
}

async function resolveRevision(remoteUrl: string, ref: string) {
    if (/^[\da-f]{40}$/.test(ref)) return ref;
    // The pattern alone does not match the peeled entry of an annotated tag.
    const { stdout } = await execa`git ls-remote ${remoteUrl} ${ref} ${`${ref}^{}`}`;
    const entries = stdout.split('\n').filter(Boolean).map((line) => line.split(/\s+/));
    // Annotated tags also list the tag object; pin the commit it points to (the peeled `^{}` entry).
    const peeledEntries = entries.filter(([, refName]) => refName?.endsWith('^{}'));
    const revisions = new Set((peeledEntries.length ? peeledEntries : entries).map(([revision]) => revision));
    if (revisions.size !== 1) throw new Error(`${remoteUrl}: PACK_GIT_REF ${ref} matches ${revisions.size} revisions; set it to a full commit SHA or an unambiguous ref`);
    const [revision] = revisions;
    logger.info(`${remoteUrl}: ${revision}`);
    return revision!;
}

const { envPath } = getProfilePaths('development');
if (!await envPath.isFile()) throw new Error('profiles/development/.env not found; copy it from .env.example and fill in the values');
const packGitRef = parseEnv(await envPath.readFile('utf8')).PACK_GIT_REF;
if (!packGitRef) throw new Error('PACK_GIT_REF must be set in profiles/development/.env');

for (const { dir, name } of await listRepos()) {
    const packageJsonPath = dir.join('package.json');
    if (await packageJsonPath.isFile()) {
        const manifest = JSON.parse(await packageJsonPath.readFile('utf8')) as PackageJson;
        const dependency = manifest.dependencies?.[packageName];
        if (dependency) {
            const [sourceUrl] = dependency.split('#');
            const remoteUrl = sourceUrl!.replace(/^git\+/, '').replace(/^github:/, 'https://github.com/');
            const updatedDependency = `${sourceUrl}#${await getRevision(remoteUrl, packGitRef)}`;
            if (updatedDependency !== dependency) {
                manifest.dependencies![packageName] = updatedDependency;
                await packageJsonPath.replaceFile(`${JSON.stringify(manifest, null, 2)}\n`);
                logger.info(`Updated ${name}/package.json`);
            }
        }
    }

    const cargoTomlPath = dir.join('Cargo.toml');
    if (await cargoTomlPath.isFile()) {
        const content = await cargoTomlPath.readFile('utf8');
        const dependencyLine = content.match(cargoDependencyPattern)?.[0];
        const remoteUrl = dependencyLine?.match(/\bgit\s*=\s*"([^"]+)"/)?.[1];
        // A path or version dependency has no revision to pin.
        if (dependencyLine && remoteUrl && /\brev\s*=\s*"[^"]*"/.test(dependencyLine)) {
            const revision = await getRevision(remoteUrl, packGitRef);
            const updatedLine = dependencyLine.replace(/\brev\s*=\s*"[^"]*"/, `rev = "${revision}"`);
            if (updatedLine !== dependencyLine) {
                await cargoTomlPath.replaceFile(content.replace(cargoDependencyPattern, () => updatedLine));
                logger.info(`Updated ${name}/Cargo.toml`);
            }
        }
    }
}

logger.success(`Pinned the pack dependencies to PACK_GIT_REF ${packGitRef}`);
