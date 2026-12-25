import {
    randomInt,
    randomUUID,
} from 'node:crypto';
import { sep } from 'node:path';

import * as kitPaths from '@kikiutils/scripts-kit/constants/paths';
import { logger } from '@kikiutils/scripts-kit/logger';
import { resolveValue } from '@kikiutils/scripts-kit/prompt';
import { Path } from '@kikiutils/shared/classes/path';
import { execa } from 'execa';
import {
    objectEntries,
    objectKeys,
    objectValues,
} from 'ts-extras';
import type { UnknownRecord } from 'type-fest';

import { projectName } from '../../profiles/constants';
import type {
    ProfileValue,
    RequiredKeyOptions,
} from '../../profiles/define-group';
import { groups } from '../../profiles/groups';
import * as paths from '../constants/paths';

export interface ComposeConfig {
    secrets?: Record<string, { environment?: string }>;
    services: Record<string, ComposeService>;
}

interface ComposeService {
    build?: {
        args?: Record<string, null | string>;
        context?: string;
    };
    depends_on?: UnknownRecord;
    environment?: Record<string, null | string>;
    secrets?: Array<{
        source: string;
        target?: string;
    }>;
}

// What Bun throws for a module that fails to load: syntax errors have a position, several of them come in errors; an error thrown while it runs has a line.
interface LoadError {
    errors?: LoadError[];
    line?: number;
    position?: { line: number };
}

// Read literally by TypeScript and every env loader inside single quotes; leaves out whitespace, quotes, `#`, `$`, `\` and commas (separators of rotated keys).
const generatedValueCharacters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!%&()*+-./:;<=>?@[]^_{|}~';

// SSH_AUTH_SOCK serves builds that fetch private dependencies and an ssh:// DOCKER_HOST.
const passedEnvNames = [
    'DOCKER_CONFIG',
    'DOCKER_CONTEXT',
    'DOCKER_HOST',
    'HOME',
    'PATH',
    'SSH_AUTH_SOCK',
    'XDG_RUNTIME_DIR',
];

const requiredEntries = groups.flatMap((group) => objectEntries<Record<string, RequiredKeyOptions>>(group.required ?? {}));

/**
 * Runs docker compose with only the variables in passedEnvNames, so the shell's own variables cannot override the profile.
 * An env bound on top is merged into them.
 */
export const compose = execa({
    env: Object.fromEntries(passedEnvNames.flatMap((name) => {
        const value = process.env[name];
        return value
            ? [
                [
                    name,
                    value,
                ],
            ]
            : [];
    })),
    extendEnv: false,
});

/**
 * The compose arguments that select the stack and the env file of a profile; development adds dev.compose.yaml.
 */
export function composeArgs(name: string) {
    const files = [
        'docker-compose.yaml',
        ...name === 'development' ? ['dev.compose.yaml'] : [],
    ];

    return [
        '--project-directory',
        kitPaths.projectDir.value,
        ...files.flatMap((file) => [
            '-f',
            kitPaths.projectDir.join(file).value,
        ]),
        '--env-file',
        getProfilePaths(name).envPath.value,
    ];
}

/**
 * Writes the profile's .env, then checks it against the resolved compose stack. Never prints values.
 */
export async function generateProfile(name: string) {
    const env = await writeProfileEnv(name);
    const config = await readComposeConfig(name);
    // Compose accepts a secret whose variable is unset or empty, so it is checked here.
    const emptySecretEnvNames = objectValues(config.secrets ?? {}).flatMap(({ environment }) => environment && !env.get(environment) ? [environment] : []);
    if (emptySecretEnvNames.length) throw new Error(`${name}: secrets without a value: ${emptySecretEnvNames.join(', ')}; set them in ${getProfilePaths(name).displayPath}, or define them in profiles/groups/`);
    return {
        config,
        env,
    };
}

function generateValue() {
    return Array.from(
        { length: randomInt(64, 97) },
        () => generatedValueCharacters[randomInt(generatedValueCharacters.length)],
    ).join('');
}

export function getProfilePaths(name: string) {
    const dir = paths.profilesDir.join(name);
    const localPath = dir.join('local.ts');
    return {
        displayPath: kitPaths.projectDir.relative(localPath).value,
        envPath: dir.join('.env'),
        localPath,
    };
}

/**
 * Creates the profile's local.ts if it is missing and adds the required values it lacks: random ones for the generated
 * keys, the others asked for.
 */
export async function initProfile(name: string) {
    const { displayPath, localPath } = getProfilePaths(name);
    const defaults = resolveDefaults(name);
    let content = await localPath.readFileIfExists('utf8');
    const local = content === undefined ? {} : await readLocalValues(name, defaults);
    content ??= '// Any default in profiles/groups/ can be overridden here too.\nimport { defineProfile } from \'../define-profile\';\n\nexport default defineProfile({\n});\n';
    const addedKeys: string[] = [];
    let addedLines = '';
    for (const [key, { generated, hint }] of requiredEntries) {
        if (local[key]) continue;
        const value = generated
            ? generateValue()
            : await resolveValue({
                message: hint ? `${key} (${hint})` : key,
                validate: (answer) => answer.includes('\'') ? 'Single quotes are not supported.' : undefined,
            });

        // Replacer functions below, as a value may contain $ patterns.
        const literal = `'${value.replaceAll('\\', '\\\\')}'`;
        const emptyPattern = new RegExp(`^([ \\t]*${key}:[ \\t]*)(?:''|"")`, 'm');
        if (emptyPattern.test(content)) content = content.replace(emptyPattern, (_, prefix: string) => `${prefix}${literal}`);
        else addedLines += `\n    ${key}: ${literal},`;

        addedKeys.push(key);
    }

    if (!addedKeys.length) {
        logger.info(`${displayPath} has every required value`);
        return;
    }

    await localPath.dirname().makeDirectory(0o755);
    await localPath.replaceFile(content.replace('defineProfile({', (start) => `${start}${addedLines}`), 0o600);
    logger.info(`Added to ${displayPath}: ${addedKeys.join(', ')}`);
}

export async function listProfiles() {
    const names: string[] = [];
    for (const entry of await paths.profilesDir.readdir({ withFileTypes: true })) {
        if (entry.isDirectory() && await getProfilePaths(entry.name).localPath.isFile()) names.push(entry.name);
    }

    return names.sort();
}

/**
 * The values of a profile: the defaults of profiles/groups/, overridden by its local.ts.
 */
export async function loadProfile(name: string) {
    const defaults = resolveDefaults(name);
    const local = await readLocalValues(name, defaults);
    const unsetKeys = requiredEntries.flatMap(([key]) => local[key] ? [] : [key]);
    if (unsetKeys.length) throw new Error(`${getProfilePaths(name).displayPath} has no value for ${unsetKeys.join(', ')}; fill them in with scripts/kit/run.sh scripts/profile.ts init ${name}`);
    const values: Record<string, ProfileValue> = {
        ...defaults,
        ...local,
        ENVIRONMENT: name,
        PROJECT_NAME: projectName,
    };

    return new Map(objectEntries(values).map(([key, value]) => [
        key,
        String(value),
    ]));
}

async function readComposeConfig(name: string) {
    const {
        failed,
        stderr,
        stdout,
    } = await compose({
        cwd: kitPaths.projectDir.value,
        reject: false,
        stdin: 'ignore',
    })`docker compose ${composeArgs(name)} config --format json`;

    if (failed) throw new Error(`${name}: docker compose config failed; fix the profile or the compose files:\n${stderr}`);
    return JSON.parse(stdout) as ComposeConfig;
}

async function readLocalValues(name: string, defaults: Record<string, ProfileValue>) {
    const { displayPath, localPath } = getProfilePaths(name);
    if (!await localPath.isFile()) throw new Error(`${displayPath} not found; create it with scripts/kit/run.sh scripts/profile.ts init ${name}`);
    let local: Record<string, ProfileValue>;
    try {
        // The query makes Bun load the file again after initProfile changed it.
        ({ default: local } = await import(`${localPath.value}?${randomUUID()}`) as { default: typeof local });
    } catch (error) {
        const { line, position } = (error as LoadError).errors?.[0] ?? error as LoadError;
        // eslint-disable-next-line preserve-caught-error -- Its message, and the source line Bun prints with it, may hold a secret.
        throw new Error(`${displayPath} failed to load at line ${position?.line ?? line}; check its quotes and commas`);
    }

    // Bun strips types without checking them. Reported before init fills anything in, as the value of a renamed key has to move to the new name.
    const unknownKeys = objectKeys(local).filter((key) => !(key in defaults) && !requiredEntries.some(([requiredKey]) => requiredKey === key));
    if (unknownKeys.length) throw new Error(`${displayPath} has keys no group under profiles/groups/ defines: ${unknownKeys.join(', ')}; rename them if the key was renamed, or remove them`);
    return local;
}

/**
 * Checks the development profile, then writes each service repository's .env.development.local, which its dev server and
 * dependency scripts read; build args are included, as a dev server builds as it runs.
 */
export async function renderDevelopmentProfile() {
    const { config, env: profileEnv } = await generateProfile('development');
    for (const [serviceName, service] of objectEntries(config.services)) {
        const context = service.build?.context;
        if (!context?.startsWith(`${paths.reposDir.value}${sep}`)) continue;
        const contextDir = new Path(context);
        if (!await contextDir.isDirectory()) {
            logger.warn(`Skipped ${serviceName}: ${kitPaths.projectDir.relative(contextDir).value} not found`);
            continue;
        }

        const env = new Map(
            [
                ...objectEntries(service.build?.args ?? {}),
                ...objectEntries(service.environment ?? {}),
            ].filter((entry): entry is [string, string] => entry[1] !== null),
        );

        for (const { source, target } of service.secrets ?? []) {
            env.set(new Path(target ?? source).basename(), profileEnv.get(config.secrets?.[source]?.environment ?? '') ?? '');
        }

        // Bun expands $ even in single quotes, and an escape for it would stay in the value for the other loaders.
        const expandedKeys = [...env].flatMap(([key, value]) => value.includes('$') ? [key] : []);
        if (expandedKeys.length) throw new Error(`${serviceName}: values contain a $, which Bun expands: ${expandedKeys.join(', ')}; use values without it in development`);
        const path = contextDir.join('.env.development.local');
        const written = await path.replaceFile(stringifyEnv(env, 'main/profiles/development/local.ts and main/profiles/groups/'), 0o600);
        logger.info(`${written ? 'Rendered' : 'Unchanged'} ${kitPaths.projectDir.relative(path).value} (${env.size} variables)`);
    }

    return config;
}

// Rejects a key in more than one group, such as one upstream adds after a downstream group did.
function resolveDefaults(name: string) {
    const context = {
        environment: name,
        isDevelopment: name === 'development',
        projectName,
    };

    const entries = groups.flatMap((group) => objectEntries<Record<string, ProfileValue>>(group.defaults?.(context) ?? {}));
    const keys = [
        ...entries,
        ...requiredEntries,
    ].map(([key]) => key);

    const duplicateKeys = keys.filter((key, index) => keys.indexOf(key) !== index);
    if (duplicateKeys.length) throw new Error(`Defined more than once under profiles/groups/: ${duplicateKeys.join(', ')}; keep one of each`);
    return Object.fromEntries(entries);
}

function stringifyEnv(env: Map<string, string>, source: string) {
    const quotedKeys = [...env].flatMap(([key, value]) => value.includes('\'') ? [key] : []);
    if (quotedKeys.length) throw new Error(`Values contain a single quote: ${quotedKeys.join(', ')}; remove it`);
    // Single quotes keep the value literal, newlines included, for every loader (compose, Bun except for $, dotenv, dotenvy, shell `.`).
    const lines = [...env.keys()].sort().map((key) => `${key}='${env.get(key)!}'`);
    return `# Generated by main/scripts/profile.ts from ${source}; edit those instead.\n${lines.join('\n')}\n`;
}

/**
 * Generates the .env compose reads from the profile's values, which are returned.
 */
export async function writeProfileEnv(name: string) {
    const env = await loadProfile(name);
    await getProfilePaths(name).envPath.replaceFile(stringifyEnv(env, `profiles/${name}/local.ts and profiles/groups/`), 0o600);
    return env;
}
