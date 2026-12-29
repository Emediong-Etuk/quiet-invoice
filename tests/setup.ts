import { execFileSync } from 'node:child_process';
export default function setup() {
  execFileSync('node', ['scripts/migrate.mjs'], { env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://qi@localhost:5544/qi_test' }, stdio: 'inherit' });
}
