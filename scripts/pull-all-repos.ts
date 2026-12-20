// Usage: scripts/kit/run.sh scripts/pull-all-repos.ts [REPO...]

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import { getErrorMessage } from '@kikiutils/shared/general';

import {
    listRepos,
    pullRepo,
    selectRepos,
} from './libs/repos';

const program = new Command()
    .description('Fetches with pruning and pulls the named repositories under repos/, or all of them, in parallel.')
    .argument('[repos...]', 'directory names under repos/')
    .parse();

const repos = selectRepos(await listRepos(), program.processedArgs[0]);
const results = await Promise.allSettled(repos.map(pullRepo));
const failures = results.flatMap((result, index) => result.status === 'rejected' ? [`${repos[index]!.name}: ${getErrorMessage(result.reason)}`] : []);
if (failures.length) throw new Error(`Failed to update ${failures.length} of ${repos.length} repositories; resolve them in each repository and rerun:\n${failures.join('\n')}`);

logger.success(`Pulled ${repos.length} repositories`);
