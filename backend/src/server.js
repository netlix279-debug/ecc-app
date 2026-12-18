import 'dotenv/config';
import { app } from './app.js';

if (!process.env.DATABASE_URL || !process.env.JWT_SECRET) {
  console.error('Isi DATABASE_URL dan JWT_SECRET di backend/.env');
  process.exit(1);
}
app.listen(process.env.PORT || 4000, () => console.log('API berjalan di port', process.env.PORT || 4000));
