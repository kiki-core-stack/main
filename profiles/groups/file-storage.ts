import { defineGroup } from '../define-group';
import type { ProfileContext } from '../define-group';

export const fileStorage = defineGroup({
    title: 'File storage',
    required: [
        'FILE_STORAGE_S3_ENDPOINT',
        'FILE_STORAGE_S3_SECRET_ACCESS_KEY',
    ],
    defaults: ({ environment, projectName }: ProfileContext) => ({
        FILE_STORAGE_S3_ACCESS_KEY_ID: `${projectName}-${environment}`,
        FILE_STORAGE_S3_REGION: 'us-east-1',
    }),
    hints: {
        FILE_STORAGE_S3_ENDPOINT: 'http://rustfs:9000 in production with infra-services, its address on the host in development',
        FILE_STORAGE_S3_REGION: 'us-east-1 for RustFS / MinIO, auto for R2',
    },
});
