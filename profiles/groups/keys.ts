import { defineGroup } from '../define-group';

export const keys = defineGroup({
    // *_KEYS rotate comma-separated (the first encrypts).
    required: {
        AUTH_SECRET_ENCRYPTION_KEYS: { generated: true },
        BACKEND_WS_IO_AUTH_KEY: { generated: true },
        MANAGEMENT_BACKEND_COOKIE_SESSION_KEYS: { generated: true },
        MANAGEMENT_BACKEND_WS_IO_AUTH_KEY: { generated: true },
        MANAGEMENT_BACKEND_WS_IO_INTROSPECTION_TOKEN: { generated: true },
        OPS_WORKERS_TS_WS_IO_AUTH_KEY: { generated: true },
        SERVICES_BACKEND_WS_IO_AUTH_KEY: { generated: true },
    },
});
