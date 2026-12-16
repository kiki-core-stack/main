// Usage: scripts/kit/run.sh scripts/push-all.ts [REPO...]

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import { getErrorMessage } from '@kikiutils/shared/general';
import { execa } from 'execa';

import type { Repo } from './libs/repos';
import {
    listRepos,
    listSiblingRepos,
    mainRepo,
    selectRepos,
    siblingRepoNames,
} from './libs/repos';

const program = new Command()
    .description(`Pushes main of main, ${siblingRepoNames.join(', ')} and the repositories under repos/, or of the named ones, to every remote, with tags, in parallel. A remote whose main is not behind HEAD, or a range that adds a .env file other than an example, fails that repository. Pushing main and repos/ deploys them through CI/CD.`)
    .argument('[repos...]', `main, ${siblingRepoNames.join(', ')} or directory names under repos/`)
    .parse();

// Profiles and rendered .env files hold secrets. Merges are listed against their first parent, which is how they change the pushed branch.
async function findEnvFiles({ dir }: Repo, range: string) {
    const { stdout } = await execa`git -C ${dir.value} log --diff-merges=first-parent --name-only --format= ${range}`;
    return [...new Set(stdout.split('\n').filter((file) => /(?:^|\/)\.env(?:\.|$)/.test(file) && !file.endsWith('.example')))];
}

async function pushRepo(repo: Repo) {
    const git = execa({ cwd: repo.dir.value });
    const { stdout: branch } = await git`git symbolic-ref --short HEAD`;
    if (branch !== 'main') throw new Error(`on ${branch}, not main`);
    const { stdout: head } = await git`git rev-parse HEAD`;
    const { stdout: remotes } = await git`git remote`;
    const pushed: string[] = [];
    for (const remote of remotes.split('\n').filter(Boolean)) {
        await git`git fetch --quiet ${remote} main`;
        const { stdout: remoteHead } = await git`git rev-parse FETCH_HEAD`;
        if (remoteHead === head) continue;
        if ((await git({ reject: false })`git merge-base --is-ancestor ${remoteHead} ${head}`).failed) throw new Error(`${remote}/main has commits HEAD lacks; pull first`);
        const envFiles = await findEnvFiles(repo, `${remoteHead}..${head}`);
        if (envFiles.length) throw new Error(`would push ${envFiles.join(', ')} to ${remote}`);
        await git`git push --quiet --follow-tags ${remote} ${head}:refs/heads/main`;
        pushed.push(remote);
    }

    if (pushed.length) logger.success(`Pushed ${repo.name} to ${pushed.join(', ')}`);
    else logger.info(`${repo.name} is up to date on every remote`);
}

const repos = selectRepos(
    [
        mainRepo,
        ...await listSiblingRepos(),
        ...await listRepos(),
    ],
    program.processedArgs[0],
);

const results = await Promise.allSettled(repos.map(pushRepo));
const failures = results.flatMap((result, index) => result.status === 'rejected' ? [`${repos[index]!.name}: ${getErrorMessage(result.reason)}`] : []);
if (failures.length) throw new Error(`Failed to push ${failures.length} of ${repos.length} repositories:\n${failures.join('\n')}`);

logger.success(`${repos.length} repositories are on every remote`);
