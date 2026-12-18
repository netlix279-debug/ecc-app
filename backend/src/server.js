import 'dotenv/config';
import { app } from './app.js';
import { db } from './db.js';

if (!db.url || !process.env.JWT_SECRET) {
  console.error('Isi DATABASE_URL dan JWT_SECRET di backend/.env');
  process.exit(1);
}
app.listen(process.env.PORT || 4000, () => console.log('API berjalan di port', process.env.PORT || 4000));
