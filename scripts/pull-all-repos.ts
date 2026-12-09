// Usage: scripts/kit/run.sh scripts/pull-all-repos.ts

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import { Path } from '@kikiutils/shared/classes/path';
import { execa } from 'execa';

const reposDir = new Path(import.meta.dir, '..', 'repos');

new Command().description('Fetches with pruning and pulls every repository under repos/ in parallel.').parse();

async function pullRepo(name: string) {
    const repoDir = reposDir.join(name);
    logger.info(`Updating ${name}...`);
    // Output is captured so parallel runs do not interleave; a failure carries it in its error.
    await execa`git -C ${repoDir.value} fetch --prune`;
    await execa`git -C ${repoDir.value} pull`;
    logger.success(`Updated ${name}`);
}

const names = (await reposDir.readdir({ withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const results = await Promise.allSettled(names.map(pullRepo));
const failures = results.flatMap((result, index) => result.status === 'rejected' ? [`${names[index]}: ${(result.reason as Error).message}`] : []);
if (failures.length) throw new Error(`Failed to update ${failures.length} of ${names.length} repositories; resolve them in each repository and rerun:\n${failures.join('\n')}`);

logger.success(`Updated ${names.length} repositories`);
