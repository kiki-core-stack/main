// Usage: scripts/kit/run.sh scripts/build-images.ts [-a] [-p] [-u] [--profile NAME] [SERVICE...]

import {
    availableParallelism,
    tmpdir,
    userInfo,
} from 'node:os';

import { Command } from '@commander-js/extra-typings';
import { runInherited } from '@kikiutils/scripts-kit/exec';
import { logger } from '@kikiutils/scripts-kit/logger';
import {
    assertCanSelect,
    selectItems,
} from '@kikiutils/scripts-kit/prompt';
import { requireCommand } from '@kikiutils/scripts-kit/system';
import { waitUntil } from '@kikiutils/scripts-kit/wait';
import { Path } from '@kikiutils/shared/classes/path';
import { execa } from 'execa';
import { objectEntries } from 'ts-extras';

import {
    buildPhases,
    remainingPhase,
} from './constants/build';
import {
    compose,
    composeArgs,
    generateProfile,
} from './libs/profile';

const maxParallel = 8;

const program = new Command()
    .description('Checks the profile, then builds the named services, all of them with -a, or the ones picked in a prompt, phase by phase as scripts/constants/build.ts lists. Private Git dependencies are fetched through the SSH agent in SSH_AUTH_SOCK, or through a temporary one with SSH_KEY_PATH (default ~/.ssh/id_ed25519).')
    .argument('[services...]', 'services to build')
    .option('-a, --all', 'build every service')
    .option('-p, --pull', 'pull newer base images while building')
    .option('-u, --up', 'start the built services afterwards; with every service, also remove orphaned containers')
    .option('--profile <name>', 'the profile under profiles/, except development, whose services dev.sh runs on the host', 'production')
    .parse();

// The phases in build order, with @remaining replaced by the services no other phase lists.
function resolvePhases(buildableServices: string[]) {
    const listed = new Set<string>();
    for (const phase of buildPhases) {
        if (phase === remainingPhase) continue;
        if (!phase.length) throw new Error('A build phase is empty; remove it from scripts/constants/build.ts');
        for (const service of phase) {
            if (!buildableServices.includes(service)) throw new Error(`Unknown service ${service} in scripts/constants/build.ts; choose from ${buildableServices.join(', ')}`);
            if (listed.has(service)) throw new Error(`${service} is in more than one build phase in scripts/constants/build.ts`);
            listed.add(service);
        }
    }

    const remainingCount = buildPhases.filter((phase) => phase === remainingPhase).length;
    if (remainingCount > 1) throw new Error(`${remainingPhase} is in scripts/constants/build.ts more than once`);
    const remaining = buildableServices.filter((service) => !listed.has(service));
    const phases = buildPhases.map((phase) => phase === remainingPhase ? remaining : phase);
    if (!remainingCount) phases.push(remaining);
    return phases.filter((phase) => phase.length);
}

// A temporary agent runs in the foreground as a child, so it ends with this script even when interrupted.
async function startSshAgent(dir: Path) {
    const socketPath = dir.join('agent.sock');
    const agent = execa({ stdio: 'ignore' })`ssh-agent -D -a ${socketPath.value}`;
    let exited = false;
    void agent.catch(() => {
        // Stopped by this script once the builds finish; an earlier exit fails the wait below.
    }).finally(() => exited = true);

    try {
        const ready = await waitUntil(
            async () => exited || await socketPath.exists(),
            {
                intervalMs: 100,
                timeoutMs: 5000,
            },
        );

        if (!ready || exited) throw new Error('ssh-agent did not start');
        const keyPath = process.env.SSH_KEY_PATH || new Path(userInfo().homedir, '.ssh', 'id_ed25519').value;
        await runInherited({ env: { SSH_AUTH_SOCK: socketPath.value } })`ssh-add ${keyPath}`;
    } catch (error) {
        agent.kill();
        throw error;
    }

    return {
        socketPath,
        stop: () => agent.kill(),
    };
}

const [names] = program.processedArgs;
const options = program.opts();

assertCanSelect(options.all, names, 'Services to build');
// Its compose overrides point the services at the host, and it shares the compose project name with production.
if (options.profile === 'development') throw new Error('The development profile is for dev.sh; build with another profile');
if (!process.env.SSH_AUTH_SOCK) requireCommand('ssh-agent', 'install the OpenSSH client, or set SSH_AUTH_SOCK to a running agent');

const { config } = await generateProfile(options.profile);
logger.info(`Profile ${options.profile} OK`);
const buildableServices = objectEntries(config.services).flatMap(([name, service]) => service.build ? [name] : []);
// Otherwise nothing selected would count as every service selected, and -u would remove orphaned containers.
if (!buildableServices.length) throw new Error('No service in the compose files has a build section');
const phases = resolvePhases(buildableServices);
const selected = await selectItems({
    all: options.all,
    choices: phases.flat(),
    names,
    message: 'Services to build',
    required: true,
});

const allSelected = selected.length === buildableServices.length;

// A block, so the temporary agent's directory goes once the build ends, before the services start.
{
    await using agentDir = process.env.SSH_AUTH_SOCK ? undefined : await Path.mkdtempDisposable(new Path(tmpdir(), 'build-images-'));
    let agent: Awaited<ReturnType<typeof startSshAgent>> | undefined;
    try {
        if (agentDir) agent = await startSshAgent(agentDir);
        const parallel = Math.min(availableParallelism(), maxParallel);
        for (const phase of phases) {
            const services = phase.filter((service) => selected.includes(service));
            if (!services.length) continue;
            logger.info(`Building ${services.join(' ')}...`);
            // The temporary agent's socket replaces the SSH_AUTH_SOCK that compose passes on otherwise.
            await compose({
                env: agent ? { SSH_AUTH_SOCK: agent.socketPath.value } : {},
                stdio: 'inherit',
            })`docker compose ${composeArgs(options.profile)} --parallel ${parallel} build ${options.pull ? ['--pull'] : []} ${services}`;
        }
    } finally {
        agent?.stop();
    }
}

logger.success(`Built ${selected.join(' ')}`);
if (options.up) {
    // Orphans are removed only with every service, as the others still run their previous containers.
    await compose({ stdio: 'inherit' })`docker compose ${composeArgs(options.profile)} up -d ${allSelected ? ['--remove-orphans'] : selected}`;
    logger.success('Started the built services');
}
