import { logger } from '@kikiutils/scripts-kit/logger';
import { execa } from 'execa';

import {
    listRepos,
    mainRepo,
} from './repos';

/**
 * Runs the named script in each repository under repos/ that has one, and then in main. Stops at the first failure. The
 * scripts read .env.development.local, so render the development profile first.
 */
export async function runDependencyScripts(scriptName: 'install-dependencies.sh' | 'upgrade-dependencies.sh', args: string[] = []) {
    // main last: its upgrade with -c removes the node_modules this script runs from.
    for (const { dir, name } of [
        ...await listRepos(),
        mainRepo,
    ]) {
        const scriptPath = dir.join(scriptName);
        if (!await scriptPath.isFile()) continue;
        logger.info(`Running ${scriptName} in ${name}...`);
        await execa({
            cwd: dir.value,
            stdio: 'inherit',
        })`bash ${scriptPath.value} ${args}`;

        logger.success(`Finished ${scriptName} in ${name}`);
    }
}
