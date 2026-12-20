import 'dotenv/config';
import { createApp } from './app';
import { env } from './config';
import { createPool, pgDb } from './core/db';

if (!env.DATABASE_URL) {
  console.error('Isi DATABASE_URL di apps/api/.env');
  process.exit(1);
}
const app = createApp({ db: pgDb(createPool(env.DATABASE_URL)) });
app.listen(env.PORT, () => console.log(`API berjalan di port ${env.PORT}`));
