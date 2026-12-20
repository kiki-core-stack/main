// Usage: scripts/kit/run.sh scripts/fetch-and-merge-all-repos.ts [REPO...]

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import { getErrorMessage } from '@kikiutils/shared/general';
import { execa } from 'execa';

import type { Repo } from './libs/repos';
import {
    listRepos,
    mainRepo,
    pullRepo,
    selectRepos,
} from './libs/repos';

const program = new Command()
    .description('Pulls main and the repositories under repos/, or the named ones, then runs the fetch-and-merge.sh of each, in parallel, logging each step. A failure or conflict in one does not stop the others; prints one status line per repository at the end.')
    .argument('[repos...]', 'main or directory names under repos/')
    .parse();

async function fetchAndMerge(repo: Repo) {
    const { dir, name } = repo;
    try {
        logger.info(`Pulling ${name}...`);
        await pullRepo(repo);
        logger.info(`Running fetch-and-merge.sh in ${name}...`);
        const { stdout: before } = await execa`git -C ${dir.value} rev-parse HEAD`;
        await execa({
            all: true,
            cwd: dir.value,
            stdin: 'ignore',
        })`bash ${dir.join('fetch-and-merge.sh').value}`;

        const { stdout: count } = await execa`git -C ${dir.value} rev-list --count ${before}..HEAD`;
        if (count === '0') logger.info(`${name} already has its upstream merged`);
        else {
            const { stdout: stat } = await execa`git -C ${dir.value} diff --shortstat ${before} HEAD`;
            logger.success(`Merged upstream into ${name} (${count} commits${stat ? `,${stat}` : ''})`);
        }

        return { status: 'passed' } as const;
    } catch (error) {
        // Unmerged index entries left by the pull or the merge. Not rejected, so a broken repository reports an error instead of aborting the others.
        const { stdout } = await execa({ reject: false })`git -C ${dir.value} diff --name-only --diff-filter=U`;
        if (stdout) {
            return {
                detail: stdout.replaceAll(/^/gm, '  '),
                status: 'conflict',
            } as const;
        }

        return {
            detail: getErrorMessage(error),
            status: 'error',
        } as const;
    }
}

const repos = selectRepos(
    [
        mainRepo,
        ...await listRepos(),
    ],
    program.processedArgs[0],
);

const results = await Promise.all(repos.map(fetchAndMerge));
for (const [index, result] of results.entries()) {
    const { name } = repos[index]!;
    if (result.status === 'passed') logger.success(`${name}: passed`);
    else if (result.status === 'conflict') logger.warn(`${name}: conflict\n${result.detail}`);
    else logger.error(`${name}: error\n${result.detail}`);
}

const failedCount = results.filter(({ status }) => status !== 'passed').length;
if (failedCount) throw new Error(`${failedCount} of ${repos.length} repositories did not pass; resolve them in each repository and rerun`);

logger.success(`Fetched and merged ${repos.length} repositories`);
