// Usage: scripts/kit/run.sh scripts/pull-all-repos.ts [REPO...]

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import { getErrorMessage } from '@kikiutils/shared/general';
import { execa } from 'execa';

import type { Repo } from './libs/repos';
import {
    listRepos,
    selectRepos,
} from './libs/repos';

const program = new Command()
    .description('Fetches with pruning and pulls the named repositories under repos/, or all of them, in parallel.')
    .argument('[repos...]', 'directory names under repos/')
    .parse();

async function pullRepo({ dir, name }: Repo) {
    // Output is captured so parallel runs do not interleave; a failure carries it in its error.
    await execa`git -C ${dir.value} fetch --prune`;
    // Counted before the pull, which adds a merge commit or rewrites local commits on divergence.
    const { stdout: count } = await execa`git -C ${dir.value} rev-list --count HEAD..@{upstream}`;
    await execa`git -C ${dir.value} pull`;
    if (count === '0') logger.info(`${name} is up to date`);
    else logger.success(`Updated ${name} (${count} commits)`);
}

const repos = selectRepos(await listRepos(), program.processedArgs[0]);
const results = await Promise.allSettled(repos.map(pullRepo));
const failures = results.flatMap((result, index) => result.status === 'rejected' ? [`${repos[index]!.name}: ${getErrorMessage(result.reason)}`] : []);
if (failures.length) throw new Error(`Failed to update ${failures.length} of ${repos.length} repositories; resolve them in each repository and rerun:\n${failures.join('\n')}`);

logger.success(`Pulled ${repos.length} repositories`);
