import { defineGroup } from '../define-group';

export const keys = defineGroup({
    title: 'Keys; *_KEYS rotate comma-separated (the first encrypts)',
    generated: [
        'AUTH_SECRET_ENCRYPTION_KEYS',
        'BACKEND_WS_IO_AUTH_KEY',
        'MANAGEMENT_BACKEND_COOKIE_SESSION_KEYS',
        'MANAGEMENT_BACKEND_WS_IO_AUTH_KEY',
        'MANAGEMENT_BACKEND_WS_IO_INTROSPECTION_TOKEN',
        'OPS_WORKERS_TS_WS_IO_AUTH_KEY',
        'SERVICES_BACKEND_WS_IO_AUTH_KEY',
    ],
});
