import 'dotenv/config';
import { createApp } from './app';
import { env } from './config';

createApp().listen(env.PORT, () => console.log(`API berjalan di port ${env.PORT}`));
