import { defineGroup } from '../define-group';

export const fileStorage = defineGroup({
    defaults: ({ environment, projectName }) => ({
        FILE_STORAGE_S3_ACCESS_KEY_ID: `${projectName}-${environment}`,
        // us-east-1 for RustFS / MinIO; 'auto' for R2.
        FILE_STORAGE_S3_REGION: 'us-east-1',
    }),
    required: {
        FILE_STORAGE_S3_ENDPOINT: { hint: 'http://rustfs:9000 in production with infra-services, its address on the host in development' },
        FILE_STORAGE_S3_SECRET_ACCESS_KEY: {},
    },
});
