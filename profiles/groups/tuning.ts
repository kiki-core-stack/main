import { defineGroup } from '../define-group';
import type { ProfileContext } from '../define-group';

export const tuning = defineGroup({
    title: 'Tuning',
    defaults: ({ isDevelopment }: ProfileContext) => ({
        EMAIL_SEND_JOB_WORKER_CONCURRENCY: 4,
        MANAGEMENT_BACKEND_SERVER_WORKERS: isDevelopment ? 1 : 4,
        SMS_SEND_JOB_WORKER_CONCURRENCY: 4,
    }),
});
