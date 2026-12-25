// Copy to profiles/<name>/local.ts and fill in the empty values. Any default in profiles/groups/ can be overridden here too.
import { defineProfile } from '#profiles/define-profile';

export default defineProfile({
    // Domain only, without the scheme.
    ADMIN_FRONTEND_SERVER_NAME: '',

    // http://rustfs:9000 for the RustFS of infra-services, except in development, whose services run on the host.
    FILE_STORAGE_S3_ENDPOINT: '',
    FILE_STORAGE_S3_SECRET_ACCESS_KEY: '',

    // scripts/profile.ts generate replaces each placeholder with a random value once. *_KEYS rotate comma-separated (the first encrypts).
    AUTH_SECRET_ENCRYPTION_KEYS: '{{ AUTO_GENERATE }}',
    BACKEND_WS_IO_AUTH_KEY: '{{ AUTO_GENERATE }}',
    MANAGEMENT_BACKEND_COOKIE_SESSION_KEYS: '{{ AUTO_GENERATE }}',
    MANAGEMENT_BACKEND_WS_IO_AUTH_KEY: '{{ AUTO_GENERATE }}',
    MANAGEMENT_BACKEND_WS_IO_INTROSPECTION_TOKEN: '{{ AUTO_GENERATE }}',
    OPS_WORKERS_TS_WS_IO_AUTH_KEY: '{{ AUTO_GENERATE }}',
    SERVICES_BACKEND_WS_IO_AUTH_KEY: '{{ AUTO_GENERATE }}',
});
