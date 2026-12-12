// Usage: scripts/kit/run.sh scripts/update-pack-sha.ts

import { parseEnv } from 'node:util';

import { Command } from '@commander-js/extra-typings';
import { updateTextFile } from '@kikiutils/scripts-kit/files';
import { logger } from '@kikiutils/scripts-kit/logger';
import { execa } from 'execa';
import type { PackageJson } from 'type-fest';

import { getProfilePaths } from './libs/profile';
import { listRepos } from './libs/repos';

const cargoDependencyPattern = /^kcs-project-pack\s*=.*$/m;
const cargoRevPattern = /\brev\s*=\s*"[^"]*"/;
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
    const matches = new Set((peeledEntries.length ? peeledEntries : entries).map(([revision]) => revision));
    if (matches.size !== 1) throw new Error(`${remoteUrl}: PACK_GIT_REF ${ref} matches ${matches.size} revisions; set it to a full commit SHA or an unambiguous ref`);
    const [revision] = matches;
    logger.info(`${remoteUrl}: ${revision}`);
    return revision!;
}

const envText = await getProfilePaths('development').envPath.readFileIfExists('utf8');
if (envText === undefined) throw new Error('profiles/development/.env not found; copy it from .env.example and fill in the values');
const packGitRef = parseEnv(envText).PACK_GIT_REF;
if (!packGitRef) throw new Error('PACK_GIT_REF must be set in profiles/development/.env');

for (const { dir, name } of await listRepos()) {
    const packageJsonPath = dir.join('package.json');
    const packageJsonText = await packageJsonPath.readFileIfExists('utf8');
    if (packageJsonText !== undefined) {
        const manifest = JSON.parse(packageJsonText) as PackageJson;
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
    const dependencyLine = (await cargoTomlPath.readFileIfExists('utf8'))?.match(cargoDependencyPattern)?.[0];
    const remoteUrl = dependencyLine?.match(/\bgit\s*=\s*"([^"]+)"/)?.[1];
    // A path or version dependency has no revision to pin.
    if (dependencyLine && remoteUrl && cargoRevPattern.test(dependencyLine)) {
        const revision = await getRevision(remoteUrl, packGitRef);
        const updated = await updateTextFile(cargoTomlPath, (content) => content.replace(cargoDependencyPattern, (line) => line.replace(cargoRevPattern, `rev = "${revision}"`)));
        if (updated) logger.info(`Updated ${name}/Cargo.toml`);
    }
}

logger.success(`Pinned the pack dependencies to PACK_GIT_REF ${packGitRef}`);
