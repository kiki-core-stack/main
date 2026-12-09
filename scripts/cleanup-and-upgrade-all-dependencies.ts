// Usage: scripts/kit/run.sh scripts/cleanup-and-upgrade-all-dependencies.ts

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import { execa } from 'execa';

import * as paths from './constants/paths';
import { runDependencyScripts } from './libs/dependencies';

const cleanupDirectoryNames = [
    '.nitro',
    '.nuxt',
    '.output',
    'dist',
    'node_modules',
    'target',
];

const cleanupFileNames = [
    '*.tsbuildinfo',
    '.eslintcache',
    'bun.lock',
    'bun.lockb',
    'Cargo.lock',
    'pnpm-lock.yaml',
];

new Command().description(`Removes ${[
    ...cleanupDirectoryNames,
    ...cleanupFileNames,
].join(', ')} anywhere under repos/, then upgrades all dependencies with -c, so main removes its own bun.lock and node_modules last.`).parse();

function nameMatchArgs(names: string[]) {
    return names.flatMap((name, index) => [
        ...index ? ['-o'] : [],
        '-name',
        name,
    ]);
}

// Not main itself: without its bun.lock and node_modules this script cannot run again if a later step fails.
logger.info('Removing dependency artifacts...');
await execa({ cwd: paths.main.reposDir.value })`find . -name .git -prune -o ( -type d ( ${nameMatchArgs(cleanupDirectoryNames)} ) -prune -exec rm -rf -- {} + ) -o ( -type f ( ${nameMatchArgs(cleanupFileNames)} ) -exec rm -f -- {} + )`;
logger.success('Removed dependency artifacts');
await runDependencyScripts('upgrade-dependencies.sh', ['-c']);
logger.success('Cleaned up and upgraded all dependencies');
