import { logger } from '@kikiutils/scripts-kit/logger';
import { execa } from 'execa';

import * as paths from '../constants/paths';

import { renderDevelopmentProfile } from './profile';
import { listRepos } from './repos';

/**
 * Renders the development profile, which the repositories' dependency scripts read, then runs the named script in each
 * repository under repos/ that has one, and then in main. Stops at the first failure.
 */
export async function runDependencyScripts(scriptName: 'install-dependencies.sh' | 'upgrade-dependencies.sh', args: string[] = []) {
    await renderDevelopmentProfile();
    // main last: its upgrade with -c removes the node_modules this script runs from.
    for (const { dir, name } of [
        ...await listRepos(),
        {
            dir: paths.main.dir,
            name: 'main',
        },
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
