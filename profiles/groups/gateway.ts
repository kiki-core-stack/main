import { defineGroup } from '../define-group';

export const gateway = defineGroup({
    title: 'Gateway',
    required: ['ADMIN_FRONTEND_SERVER_NAME'],
    defaults: () => ({
        GATEWAY_EXPOSE_HOST: '127.0.0.1',
        GATEWAY_EXPOSE_PORT: 10000,
    }),
    hints: {
        ADMIN_FRONTEND_SERVER_NAME: 'domain only, without the scheme',
        GATEWAY_EXPOSE_HOST: 'development only',
        GATEWAY_EXPOSE_PORT: 'unique per project and environment on the same machine',
    },
});
