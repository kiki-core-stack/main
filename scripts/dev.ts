// Usage: scripts/kit/run.sh scripts/dev.ts [start] [-a] [SERVICE...] | stop [-a] [SERVICE...] | gateway COMPOSE_ARGS...

import { sep } from 'node:path';

import { Command } from '@commander-js/extra-typings';
import * as kitPaths from '@kikiutils/scripts-kit/constants/paths';
import { runInherited } from '@kikiutils/scripts-kit/exec';
import { logger } from '@kikiutils/scripts-kit/logger';
import { canConnect } from '@kikiutils/scripts-kit/net';
import {
    assertCanSelect,
    selectItems,
} from '@kikiutils/scripts-kit/prompt';
import { requireCommand } from '@kikiutils/scripts-kit/system';
import { waitUntil } from '@kikiutils/scripts-kit/wait';
import { Path } from '@kikiutils/shared/classes/path';
import { execa } from 'execa';
import {
    objectEntries,
    objectKeys,
} from 'ts-extras';

import * as paths from './constants/paths';
import type { ComposeConfig } from './libs/profile';
import {
    compose,
    generateProfile,
    getProfilePaths,
    renderDevelopmentProfile,
    writeProfileEnv,
} from './libs/profile';

interface DevService {
    dependencies: string[];
    port: number | undefined;
    scriptPath: Path;
}

const gatewayComposePath = kitPaths.projectDir.join('stacks', 'gateway', 'dev', 'compose.yaml');
const portCloseTimeoutMs = 10_000;
const portOpenTimeoutMs = 300_000;
const portProbeTimeoutMs = 1000;
const sessionNamePattern = /^SESSION_NAME=(['"]?)([\w.-]+)\1$/m;
const stopWaitWithoutPortMs = 3000;
const tmuxScriptName = 'tmux-run-dev.sh';

const program = new Command()
    .description('Runs the dev servers of the services under repos/ in tmux, behind the dev gateway. Without -a or service names, a prompt offers every service, all checked.')
    .enablePositionalOptions();

// Repositories under repos/ with a dev server, keyed by compose service name; dependencies are limited to them.
function collectDevServices(config: ComposeConfig) {
    const services = new Map<string, DevService>();
    for (const [name, service] of objectEntries(config.services)) {
        const context = service.build?.context;
        if (!context?.startsWith(`${paths.reposDir.value}${sep}`)) continue;
        const port = service.environment?.SERVER_PORT ?? service.environment?.DEV_SERVER_PORT;
        services.set(
            name,
            {
                dependencies: objectKeys(service.depends_on ?? {}),
                port: port ? Number(port) : undefined,
                scriptPath: new Path(context, tmuxScriptName),
            },
        );
    }

    for (const service of services.values()) service.dependencies = service.dependencies.filter((name) => services.has(name));
    return services;
}

async function isPortOpen(port: number) {
    return await canConnect('127.0.0.1', port, portProbeTimeoutMs);
}

async function isSessionRunning(session: string) {
    return !(await execa({ reject: false })`tmux has-session -t ${`=${session}`}`).failed;
}

// Running tmux sessions of the dev servers, keyed by service name.
async function listRunningSessions(services: Map<string, DevService>) {
    const sessions = new Map<string, string>();
    for (const [name, service] of services) {
        const session = await readSessionName(service);
        if (session && await isSessionRunning(session)) sessions.set(name, session);
    }

    return sessions;
}

// The session name each repository's tmux-run-dev.sh starts; undefined when the script or the line is missing.
async function readSessionName(service: DevService) {
    return (await service.scriptPath.readFileIfExists('utf8'))?.match(sessionNamePattern)?.[2];
}

async function runGatewayCompose(args: string[]) {
    await compose({ stdio: 'inherit' })`docker compose --env-file ${getProfilePaths('development').envPath.value} -f ${gatewayComposePath.value} ${args}`;
}

async function start(names: string[], all: boolean | undefined) {
    assertCanSelect(all, names, 'Services to start');
    requireCommand('tmux', 'install tmux');
    const services = collectDevServices(await renderDevelopmentProfile());
    const selected = await selectItems({
        all,
        choices: [...services.keys()],
        names,
        checked: true,
        message: 'Services to start',
    });

    await runGatewayCompose([
        'up',
        '-d',
    ]);

    // depends_on orders only the selected services; one left out is neither started nor waited for. Memoized, so a service several others depend on starts once; resolves to false when skipped, which leaves no port to wait for.
    const starts = new Map<string, Promise<boolean>>();
    const startService = async (name: string, trail: string[]): Promise<boolean> => {
        if (trail.includes(name)) {
            throw new Error(`depends_on has a cycle: ${[
                ...trail,
                name,
            ].join(' -> ')}`);
        }

        let started = starts.get(name);
        if (!started) {
            started = (async () => {
                const service = services.get(name)!;
                await Promise.all(service.dependencies.filter((dependency) => selected.includes(dependency)).map(async (dependency) => {
                    if (
                        await startService(
                            dependency,
                            [
                                ...trail,
                                name,
                            ],
                        )
                    ) await waitForPort(dependency, services.get(dependency)!.port);
                }));

                if (!await service.scriptPath.isFile()) {
                    logger.warn(`Skipped ${name}: ${kitPaths.projectDir.relative(service.scriptPath).value} not found`);
                    return false;
                }

                logger.info(`Starting ${name}...`);
                await runInherited({ cwd: service.scriptPath.dirname().value })`bash ${service.scriptPath.value}`;

                return true;
            })();

            starts.set(name, started);
        }

        return await started;
    };

    const results = await Promise.all(selected.map(async (name) => await startService(name, [])));
    const startedNames = selected.filter((_, index) => results[index]);
    logger.success(`Started ${startedNames.join(' ') || 'nothing'}; attach with tmux attach -t <session>`);
}

async function stop(names: string[], all: boolean | undefined) {
    assertCanSelect(all, names, 'Services to stop');
    requireCommand('tmux', 'install tmux');
    const { config } = await generateProfile('development');
    const services = collectDevServices(config);
    const running = await listRunningSessions(services);
    const selected = await selectItems({
        all,
        choices: [...running.keys()],
        names,
        checked: true,
        message: 'Services to stop',
    });

    await Promise.all(selected.map(async (name) => {
        const session = running.get(name)!;
        const { port } = services.get(name)!;
        // Ctrl-C first, as typed in the session, so the dev server shuts down on its own; the session's shell then goes with it.
        await execa`tmux send-keys -t ${`=${session}:`} C-c`;
        if (port) await waitForPortClosed(port);
        else await Bun.sleep(stopWaitWithoutPortMs);

        await execa({ reject: false })`tmux kill-session -t ${`=${session}`}`;
        logger.info(`Stopped ${name}`);
    }));

    // Only when no dev server is left, as the others still route through it; listed again, as one may have started meanwhile.
    if (!(await listRunningSessions(services)).size) await runGatewayCompose(['down']);
    logger.success(`Stopped ${selected.join(' ') || 'nothing'}`);
}

async function waitForPort(name: string, port: number | undefined) {
    if (!port) {
        logger.warn(`Not waiting for ${name}: it has no SERVER_PORT or DEV_SERVER_PORT`);
        return;
    }

    if (await isPortOpen(port)) return;
    logger.info(`Waiting for ${name} on port ${port}...`);
    const opened = await waitUntil(
        async () => await isPortOpen(port),
        {
            intervalMs: 500,
            timeoutMs: portOpenTimeoutMs,
        },
    );

    if (!opened) throw new Error(`${name} did not listen on port ${port} within ${portOpenTimeoutMs / 1000}s; check its tmux session`);
}

// Gives up quietly at the deadline, as the session is killed next either way.
async function waitForPortClosed(port: number) {
    await waitUntil(
        async () => !await isPortOpen(port),
        {
            intervalMs: 200,
            timeoutMs: portCloseTimeoutMs,
        },
    );
}

program
    .command('start', { isDefault: true })
    .description('Starts the dev gateway and the selected dev servers; among them, one starts after the ports of those it depends on accept connections.')
    .argument('[services...]', 'compose service names')
    .option('-a, --all', 'every service, without a prompt')
    .action(async (names, { all }) => await start(names, all));

program
    .command('stop')
    .description('Stops the selected running dev servers with Ctrl-C, then closes their tmux sessions; with none left, also takes the dev gateway down.')
    .argument('[services...]', 'compose service names')
    .option('-a, --all', 'every running service, without a prompt')
    .action(async (names, { all }) => await stop(names, all));

program
    .command('gateway')
    .description('Runs docker compose with the arguments on the dev gateway, such as logs -f or down.')
    .argument('<args...>', 'docker compose arguments')
    .allowUnknownOption()
    .passThroughOptions()
    .helpOption(false)
    .action(async (args) => {
        await writeProfileEnv('development');
        await runGatewayCompose(args);
    });

await program.parseAsync();
