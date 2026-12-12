import { beforeAll, describe, expect, jest, test } from '@jest/globals';
import fs from 'fs-extra';
import { fileURLToPath } from 'node:url';
import path from 'upath';
import { setup as setupModule, TEST_PROJECT_ROOT, buildPackage } from './setup.cjs';
import { spawnSync } from '../src/spawnSync.cjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
jest.setTimeout(120000);

describe('Validate tarball', () => {
  beforeAll(async () => {
    await setupModule({ cache: false });
    await buildPackage(true);
  });

  test('should have a valid tarball', async () => {
    const tgzPath = path.join(__dirname, '../release/dimaslanjaka-eslint-base-config.tgz');
    const tgzExists = await fs.pathExists(tgzPath);
    expect(tgzExists).toBe(true);

    const postInstallPath = path.join(__dirname, '../postinstall.cjs');
    const postInstallExists = await fs.pathExists(postInstallPath);
    expect(postInstallExists).toBe(true);
  });

  test('should required files exist in node_modules after installation', async () => {
    const nodeModulesPath = path.join(TEST_PROJECT_ROOT, 'node_modules', '@dimaslanjaka', 'eslint-base-config');
    const packageJsonPath = path.join(nodeModulesPath, 'package.json');
    const packageJsonExists = await fs.pathExists(packageJsonPath);
    expect(packageJsonExists).toBe(true);

    const postInstallPath = path.join(nodeModulesPath, 'postinstall.cjs');
    const postInstallExists = await fs.pathExists(postInstallPath);
    expect(postInstallExists).toBe(true);

    const files = ['dist/eslint.config.mjs', 'dist/eslint.config.cjs', 'dist/eslint.config.d.ts'];
    for (const file of files) {
      const filePath = path.join(nodeModulesPath, file);
      const fileExists = await fs.pathExists(filePath);
      expect(fileExists).toBe(true);
    }
  });

  test('should valid execution postinstall script', async () => {
    const nodeModulesPath = path.join(TEST_PROJECT_ROOT, 'node_modules', '@dimaslanjaka', 'eslint-base-config');
    const postInstallPath = path.join(nodeModulesPath, 'postinstall.cjs');

    const result = spawnSync('node', [postInstallPath], {
      stdio: 'pipe',
      shell: process.platform === 'win32',
      cwd: TEST_PROJECT_ROOT
    });

    expect(result.status).toBe(0);
  });
});
