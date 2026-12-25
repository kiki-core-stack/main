import { defineGroup } from '../define-group';

export const devServers = defineGroup({
    title: 'Dev servers, development only; ports: unique per project on the same machine',
    defaults: () => ({
        ADMIN_FRONTEND_PORT: 10003,
        MANAGEMENT_BACKEND_PORT: 10002,
        WS_IO_SERVER_PORT: 10001,
        VALIDATE_RESPONSES: false,
    }),
});
