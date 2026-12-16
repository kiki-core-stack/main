import * as kitPaths from '@kikiutils/scripts-kit/constants/paths';
import { logger } from '@kikiutils/scripts-kit/logger';
import { pickNamed } from '@kikiutils/scripts-kit/prompt';
import type { Path } from '@kikiutils/shared/classes/path';

import * as paths from '../constants/paths';

export interface Repo {
    dir: Path;
    name: string;
}

export const mainRepo: Repo = {
    dir: kitPaths.projectDir,
    name: 'main',
};

/**
 * Repositories next to main in the project directory, in dependency order: repos/ pins pack and pack-rs, and KCS's
 * management-backend merges base-backend.
 */
export const siblingRepoNames = [
    'pack',
    'pack-rs',
    'base-backend',
    'infra-services',
];

/**
 * Repositories cloned under repos/, by directory name, sorted. Directories that are not Git repositories are skipped with a warning.
 */
export async function listRepos() {
    const repos: Repo[] = [];
    for (const entry of await paths.reposDir.readdir({ withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = paths.reposDir.join(entry.name);
        if (await dir.join('.git').exists()) {
            repos.push({
                dir,
                name: entry.name,
            });
        } else logger.warn(`Skipped repos/${entry.name}: not a Git repository`);
    }

    return repos.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The sibling repositories cloned next to main, in the order of siblingRepoNames.
 */
export async function listSiblingRepos() {
    const repos: Repo[] = [];
    for (const name of siblingRepoNames) {
        const dir = kitPaths.projectDir.join('..', name);
        if (await dir.join('.git').exists()) {
            repos.push({
                dir,
                name,
            });
        }
    }

    return repos;
}

/**
 * Picks the named repositories, in the given order, or all of them when no name is given.
 */
export function selectRepos<T extends Repo>(repos: T[], names: string[]) {
    if (!names.length) return repos;
    return pickNamed(
        repos,
        names,
        {
            key: ({ name }) => name,
            message: 'Repositories',
        },
    );
}
