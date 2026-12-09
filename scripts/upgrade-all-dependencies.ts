// Usage: scripts/kit/run.sh scripts/upgrade-all-dependencies.ts [-c]

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';

import { runDependencyScripts } from './libs/dependencies';
import { renderDevelopmentProfile } from './libs/profile';

const program = new Command()
    .description('Renders the development profile, then runs upgrade-dependencies.sh in each repository under repos/ and in main.')
    .option('-c', 'passed on, so each upgrade-dependencies.sh removes its lockfile and installed dependencies first')
    .parse();

await renderDevelopmentProfile();
await runDependencyScripts('upgrade-dependencies.sh', program.opts().c ? ['-c'] : []);
logger.success('Upgraded all dependencies');
