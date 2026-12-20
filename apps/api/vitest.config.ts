import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 30000,
    hookTimeout: 60000,
    env: { NODE_ENV: 'test', BCRYPT_COST: '4', LOGIN_RATE_LIMIT_MAX: '1000' },
  },
});
