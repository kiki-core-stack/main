// Usage: scripts/kit/run.sh scripts/profile.ts init NAME | generate [NAME...] | render | use NAME

import { Command } from '@commander-js/extra-typings';
import * as kitPaths from '@kikiutils/scripts-kit/constants/paths';
import { logger } from '@kikiutils/scripts-kit/logger';
import { getErrorMessage } from '@kikiutils/shared/general';

import {
    generateProfile,
    getProfilePaths,
    initProfile,
    listProfiles,
    renderDevelopmentProfile,
} from './libs/profile';

// Read by a plain docker compose run in main, so it needs no --env-file.
const envLinkPath = kitPaths.projectDir.join('.env');

const program = new Command().description('Manages the profiles under profiles/. Prints no secrets, except the ones typed into init.');

async function generate(names: string[]) {
    if (!names.length) {
        names = await listProfiles();
        if (!names.length) throw new Error('No profile found; create one with scripts/kit/run.sh scripts/profile.ts init <name>');
    }

    const failedNames: string[] = [];
    for (const name of new Set(names)) {
        try {
            await generateProfile(name);
            logger.info(`Profile ${name} OK`);
        } catch (error) {
            logger.error(getErrorMessage(error));
            failedNames.push(name);
        }
    }

    if (failedNames.length) throw new Error(`Profiles failed: ${failedNames.join(', ')}; fix the errors above`);
    logger.success('Generated and checked the profiles');
}

async function init(name: string) {
    await initProfile(name);
    await generateProfile(name);
    logger.success(`Profile ${name} is ready`);
}

async function use(name: string) {
    // A plain docker compose run would recreate the production containers with its values, as both share the compose project name.
    if (name === 'development') throw new Error('The development profile is for dev.sh; use another profile');

    await generateProfile(name);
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
    .command('init')
    .description('Writes the local.ts of the profile with every key: asks for the required values it lacks, adds random values for the generated keys and the defaults of the others, then runs generate. Values already set stay, even when their default changes; rerun it to add the keys a pull brought.')
    .argument('<name>', 'directory name under profiles/, also the ENVIRONMENT value: development, production, ...')
    .action(async (name) => await init(name));

program
    .command('generate')
    .description('Generates the .env of the named profiles, or of every profile, from their local.ts and checks it. Run it after pulling or editing a profile, before a plain docker compose.')
    .argument('[names...]', 'directory names under profiles/')
    .action(async (names) => await generate(names));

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
