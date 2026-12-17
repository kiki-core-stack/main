// Usage: scripts/kit/run.sh scripts/update-pack-sha.ts [--local]

import { parseEnv } from 'node:util';

import { Command } from '@commander-js/extra-typings';
import * as kitPaths from '@kikiutils/scripts-kit/constants/paths';
import { updateTextFile } from '@kikiutils/scripts-kit/files';
import { logger } from '@kikiutils/scripts-kit/logger';
import type { Path } from '@kikiutils/shared/classes/path';
import { execa } from 'execa';
import type { PackageJson } from 'type-fest';

import { getProfilePaths } from './libs/profile';
import {
    listRepos,
    listSiblingRepos,
} from './libs/repos';

const cargoDependencyPattern = /^kcs-project-pack\s*=.*$/m;
const cargoGitSourcePattern = /\bgit\s*=\s*"[^"]*"\s*,\s*rev\s*=\s*"[^"]*"/;
const cargoRevPattern = /\brev\s*=\s*"[^"]*"/;
const packageName = '@kcs-project/pack';
const packDir = kitPaths.projectDir.join('..', 'pack');
const packRsDir = kitPaths.projectDir.join('..', 'pack-rs');

const options = new Command()
    .description(`Pins ${packageName} in each repository's package.json and kcs-project-pack in its Cargo.toml to the commit that PACK_GIT_REF of the development profile points to; run install-all-dependencies.sh afterwards. A local dependency left by --local is first restored to the source committed at HEAD.`)
    .option('--local', 'point the dependencies at the pack and pack-rs checkouts next to main instead, while changing pack together with the repositories')
    .parse()
    .opts();

const revisions = new Map<string, Promise<string>>();

// Once per remote, as the repositories share it.
async function getRevision(remoteUrl: string, ref: string) {
    if (!revisions.has(remoteUrl)) revisions.set(remoteUrl, resolveRevision(remoteUrl, ref));
    return await revisions.get(remoteUrl)!;
}

// --local overwrites the source URL, so restoring takes it from the committed manifest.
async function readCommittedFile(dir: Path, file: string) {
    const { stdout } = await execa({ cwd: dir.value })`git show HEAD:${file}`;
    return stdout;
}

async function resolveRevision(remoteUrl: string, ref: string) {
    // The pattern alone does not match the peeled entry of an annotated tag.
    const { stdout } = await execa`git ls-remote ${remoteUrl} ${ref} ${`${ref}^{}`}`;
    const entries = stdout.split('\n').filter(Boolean).map((line) => line.split(/\s+/));
    // Annotated tags also list the tag object; pin the commit it points to (the peeled `^{}` entry).
    const peeledEntries = entries.filter(([, refName]) => refName?.endsWith('^{}'));
    const matches = new Set((peeledEntries.length ? peeledEntries : entries).map(([revision]) => revision));
    if (matches.size !== 1) throw new Error(`${remoteUrl}: PACK_GIT_REF ${ref} matches ${matches.size} revisions; set it to an unambiguous branch or tag`);
    const [revision] = matches;
    logger.info(`${remoteUrl}: ${revision}`);
    return revision!;
}

let packGitRef: string | undefined;
if (!options.local) {
    const envText = await getProfilePaths('development').envPath.readFileIfExists('utf8');
    if (envText === undefined) throw new Error('profiles/development/.env not found; copy it from .env.example and fill in the values');
    packGitRef = parseEnv(envText).PACK_GIT_REF;
    if (!packGitRef) throw new Error('PACK_GIT_REF must be set in profiles/development/.env');
    // pack and pack-rs share the ref, and a commit SHA exists in only one of them.
    if (/^[\da-f]{40}$/i.test(packGitRef)) throw new Error('PACK_GIT_REF must be HEAD, a branch or a tag, not a commit SHA: pack and pack-rs share it');
} else if (!await packDir.exists() || !await packRsDir.exists()) {
    throw new Error(`--local needs the pack and pack-rs checkouts at ${packDir.value} and ${packRsDir.value}`);
}

// Siblings too: base-backend consumes pack as well.
for (const { dir, name } of [
    ...await listSiblingRepos(),
    ...await listRepos(),
]) {
    const packageJsonPath = dir.join('package.json');
    const packageJsonText = await packageJsonPath.readFileIfExists('utf8');
    if (packageJsonText !== undefined) {
        const manifest = JSON.parse(packageJsonText) as PackageJson;
        let dependency = manifest.dependencies?.[packageName];
        if (dependency) {
            let updatedDependency: string;
            if (options.local) updatedDependency = `link:${dir.relative(packDir).value}`;
            else {
                if (dependency.startsWith('link:')) {
                    const committedManifest = JSON.parse(await readCommittedFile(dir, 'package.json')) as PackageJson;
                    dependency = committedManifest.dependencies?.[packageName];
                    if (!dependency || dependency.startsWith('link:')) throw new Error(`${name}/package.json: HEAD has no git source of ${packageName} to restore; set it by hand`);
                }

                const [sourceUrl] = dependency.split('#');
                const remoteUrl = sourceUrl!.replace(/^git\+/, '').replace(/^github:/, 'https://github.com/');
                updatedDependency = `${sourceUrl}#${await getRevision(remoteUrl, packGitRef!)}`;
            }

            if (updatedDependency !== manifest.dependencies![packageName]) {
                manifest.dependencies![packageName] = updatedDependency;
                await packageJsonPath.replaceFile(`${JSON.stringify(manifest, null, 2)}\n`);
                logger.info(`Updated ${name}/package.json`);
            }
        }
    }

    const cargoTomlPath = dir.join('Cargo.toml');
    const cargoToml = await cargoTomlPath.readFileIfExists('utf8');
    let dependencyLine = cargoToml?.match(cargoDependencyPattern)?.[0];
    if (!dependencyLine) continue;
    let updatedLine: string | undefined;
    if (options.local) {
        if (cargoGitSourcePattern.test(dependencyLine)) updatedLine = dependencyLine.replace(cargoGitSourcePattern, `path = "${dir.relative(packRsDir).value}"`);
    } else {
        const localPathPattern = /\bpath\s*=\s*"[^"]*"/;
        if (localPathPattern.test(dependencyLine)) {
            // Only the source is restored, so features changed during local development stay.
            const committedSource = (await readCommittedFile(dir, 'Cargo.toml')).match(cargoDependencyPattern)?.[0].match(cargoGitSourcePattern)?.[0];
            if (!committedSource) throw new Error(`${name}/Cargo.toml: HEAD has no git source of kcs-project-pack to restore; set it by hand`);
            dependencyLine = dependencyLine.replace(localPathPattern, committedSource);
        }

        // A version dependency has no revision to pin.
        const remoteUrl = dependencyLine.match(/\bgit\s*=\s*"([^"]+)"/)?.[1];
        if (remoteUrl && cargoRevPattern.test(dependencyLine)) updatedLine = dependencyLine.replace(cargoRevPattern, `rev = "${await getRevision(remoteUrl, packGitRef!)}"`);
    }

    if (updatedLine && await updateTextFile(cargoTomlPath, (content) => content.replace(cargoDependencyPattern, () => updatedLine))) logger.info(`Updated ${name}/Cargo.toml`);
}

logger.success(options.local ? 'Pointed the pack dependencies at the local pack and pack-rs; run install-all-dependencies.sh, and update-pack-sha.sh without --local to restore the git pins' : `Pinned the pack dependencies to PACK_GIT_REF ${packGitRef}`);
