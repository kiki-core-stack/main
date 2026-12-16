// Usage: scripts/kit/run.sh scripts/check-all-repos.ts [--no-fix] [--test] [REPO...]

import { tmpdir } from 'node:os';

import { Command } from '@commander-js/extra-typings';
import { logger } from '@kikiutils/scripts-kit/logger';
import { Path } from '@kikiutils/shared/classes/path';
import { limitAsync } from 'es-toolkit';
import { execa } from 'execa';
import type {
    PackageJson,
    UnknownRecord,

} from 'type-fest';

import type { Repo } from './libs/repos';
import {
    listRepos,
    listSiblingRepos,
    mainRepo,
    selectRepos,
    siblingRepoNames,
} from './libs/repos';

interface Result {
    autofix: string[];
    failed: string[];
    log: string;
}

interface Step {
    args: string[];
    command: string;
    label: string;
}

interface Target extends Repo {
    steps: Step[];
}

const concurrency = 4;
const excerptMaxLines = 40;
const excerptTailLines = 15;
const program = new Command()
    .description(`Runs the lint, the typecheck and, with --test, the tests of main, ${siblingRepoNames.join(', ')} and the repositories under repos/, or of the named ones, ${concurrency} at a time, then prints one status line per repository, error excerpts and the files the autofix changed. Without --no-fix the lint autofixes files in place. Full logs are kept only when a check fails.`)
    .argument('[repos...]', `main, ${siblingRepoNames.join(', ')} or directory names under repos/`)
    .option('--no-fix', 'check only, without changing files')
    .option('--test', 'also run the tests: cargo test, the test script, or bun test where a tests directory exists')
    .parse();

async function checkTarget(
    { dir, steps }: Target,
    fix: boolean,
    logDir: Path,
): Promise<Result> {
    const before = fix ? await readDirtyFiles(dir) : undefined;
    const failed: string[] = [];
    let log = '';
    // Fixes run before the checks, so the checks see the corrected source.
    for (const {
        args,
        command,
        label,
    } of steps) {
        const { all, failed: stepFailed } = await execa({
            all: true,
            cwd: dir.value,
            env: {
                CARGO_TERM_COLOR: 'never',
                NO_COLOR: '1',
            },
            reject: false,
            stdin: 'ignore',
        })`${command} ${args}`;

        log += `$ ${command} ${args.join(' ')}\n${all}\n`;
        if (stepFailed) failed.push(/heap out of memory|Ineffective mark-compacts/.test(all) ? `${label}(OOM)` : label);
    }

    return {
        autofix: before ? await describeAutofix(dir, before, logDir) : [],
        failed,
        log,
    };
}

// Only what the autofix changed: a file that was already dirty is compared with its content before the run.
async function describeAutofix(dir: Path, before: Map<string, Uint8Array | undefined>, logDir: Path) {
    const changes: string[] = [];
    // A dirty file that the autofix restored to HEAD drops out of the status but still changed.
    for (const path of new Set([
        ...before.keys(),
        ...(await readDirtyFiles(dir)).keys(),
    ])) {
        let previous: Uint8Array | undefined;
        if (before.has(path)) {
            previous = before.get(path);
            if (Bun.deepEquals(previous, await readFileContent(dir.join(path)))) continue;
        } else {
            // Clean before the run, so it matched HEAD; an untracked file did not exist.
            const { failed, stdout } = await execa({
                encoding: 'buffer',
                reject: false,
                stripFinalNewline: false,
            })`git -C ${dir.value} show HEAD:${path}`;

            previous = failed ? undefined : stdout;
        }

        changes.push(await describeChange(dir, path, previous, logDir));
    }

    return changes;
}

async function describeChange(dir: Path, path: string, previous: Uint8Array | undefined, logDir: Path) {
    const previousPath = logDir.join(Bun.randomUUIDv7());
    if (previous) await previousPath.replaceFile(previous, 0o600);
    const currentPath = dir.join(path);
    const { stdout } = await execa({ reject: false })`git diff --no-index --numstat -- ${previous ? previousPath.value : '/dev/null'} ${await currentPath.isFile() ? currentPath.value : '/dev/null'}`;
    if (previous) await previousPath.remove();
    const [added, deleted] = stdout.split('\t');
    if (!stdout) return `(changed) ${path}`;
    return added === '-' ? `(binary) ${path}` : `+${added} -${deleted} ${path}`;
}

function detectTestStep(files: string[], packageManager: string, scripts: UnknownRecord): Step | undefined {
    if (files.includes('Cargo.toml')) {
        return {
            args: [
                'test',
                '--quiet',
            ],
            command: 'cargo',
            label: 'test',
        };
    }

    if ('test' in scripts) {
        return {
            args: [
                'run',
                'test',
            ],
            command: packageManager,
            label: 'test',
        };
    }

    // The backends from auto-hono keep their Bun tests under tests/ without a test script.
    if (packageManager === 'bun' && files.includes('tests')) {
        return {
            args: ['test'],
            command: 'bun',
            label: 'test',
        };
    }
}

function detectToolchain(files: string[], packageManager: string, fix: boolean): Step[] {
    // Checked first: a Rust repository also has a bun.lock for its scripts. lint.sh covers rustfmt, Clippy, Dylint, Mordant and the scripts' lint, and fails on any warning.
    if (files.includes('Cargo.toml')) {
        return [
            ...fix
                ? [
                    {
                        args: [
                            'lint.sh',
                            '-f',
                        ],
                        command: 'bash',
                        label: 'lint:fix',
                    },
                ]
                : [],
            {
                args: ['lint.sh'],
                command: 'bash',
                label: 'lint',
            },
            {
                args: [
                    'run',
                    'typecheck',
                ],
                command: packageManager,
                label: 'typecheck',
            },
        ];
    }

    return [
        {
            args: [
                'run',
                fix ? 'lint:fix' : 'lint',
            ],
            command: packageManager,
            label: 'lint',
        },
        {
            args: [
                'run',
                'typecheck',
            ],
            command: packageManager,
            label: 'typecheck',
        },
    ];
}

// eslint (stylish) errors under their file, tsc, rustc/clippy short format and cargo errors; the log tail when none match.
function excerpt(log: string) {
    const lines: string[] = [];
    let lastPath = '';
    let shownPath = '';
    for (const line of log.split('\n')) {
        // The command lines this script writes into the log.
        if (line.startsWith('$ ')) continue;
        if (/^\S/.test(line)) lastPath = line;
        if (/^\s+\d+:\d+\s+error\s/.test(line)) {
            if (lastPath !== shownPath) lines.push(shownPath = lastPath);
            lines.push(line);
        } else if (/error TS\d+/.test(line) || /^\S+:\d+:\d+: (?:error|warning)/.test(line) || (/^error(?:\[[A-Z0-9]+\])?: /.test(line) && !line.includes('could not compile'))) {
            lines.push(line);
        }
    }

    if (!lines.length) return log.trimEnd().split('\n').slice(-excerptTailLines).join('\n');
    if (lines.length <= excerptMaxLines) return lines.join('\n');
    return `${lines.slice(0, excerptMaxLines).join('\n')}\n... ${lines.length - excerptMaxLines} more lines omitted`;
}

// Selected before their manifests are read, so a conflicted manifest elsewhere does not stop the named ones.
async function findTargets(names: string[], fix: boolean, test: boolean) {
    const repos = selectRepos(
        [
            mainRepo,
            ...await listSiblingRepos(),
            ...await listRepos(),
        ],
        names,
    );

    const targets: Target[] = [];
    for (const repo of repos) {
        const packageJsonText = await repo.dir.join('package.json').readFileIfExists('utf8');
        const scripts = packageJsonText === undefined ? {} : (JSON.parse(packageJsonText) as PackageJson).scripts ?? {};
        const files = await repo.dir.readdir();
        const packageManager = files.includes('pnpm-lock.yaml') ? 'pnpm' : files.includes('bun.lock') ? 'bun' : undefined;
        if (!packageManager) {
            logger.warn(`Skipped ${repo.name}: no recognized lockfile`);
            continue;
        }

        // A package without a typecheck script, such as infra-services, only runs its lint.
        const steps = detectToolchain(files, packageManager, fix).filter(({ args, command }) => command === 'bash' || args[1]! in scripts);
        const testStep = test ? detectTestStep(files, packageManager, scripts) : undefined;
        targets.push({
            ...repo,
            steps: testStep
                ? [
                    ...steps,
                    testStep,
                ]
                : steps,
        });
    }

    return targets;
}

// Content of every file that differs from HEAD, keyed by its path from the repository root; undefined when deleted.
async function readDirtyFiles(dir: Path) {
    const { stdout } = await execa`git -C ${dir.value} status --porcelain=v1 -z --no-renames -uall`;
    const files = new Map<string, Uint8Array | undefined>();
    for (const entry of stdout.split('\0').filter(Boolean)) {
        const path = entry.slice(3);
        // Nested repositories, such as those under main's repos/, are listed as directories and checked on their own.
        if (path.endsWith('/')) continue;
        files.set(path, await readFileContent(dir.join(path)));
    }

    return files;
}

// Undefined for a missing path and for a directory, such as a submodule or a file replaced by one.
async function readFileContent(path: Path) {
    // eslint-disable-next-line scripts-kit/read-file-if-exists -- The path may be a directory, on which readFileIfExists throws.
    return await path.isFile() ? await path.readFile() : undefined;
}

const [names] = program.processedArgs;
const options = program.opts();
const targets = await findTargets(names, options.fix, options.test ?? false);
// eslint-disable-next-line scripts-kit/restricted-syntax -- Kept when a repository fails, so its full log stays readable.
const logDir = await Path.mkdtemp(new Path(tmpdir(), 'check-all-repos-'));
const results = await Promise.all(targets.map(limitAsync(
    async (target: Target) => {
        const startedAt = performance.now();
        const result = await checkTarget(target, options.fix, logDir);
        const duration = `${Math.round((performance.now() - startedAt) / 1000)}s`;
        if (result.failed.length) logger.error(`FAIL ${target.name}: ${result.failed.join(', ')} (${duration})`);
        else logger.success(`ok ${target.name} (${duration})`);

        return result;
    },
    concurrency,
)));

const failedIndexes = results.flatMap((result, index) => result.failed.length ? [index] : []);
for (const index of failedIndexes) {
    const { name } = targets[index]!;
    const { failed, log } = results[index]!;
    await logDir.join(`${name}.log`).replaceFile(log, 0o600);
    logger.info(`--- ${name}: ${failed.join(', ')} ---\n${excerpt(log)}`);
}

if (options.fix) {
    const autofix = results.flatMap((result, index) => result.autofix.length ? [`${targets[index]!.name}\n${result.autofix.map((line) => `  ${line}`).join('\n')}`] : []);
    logger.info(`Autofix changes: ${autofix.length ? `\n${autofix.join('\n')}` : 'none'}`);
}

if (failedIndexes.length) throw new Error(`${failedIndexes.length} of ${targets.length} repositories failed; fix the errors above, full logs are in ${logDir.value}`);

await logDir.remove();
logger.success(`All ${targets.length} repositories passed`);
