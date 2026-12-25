import { defineGroup } from '../define-group';
import type { ProfileContext } from '../define-group';

export const compose = defineGroup({
    title: 'Compose',
    defaults: ({
        environment,
        isDevelopment,
        projectName,
    }: ProfileContext) => ({
        DOCKER_IMAGE_TAG: isDevelopment ? 'dev' : 'latest',
        DOCKER_REGISTRY_HOST: '',
        LOGS_ROOT_PATH: `/data/projects/${projectName}/${environment}/logs`,
        NPM_CONFIG_REGISTRY: 'https://registry.npmjs.org',
        PNPM_CONFIG_REGISTRY: 'https://registry.npmjs.org',
    }),
});
