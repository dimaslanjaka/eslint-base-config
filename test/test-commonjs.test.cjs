const fs = require('fs-extra');
const path = require('upath');
const setupModule = require('./setup.cjs');

// Add rule IDs that ugly code must trigger, e.g. 'prettier/prettier'
const EXPECTED_RULES = [];

describe('eslint base config integration (cjs)', () => {
  jest.setTimeout(300000);

  /** @type {string} */
  let uglyJsPath;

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
   * Write a file next to ugly.js. It is removed with TEST_PROJECT_ROOT.
   * @param {string} relativePath
   * @param {string} content
   */
  function writeTemp(relativePath, content) {
    const file = path.join(path.dirname(uglyJsPath), relativePath);
    fs.outputFileSync(file, content);
    return file;
  }

  function removeProject() {
    // fs.rmSync(setupModule.TEST_PROJECT_ROOT, { recursive: true, force: true });
  }

  beforeAll(async () => {
    removeProject();
    await setupModule.buildPackage(true);
    await setupModule.setup({ cache: false, debug: true, pkgType: 'cjs' });
    setupModule.generateCjsConfig();
  });

  beforeEach(() => {
    // Reset ugly.js before each test
    uglyJsPath = setupModule.writeUglyCodes();
  });

  // Assumes all generated files are inside TEST_PROJECT_ROOT
  afterAll(removeProject);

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
    const customConfig = path.join(setupModule.TEST_PROJECT_ROOT, 'eslint.custom.cjs');

    fs.writeFileSync(
      customConfig,
      [
        `const base = require('./eslint.config.cjs');`,
        `module.exports = [...[base].flat(), { ignores: ['**/dist/**'] }];`,
        ''
      ].join('\n')
    );

    const file = writeTemp('dist/ignored.js', 'var  x=1\n');
    const { status, report } = lint(file, ['--config', customConfig]);

    expect(status).toBe(0);
    expect(report.messages[0]?.message).toMatch(/ignored/i);
  });
});
