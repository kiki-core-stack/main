import { defineGroup } from '../define-group';
import type { ProfileContext } from '../define-group';

export const database = defineGroup({
    title: 'Database and Redis',
    defaults: ({
        environment,
        isDevelopment,
        projectName,
    }: ProfileContext) => ({
        MONGODB_URI: `mongodb://${isDevelopment ? '127.0.0.1' : 'mongodb'}:27017/${projectName}-${environment}?directConnection=true&replicaSet=rs0`,
        REDIS_URL: `redis://${isDevelopment ? '127.0.0.1' : 'dragonfly'}:6379`,
    }),
});
