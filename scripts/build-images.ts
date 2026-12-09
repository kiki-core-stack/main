// Usage: scripts/kit/run.sh scripts/build-images.ts [-a] [-p] [-u] [--profile NAME] [SERVICE...]

import {
    availableParallelism,
    tmpdir,
    userInfo,
} from 'node:os';

import { Command } from '@commander-js/extra-typings';
import { checkbox } from '@inquirer/prompts';
import { logger } from '@kikiutils/scripts-kit/logger';
import { Path } from '@kikiutils/shared/classes/path';
import { execa } from 'execa';
import { objectEntries } from 'ts-extras';

import {
    buildPhases,
    remainingPhase,
} from './constants/build';
import {
    checkProfile,
    composeArgs,
    composeEnv,
} from './libs/profile';

const maxParallel = 8;

const program = new Command()
    .description('Checks the profile, then builds the named services, all of them with -a, or the ones picked in a prompt, phase by phase as scripts/constants/build.ts lists. Private Git dependencies are fetched through the SSH agent in SSH_AUTH_SOCK, or through a temporary one with SSH_KEY_PATH (default ~/.ssh/id_ed25519).')
    .argument('[services...]', 'services to build')
    .option('-a, --all', 'build every service')
    .option('-p, --pull', 'pull newer base images while building')
    .option('-u, --up', 'start the built services afterwards; with every service, also remove orphaned containers')
    .option('--profile <name>', 'the profile under profiles/', 'production')
    .parse();

// The temporary agent's socket replaces SSH_AUTH_SOCK, which composeEnv passes on otherwise.
function compose(sshAuthSocket?: string) {
    return execa({
        env: {
            ...composeEnv(),
            ...sshAuthSocket ? { SSH_AUTH_SOCK: sshAuthSocket } : {},
        },
        extendEnv: false,
        stdio: 'inherit',
    });
}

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

async function selectServices(names: string[], all: boolean | undefined, orderedServices: string[]) {
    if (all) return orderedServices;
    if (names.length) {
        const unknown = names.filter((name) => !orderedServices.includes(name));
        if (unknown.length) throw new Error(`Unknown services: ${unknown.join(', ')}; choose from ${orderedServices.join(', ')}`);
        return orderedServices.filter((service) => names.includes(service));
    }

    return await checkbox({
        choices: orderedServices.map((service) => ({ value: service })),
        message: 'Services to build',
        required: true,
    });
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
        for (let attempt = 0; !await socketPath.exists(); attempt++) {
            if (attempt === 50 || exited) throw new Error('ssh-agent did not start; check that OpenSSH is installed');
            await Bun.sleep(100);
        }

        const keyPath = process.env.SSH_KEY_PATH || new Path(userInfo().homedir, '.ssh', 'id_ed25519').value;
        await execa({
            env: { SSH_AUTH_SOCK: socketPath.value },
            stdio: 'inherit',
        })`ssh-add ${keyPath}`;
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
const {
    all,
    profile,
    pull,
    up,
} = program.opts();

// Before the profile check, which may write generated values into the profile.
if (all && names.length) throw new Error('Pass either -a or service names, not both');
if (!all && !names.length && !process.stdin.isTTY) throw new Error('No terminal to ask on; pass -a or service names');

const { config } = await checkProfile(profile);
logger.info(`Profile ${profile} OK`);
const buildableServices = objectEntries(config.services).flatMap(([name, service]) => service.build ? [name] : []);
const phases = resolvePhases(buildableServices);
const selected = await selectServices(names, all, phases.flat());
const allSelected = selected.length === buildableServices.length;

const agentDir = process.env.SSH_AUTH_SOCK ? undefined : await Path.mkdtemp(new Path(tmpdir(), 'build-images-'));
let agent: Awaited<ReturnType<typeof startSshAgent>> | undefined;
try {
    if (agentDir) agent = await startSshAgent(agentDir);
    const parallel = Math.min(availableParallelism(), maxParallel);
    for (const phase of phases) {
        const services = phase.filter((service) => selected.includes(service));
        if (!services.length) continue;
        logger.info(`Building ${services.join(' ')}...`);
        await compose(agent?.socketPath.value)`docker compose ${composeArgs(profile)} --parallel ${parallel} build ${pull ? ['--pull'] : []} ${services}`;
    }
} finally {
    agent?.stop();
    await agentDir?.remove();
}

logger.success(`Built ${selected.join(' ')}`);
if (up) {
    // Orphans are removed only with every service, as the others still run their previous containers.
    await compose()`docker compose ${composeArgs(profile)} up -d ${allSelected ? ['--remove-orphans'] : selected}`;
    logger.success('Started the built services');
}
