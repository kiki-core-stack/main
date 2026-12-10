// Usage: scripts/kit/run.sh scripts/profile.ts check [NAME...] | render | use NAME

import { Command } from '@commander-js/extra-typings';
import * as kitPaths from '@kikiutils/scripts-kit/constants/paths';
import { logger } from '@kikiutils/scripts-kit/logger';
import { getErrorMessage } from '@kikiutils/shared/general';

import {
    checkProfile,
    getProfilePaths,
    listProfiles,
    renderDevelopmentProfile,
} from './libs/profile';

// Read by a plain docker compose run in main, so it needs no --env-file.
const envLinkPath = kitPaths.projectDir.join('.env');

const program = new Command().description('Checks the profiles under profiles/, renders the development profile into the service repositories and links the profile a machine runs as .env. Never prints values.');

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
            logger.error(getErrorMessage(error));
            failedNames.push(name);
        }
    }

    if (failedNames.length) throw new Error(`Profiles failed: ${failedNames.join(', ')}; fix the errors above`);
    logger.success('All profiles passed');
}

async function use(name: string) {
    await checkProfile(name);
    const target = kitPaths.projectDir.relative(getProfilePaths(name).envPath).value;
    if (await envLinkPath.isSymbolicLink()) {
        if (await envLinkPath.readlink() === target) {
            logger.info(`.env already links to ${target}`);
            return;
        }
    } else if (await envLinkPath.exists()) {
        throw new Error('.env is not a symbolic link; move its values into a profile, remove it and rerun');
    }

    await envLinkPath.replaceSymlink(target);
    logger.success(`Linked .env to ${target}`);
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

program
    .command('use')
    .description('Checks the profile, then links it as .env, which a plain docker compose run in main reads.')
    .argument('<name>', 'directory name under profiles/')
    .action(async (name) => await use(name));

await program.parseAsync();
