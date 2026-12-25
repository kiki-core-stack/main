import { defineGroup } from '../define-group';

export const devServers = defineGroup({
    // Ports: unique per project on the same machine.
    defaults: () => ({
        ADMIN_FRONTEND_PORT: 10003,
        MANAGEMENT_BACKEND_PORT: 10002,
        VALIDATE_RESPONSES: false,
        WS_IO_SERVER_PORT: 10001,
    }),
});
