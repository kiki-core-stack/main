// Usage: scripts/kit/run.sh scripts/commit-all-dependency-upgrades.ts

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';

import { commitDependencyUpgrades } from './libs/dependencies';
import {
    listRepos,
    mainRepo,
} from './libs/repos';

new Command().description('Commits the dependency upgrades of main and every repository under repos/; see commitDependencyUpgrades for when a repository is skipped.').parse();

// Sequential, so each repository's lines stay together.
for (const repo of [
    mainRepo,
    ...await listRepos(),
]) await commitDependencyUpgrades(repo);

logger.success('Done');
