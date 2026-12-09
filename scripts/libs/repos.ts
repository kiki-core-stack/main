import { logger } from '@kikiutils/scripts-kit/logger';
import type { Path } from '@kikiutils/shared/classes/path';

import * as paths from '../constants/paths';

export interface Repo {
    dir: Path;
    name: string;
}

export const mainRepo: Repo = {
    dir: paths.main.dir,
    name: 'main',
};

/**
 * Repositories cloned under repos/, by directory name, sorted. Directories that are not Git repositories are skipped with a warning.
 */
export async function listRepos() {
    const repos: Repo[] = [];
    for (const entry of await paths.main.reposDir.readdir({ withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = paths.main.reposDir.join(entry.name);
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
 * Picks the named repositories, in the given order, or all of them when no name is given.
 */
export function selectRepos<T extends Repo>(repos: T[], names: string[]) {
    if (!names.length) return repos;
    // A repeated name would run two jobs in the same checkout.
    names = [...new Set(names)];
    const unknown = names.filter((name) => !repos.some((repo) => repo.name === name));
    if (unknown.length) throw new Error(`Unknown repositories: ${unknown.join(', ')}; choose from ${repos.map(({ name }) => name).join(', ')}.`);
    return names.map((name) => repos.find((repo) => repo.name === name)!);
}
