// Creates the Order.externalId unique index before `prisma db push`, so the
// push does not need --accept-data-loss. No-op when the database URL is
// missing or the Order table has not been created yet.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sqlFile = join(here, 'migrations/20261226_order_external_id_unique.sql');

export function ensureOrderExternalIdUnique(): number {
  if (!process.env.DATABASE_URL && !process.env.DIRECT_URL) {
    console.info('[db:unique] DATABASE_URL/DIRECT_URL unset, skip Order.externalId unique index');
    return 0;
  }
  const result = spawnSync(
    'prisma',
    ['db', 'execute', '--file', sqlFile, '--schema', join(here, 'schema.prisma')],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  );
  return result.status ?? 1;
}

const status = ensureOrderExternalIdUnique();
if (status !== 0) process.exit(status);
