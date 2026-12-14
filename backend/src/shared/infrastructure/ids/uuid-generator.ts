import { randomUUID } from 'node:crypto';

import type { IdGenerator } from '../../application/id-generator.port';

export const uuidGenerator: IdGenerator = { next: () => randomUUID() };
