import { defineGroup } from '../define-group';

export const gateway = defineGroup({
    defaults: () => ({
        // Only the dev gateway reads it.
        GATEWAY_EXPOSE_HOST: '127.0.0.1',
        // Unique per project and environment on the same machine.
        GATEWAY_EXPOSE_PORT: 10000,
    }),
    required: { ADMIN_FRONTEND_SERVER_NAME: { hint: 'domain only, without the scheme' } },
});
