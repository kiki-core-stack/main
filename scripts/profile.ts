// Usage: scripts/kit/run.sh scripts/profile.ts check [NAME...] | render

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';

import {
    checkProfile,
    getProfilePaths,
    listProfiles,
    renderDevelopmentProfile,
} from './libs/profile';

const program = new Command().description('Checks the profiles under profiles/ and renders the development profile into the service repositories. Never prints values.');

async function check(names: string[]) {
    if (!names.length) {
        // A machine usually has the .env of only the profiles it runs.
        for (const name of await listProfiles()) {
            if (await getProfilePaths(name).envPath.isFile()) names.push(name);
            else logger.warn(`Skipped ${name}: profiles/${name}/.env not found`);
        }

        if (!names.length) throw new Error('No profile has a .env; copy profiles/<name>/.env.example to .env and fill in the values');
    }

    const failedNames: string[] = [];
    for (const name of new Set(names)) {
        try {
            await checkProfile(name);
            logger.info(`Profile ${name} OK`);
        } catch (error) {
            logger.error(error instanceof Error ? error.message : String(error));
            failedNames.push(name);
        }
    }

    if (failedNames.length) throw new Error(`Profiles failed: ${failedNames.join(', ')}; fix the errors above`);
    logger.success('All profiles passed');
}

program
    .command('check')
    .description('Checks the named profiles, or every profile that has a .env; fills in {{ AUTO_GENERATE }} values.')
    .argument('[names...]', 'directory names under profiles/')
    .action(async (names) => await check(names));

program
    .command('render')
    .description('Checks the development profile, then writes .env.development.local into each service repository under repos/.')
    .action(async () => {
        await renderDevelopmentProfile();
        logger.success('Rendered the development profile');
    });

await program.parseAsync();
