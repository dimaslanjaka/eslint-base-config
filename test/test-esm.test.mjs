import { afterAll, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals';
import fs from 'fs-extra';
import { fileURLToPath } from 'node:url';
import path from 'upath';
import setupModule from './setup.cjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('eslint base config integration', () => {
  jest.setTimeout(300000);

  /** @type {string} */
  let eslintConfigPath;
  /** @type {string} */
  let uglyJsPath;

  beforeAll(async () => {
    fs.rmSync(setupModule.TEST_PROJECT_ROOT, { recursive: true, force: true });
    await setupModule.buildPackage(true);
    await setupModule.setup({ cache: true, debug: true, pkgType: 'esm' });
    eslintConfigPath = setupModule.generateEsmConfig();
  });

  afterAll(() => {
    // Cleanup generated files
    fs.rmSync(eslintConfigPath, { force: true });
    fs.rmSync(uglyJsPath, { force: true });
    fs.rmSync(setupModule.TEST_PROJECT_ROOT, { recursive: true, force: true });
  });

  beforeEach(() => {
    // Ensure the ugly.js file is reset before each test
    uglyJsPath = setupModule.writeUglyCodes();
  });

  test('eslint reports errors on ugly code', () => {
    const result = setupModule.runEslint(uglyJsPath, { stdio: 'pipe' });
    expect(result.status).toBe(1); // 1 = linting errors found
  });

  test('eslint --fix fixes ugly code and revalidate', () => {
    const original = fs.readFileSync(uglyJsPath, 'utf8');

    const result = setupModule.runEslint(uglyJsPath, ['--fix'], { stdio: 'pipe' });

    expect(result.status).not.toBe(2); // 2 = fatal error

    const fixed = fs.readFileSync(uglyJsPath, 'utf8');
    expect(fixed).not.toBe(original);

    const recheck = setupModule.runEslint(uglyJsPath, { stdio: 'pipe' });
    expect(recheck.status).not.toBe(2);
  });

  test('eslint does not report errors on clean code', () => {
    // Create a clean JavaScript file
    const cleanJsPath = path.join(path.dirname(uglyJsPath), 'clean.js');
    fs.writeFileSync(cleanJsPath, 'const x = 1;\nconsole.log(x);\n');

    const result = setupModule.runEslint(cleanJsPath, { stdio: 'pipe' });

    expect(result.status).toBe(0); // 0 = no errors

    // Cleanup the clean.js file
    fs.removeSync(cleanJsPath);
  });
});
