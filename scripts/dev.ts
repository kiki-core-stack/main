// Usage: scripts/kit/run.sh scripts/dev.ts [start] [-a] [SERVICE...] | stop [-a] [SERVICE...] | gateway COMPOSE_ARGS...

import { connect } from 'node:net';

import { Command } from '@commander-js/extra-typings';
import { checkbox } from '@inquirer/prompts';
import { logger } from '@kikiutils/scripts-kit/logger';
import { Path } from '@kikiutils/shared/classes/path';
import { execa } from 'execa';
import {
    objectEntries,
    objectKeys,
} from 'ts-extras';

import * as paths from './constants/paths';
import type { ComposeConfig } from './libs/profile';
import {
    checkProfile,
    composeEnv,
    getProfilePaths,
    renderDevelopmentProfile,
} from './libs/profile';

interface DevService {
    dependencies: string[];
    port?: number;
    scriptPath: Path;
}

const gatewayComposePath = paths.main.dir.join('stacks', 'gateway', 'dev', 'compose.yaml');
const portCloseTimeoutMs = 10_000;
const portOpenTimeoutMs = 300_000;
const sessionNamePattern = /^SESSION_NAME=(['"]?)([\w.-]+)\1$/m;
const stopWaitWithoutPortMs = 3000;
const tmuxScriptName = 'tmux-run-dev.sh';

const program = new Command()
    .description('Runs the dev servers of the services under repos/ in tmux, behind the dev gateway. Without -a or service names, a prompt offers every service, all checked.')
    .enablePositionalOptions();

// Before the profile is read, so a wrong invocation changes nothing.
function assertSelectable(names: string[], all: boolean | undefined) {
    if (all && names.length) throw new Error('Pass either -a or service names, not both');
    if (!all && !names.length && !process.stdin.isTTY) throw new Error('No terminal to ask on; pass -a or service names');
}

// Repositories under repos/ with a dev server, keyed by compose service name; dependencies are limited to them.
function collectDevServices(config: ComposeConfig) {
    const services = new Map<string, DevService>();
    for (const [name, service] of objectEntries(config.services)) {
        const context = service.build?.context;
        if (!context || paths.main.reposDir.relative(context).value.startsWith('..')) continue;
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

function gatewayCompose() {
    return execa({
        env: composeEnv(),
        extendEnv: false,
        stdio: 'inherit',
    });
}

function gatewayComposeArgs() {
    return [
        '--env-file',
        getProfilePaths('development').envPath.value,
        '-f',
        gatewayComposePath.value,
    ];
}

async function isPortOpen(port: number) {
    return await new Promise<boolean>((resolve) => {
        const socket = connect({
            host: '127.0.0.1',
            port,
        });

        socket.once(
            'connect',
            () => {
                socket.destroy();
                resolve(true);
            },
        );

        socket.once('error', () => resolve(false));
    });
}

async function isSessionRunning(session: string) {
    return !(await execa({ reject: false })`tmux has-session -t ${`=${session}`}`).failed;
}

// The session name each repository's tmux-run-dev.sh starts; undefined when the script or the line is missing.
// Running tmux sessions of the dev servers, keyed by service name.
async function listRunningSessions(services: Map<string, DevService>) {
    const sessions = new Map<string, string>();
    for (const [name, service] of services) {
        const session = await readSessionName(service);
        if (session && await isSessionRunning(session)) sessions.set(name, session);
    }

    return sessions;
}

async function readSessionName(service: DevService) {
    if (!await service.scriptPath.isFile()) return;
    return (await service.scriptPath.readFile('utf8')).match(sessionNamePattern)?.[2];
}

async function selectServices(names: string[], all: boolean | undefined, choices: string[], message: string) {
    // A prompt without choices throws.
    if (all || !choices.length) return choices;
    if (names.length) {
        const unknown = names.filter((name) => !choices.includes(name));
        if (unknown.length) throw new Error(`Unknown services: ${unknown.join(', ')}; choose from ${choices.join(', ') || 'none'}`);
        return choices.filter((name) => names.includes(name));
    }

    return await checkbox({
        choices: choices.map((name) => ({
            checked: true,
            value: name,
        })),
        message,
    });
}

async function start(names: string[], all: boolean | undefined) {
    assertSelectable(names, all);
    const services = collectDevServices(await renderDevelopmentProfile());
    const selected = await selectServices(names, all, [...services.keys()], 'Services to start');
    await gatewayCompose()`docker compose ${gatewayComposeArgs()} up -d`;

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
                    logger.warn(`Skipped ${name}: ${paths.main.dir.relative(service.scriptPath).value} not found`);
                    return false;
                }

                logger.info(`Starting ${name}...`);
                await execa({
                    cwd: service.scriptPath.dirname().value,
                    stdio: 'inherit',
                })`bash ${service.scriptPath.value}`;

                return true;
            })();

            starts.set(name, started);
        }

        return await started;
    };

    await Promise.all(selected.map(async (name) => await startService(name, [])));
    logger.success(`Started ${selected.join(' ') || 'nothing'}; attach with tmux attach -t <session>`);
}

async function stop(names: string[], all: boolean | undefined) {
    assertSelectable(names, all);
    const { config } = await checkProfile('development');
    const services = collectDevServices(config);
    const running = await listRunningSessions(services);
    const selected = await selectServices(names, all, [...running.keys()], 'Services to stop');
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
    if (!(await listRunningSessions(services)).size) await gatewayCompose()`docker compose ${gatewayComposeArgs()} down`;
    logger.success(`Stopped ${selected.join(' ') || 'nothing'}`);
}

async function waitForPort(name: string, port: number | undefined) {
    if (!port) {
        logger.warn(`Not waiting for ${name}: it has no SERVER_PORT or DEV_SERVER_PORT`);
        return;
    }

    const deadline = performance.now() + portOpenTimeoutMs;
    if (!await isPortOpen(port)) logger.info(`Waiting for ${name} on port ${port}...`);
    while (!await isPortOpen(port)) {
        if (performance.now() > deadline) throw new Error(`${name} did not listen on port ${port} within ${portOpenTimeoutMs / 1000}s; check its tmux session`);
        await Bun.sleep(500);
    }
}

// Gives up quietly at the deadline, as the session is killed next either way.
async function waitForPortClosed(port: number) {
    const deadline = performance.now() + portCloseTimeoutMs;
    while (await isPortOpen(port) && performance.now() < deadline) await Bun.sleep(200);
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
        await gatewayCompose()`docker compose ${gatewayComposeArgs()} ${args}`;
    });

await program.parseAsync();
