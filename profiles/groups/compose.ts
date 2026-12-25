import { defineGroup } from '../define-group';

export const compose = defineGroup({
    defaults: ({ environment, projectName }) => ({
        DOCKER_IMAGE_TAG: 'latest',
        DOCKER_REGISTRY_HOST: '',
        LOGS_ROOT_PATH: `/data/projects/${projectName}/${environment}/logs`,
        NPM_CONFIG_REGISTRY: 'https://registry.npmjs.org',
        PNPM_CONFIG_REGISTRY: 'https://registry.npmjs.org',
    }),
});
