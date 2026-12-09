import { antfu } from '@antfu/eslint-config';
import { createBaseConfigs } from '@kikiutils/eslint-config/base';
import { createScriptsConfigs } from '@kikiutils/scripts-kit/eslint';

export default antfu(
    {
        ignores: [
            // ESLint lints files under `repos/` with each repo's own config, which these ignores do not reach.
            'repos/',
            // scripts/kit is a subtree maintained in scripts-kit.
            'scripts/kit/**',
        ],
        typescript: true,
    },
    createBaseConfigs('bun', { tsconfigRootDir: import.meta.dirname }),
    createScriptsConfigs(),
);
