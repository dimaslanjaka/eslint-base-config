import { beforeAll, describe, expect, jest, test } from '@jest/globals';
import fs from 'fs-extra';
import { parse } from 'jsonc-parser';
import { fileURLToPath } from 'node:url';
import path from 'upath';
import { setup, buildPackage, run, TEST_PROJECT_ROOT } from './setup.cjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SETTINGS_URL =
  'https://raw.githubusercontent.com/dimaslanjaka/php-proxy-hunter/refs/heads/master/.vscode/settings.json';
const packageDir = path.join(TEST_PROJECT_ROOT, 'node_modules', '@dimaslanjaka', 'eslint-base-config');
const testSettingsPath = path.join(TEST_PROJECT_ROOT, '.vscode', 'settings.json');
const moduleSettingsPath = path.join(__dirname, '..', '.vscode', 'settings.json');

const readJsonc = (file) => parse(fs.readFileSync(file, 'utf8'));

function findDuplicates(value, location = 'root') {
  if (!value || typeof value !== 'object') return [];
  const nested = Object.entries(value).flatMap(([key, child]) => findDuplicates(child, `${location}.${key}`));
  if (!Array.isArray(value)) return nested;
  const items = value.map((item) => JSON.stringify(item));
  const own = items.filter((item, i) => items.indexOf(item) !== i).map((item) => `${location}: ${item}`);
  return [...own, ...nested];
}

async function runPostinstall() {
  fs.rmSync(path.join(packageDir, '.postinstall-run'), { recursive: true, force: true });
  const result = await run('node', [path.join(packageDir, 'postinstall.cjs')], {
    cwd: TEST_PROJECT_ROOT,
    env: { ...process.env, INIT_CWD: TEST_PROJECT_ROOT },
    stdio: 'inherit'
  });
  expect(result.status).toBe(0);
}

describe('eslint base config vscode settings', () => {
  jest.setTimeout(300000);

  let original;

  beforeAll(async () => {
    await buildPackage();
    await setup({ cache: false, debug: true, pkgType: 'esm' });

    // Write after setup so setup cannot overwrite it
    const response = await fetch(SETTINGS_URL);
    if (!response.ok) throw new Error(`Download failed: ${response.status}`);
    original = { ...parse(await response.text()), 'test.userKey': ['keep-me'] };
    fs.outputJsonSync(testSettingsPath, original, { spaces: 2 });

    await runPostinstall();
  });

  test('keeps user settings', () => {
    const merged = readJsonc(testSettingsPath);
    for (const key of Object.keys(original)) {
      expect(merged).toHaveProperty([key]);
    }
    expect(merged['test.userKey']).toEqual(['keep-me']);
  });

  test('adds module settings', () => {
    const merged = readJsonc(testSettingsPath);
    const moduleSettings = readJsonc(moduleSettingsPath);

    for (const key of ['terminal.integrated.env.linux', 'terminal.integrated.env.windows']) {
      expect(moduleSettings[key]).toBeDefined();
      expect(merged[key]).toEqual(expect.objectContaining(moduleSettings[key]));
    }
    const profile = 'terminal.integrated.defaultProfile.windows';
    expect(moduleSettings[profile]).toBeDefined();
    expect(merged[profile]).toBe(moduleSettings[profile]);

    for (const key of ['eslint.debug', 'eslint.enable', 'eslint.useFlatConfig']) {
      expect(merged[key]).toBe(true);
    }
  });

  test('is idempotent and has no duplicates', async () => {
    const first = readJsonc(testSettingsPath);
    await runPostinstall();
    const second = readJsonc(testSettingsPath);

    expect(second).toEqual(first);
    expect(findDuplicates(second)).toEqual([]);
  });
});
