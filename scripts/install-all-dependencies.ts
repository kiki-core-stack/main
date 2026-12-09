// Usage: scripts/kit/run.sh scripts/install-all-dependencies.ts

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';

import { runDependencyScripts } from './libs/dependencies';
import { renderDevelopmentProfile } from './libs/profile';

new Command().description('Renders the development profile, then runs install-dependencies.sh in each repository under repos/ and in main.').parse();

await renderDevelopmentProfile();
await runDependencyScripts('install-dependencies.sh');
logger.success('Installed all dependencies');
