import { afterAll, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals';
import fs from 'fs-extra';
import { fileURLToPath } from 'node:url';
import path from 'upath';
import setupModule from './setup.cjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Add rule IDs that ugly code must trigger, e.g. 'prettier/prettier'
const EXPECTED_RULES = [];

describe('eslint base config integration', () => {
  jest.setTimeout(300000);

  /** @type {string | undefined} */
  let eslintConfigPath;
  /** @type {string | undefined} */
  let uglyJsPath;
  /** @type {string[]} */
  const tempFiles = [];

  /**
   * Run ESLint and return the exit status with the parsed JSON report.
   * @param {string} file
   * @param {string[]} [args]
   */
  function lint(file, args = []) {
    const result = setupModule.runEslint(file, [...args, '--format', 'json'], { stdio: 'pipe' });
    // 0 = clean, 1 = lint errors. 2 or null means ESLint itself failed
    if (![0, 1].includes(result.status)) {
      throw new Error(`ESLint failed (status ${result.status}):\n${result.stderr ?? result.error}`);
    }
    const [report] = JSON.parse(result.stdout.toString());
    return { status: result.status, report };
  }

  /**
   * Create a temporary file that is removed after all tests.
   * @param {string} relativePath
   * @param {string} content
   */
  function writeTemp(relativePath, content) {
    const file = path.join(path.dirname(uglyJsPath), relativePath);
    fs.outputFileSync(file, content);
    tempFiles.push(file);
    return file;
  }

  beforeAll(async () => {
    // fs.rmSync(setupModule.TEST_PROJECT_ROOT, { recursive: true, force: true });
    await setupModule.buildPackage(true);
    await setupModule.setup({ cache: false, debug: true, pkgType: 'esm' });
    eslintConfigPath = setupModule.generateEsmConfig();
  });

  beforeEach(() => {
    // Reset ugly.js before each test
    uglyJsPath = setupModule.writeUglyCodes();
  });

  afterAll(() => {
    for (const file of [eslintConfigPath, uglyJsPath, ...tempFiles]) {
      if (file) fs.rmSync(file, { force: true });
    }
  });

  test('generates the config and test file', () => {
    expect(fs.existsSync(eslintConfigPath)).toBe(true);
    expect(fs.existsSync(uglyJsPath)).toBe(true);
  });

  test('reports errors on ugly code', () => {
    const { status, report } = lint(uglyJsPath);
    const ruleIds = report.messages.map((m) => m.ruleId).filter(Boolean);

    expect(status).toBe(1);
    expect(report.fatalErrorCount).toBe(0);
    expect(ruleIds.length).toBeGreaterThan(0);
    expect(ruleIds).toEqual(expect.arrayContaining(EXPECTED_RULES));
  });

  test('--fix reduces the number of problems', () => {
    const original = fs.readFileSync(uglyJsPath, 'utf8');
    const before = lint(uglyJsPath).report;
    const after = lint(uglyJsPath, ['--fix']).report;

    expect(fs.readFileSync(uglyJsPath, 'utf8')).not.toBe(original);
    expect(after.fatalErrorCount).toBe(0);
    expect(after.errorCount + after.warningCount).toBeLessThan(before.errorCount + before.warningCount);
  });

  test('a second --fix changes nothing', () => {
    lint(uglyJsPath, ['--fix']);
    const firstPass = fs.readFileSync(uglyJsPath, 'utf8');

    lint(uglyJsPath, ['--fix']);
    expect(fs.readFileSync(uglyJsPath, 'utf8')).toBe(firstPass);
  });

  test('reports nothing on clean code', () => {
    const file = writeTemp('clean.js', 'const x = 1;\nconsole.log(x);\n');
    const { status, report } = lint(file);

    expect(status).toBe(0);
    expect(report.messages).toEqual([]);
  });

  test('allows extending the config with custom ignores', () => {
    const baseName = path.basename(eslintConfigPath);
    // Custom name, so runEslint doesn't pick it up automatically
    const customConfig = path.join(setupModule.TEST_PROJECT_ROOT, 'eslint.custom.mjs');

    fs.writeFileSync(
      customConfig,
      [`import base from './${baseName}';`, `export default [...[base].flat(), { ignores: ['**/dist/**'] }];`, ''].join(
        '\n'
      )
    );
    tempFiles.push(customConfig);

    const file = writeTemp('dist/ignored.js', 'var  x=1\n');
    const { status, report } = lint(file, ['--config', customConfig]);

    expect(status).toBe(0);
    expect(report.messages[0]?.message).toMatch(/ignored/i);
  });
});
