const { spawnSync } = require('../src/spawnSync.cjs');
const fs = require('fs-extra');
const path = require('upath');
const nodeCrypto = require('node:crypto');
const glob = require('glob');
const { getChecksum } = require('sbg-utility');

const isWin = process.platform === 'win32';

function sha256File(filePath) {
  const hash = nodeCrypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function collectChecksumFiles() {
  const files = new Set();
  try {
    const pkgJson = require('../package.json');
    if (Array.isArray(pkgJson.files)) {
      for (const pattern of pkgJson.files) {
        for (const match of glob.globSync(pattern, { nodir: false })) {
          const stat = fs.existsSync(match) && fs.statSync(match);
          if (!stat) continue;
          if (stat.isFile()) files.add(match);
          else if (stat.isDirectory()) {
            for (const f of glob.globSync(`${match}/**/*`, { nodir: true })) {
              files.add(f);
            }
          }
        }
      }
    }
  } catch {
    // ignore
  }
  return [...files];
}

function computeCurrentChecksum() {
  const files = collectChecksumFiles();
  if (files.length === 0) return '';
  const lines = files.map((f) => `${sha256File(f)}  ${f}`).sort();
  return nodeCrypto.createHash('sha256').update(lines.join('\n')).digest('hex');
}

function readStoredChecksum() {
  try {
    const content = fs.readFileSync(CHECKSUM_FILE, 'utf8');
    const match = content.match(/const hash = ['"]([^'"]+)['"]/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

const ESLINT_PACKAGE = '@dimaslanjaka/eslint-base-config';
const PROJECT_ROOT = path.join(__dirname, '..');
const TEST_PROJECT_ROOT = path.join(PROJECT_ROOT, 'test', 'test-project');
const fixturesDir = path.join(TEST_PROJECT_ROOT, 'fixtures');

const CHECKSUM_FILE = path.join(PROJECT_ROOT, 'src', '_auto_gen', 'checksum.cjs');

// Ensure the test project root directory exists
fs.ensureDirSync(TEST_PROJECT_ROOT);
fs.ensureDirSync(fixturesDir);

const PATHS = {
  tgz: path.join(__dirname, '..', 'release', 'dimaslanjaka-eslint-base-config.tgz'),
  checksum: path.join(TEST_PROJECT_ROOT, 'node_modules', '.tgz-checksum'),
  yarnLock: path.join(TEST_PROJECT_ROOT, 'yarn.lock')
};

/**
 * Run command synchronously
 * @param {string} command
 * @param {string[]|import('node:child_process').SpawnSyncOptions} [argsOrOptions=[]]
 * @param {import('node:child_process').SpawnSyncOptions & {throws?: boolean}} [options]
 */
function run(command, argsOrOptions = [], options = {}) {
  const isArgsArray = Array.isArray(argsOrOptions);
  const args = isArgsArray ? argsOrOptions : [];
  const opts = isArgsArray ? options : argsOrOptions;
  const { throws = true, ...spawnOpts } = opts;
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    shell: isWin,
    cwd: process.cwd(),
    ...spawnOpts
  });

  if (throws && result.status !== 0) {
    throw new Error(`Command failed: ${command} ${args.join(' ')}`);
  }

  return result;
}

/**
 * Write file with normalized trailing newline
 * @param {string} file
 * @param {string} content
 */
function writeFile(file, content) {
  fs.writeFileSync(file, `${content.trim()}\n`);
}

/**
 * Generate ESLint config file
 * @param {'mjs' | 'cjs'} type
 */
function generateConfig(type) {
  const file = path.join(TEST_PROJECT_ROOT, `eslint.config.${type}`);

  const content =
    type === 'mjs'
      ? `
import base from "${ESLINT_PACKAGE}";

export default [...base];
`
      : `
const base = require("${ESLINT_PACKAGE}");

module.exports = [...base];
`;

  writeFile(file, content);

  return file;
}

/**
 * Generate an ESM-style ESLint config file path.
 * @returns {string} The path to the generated ESM config file.
 */
const generateEsmConfig = () => generateConfig('mjs');
/**
 * Generate a CommonJS-style ESLint config file path.
 * @returns {string} The path to the generated CJS config file.
 */
const generateCjsConfig = () => generateConfig('cjs');

/**
 * Remove a generated ESLint config file produced by generateConfig.
 * @param {'mjs' | 'cjs' | 'js'} fileType - The config type/extension to clean up.
 * @returns {string} The path that was removed (or would have been removed).
 */
function cleanGeneratedConfig(fileType) {
  const file = path.join(TEST_PROJECT_ROOT, `eslint.config.${fileType}`);
  if (fs.existsSync(file)) {
    fs.unlinkSync(file);
  }
  return file;
}

/**
 * Run ESLint on file
 * @param {string} file
 * @param {string[]|import('node:child_process').SpawnSyncOptions} [argsOrOptions=[]]
 * @param {import('node:child_process').SpawnSyncOptions} [options]
 */
function runEslint(file, argsOrOptions = [], options = {}) {
  const isArgsArray = Array.isArray(argsOrOptions);
  const args = isArgsArray ? argsOrOptions : [];
  const opts = isArgsArray ? options : argsOrOptions;
  const eslintArgs = [];

  const hasConfig = args.some((arg) => arg === '-c' || arg === '--config' || arg.startsWith('--config='));

  if (!hasConfig) {
    const candidates = ['eslint.config.cjs', 'eslint.config.mjs', 'eslint.config.js']
      .map((name) => path.join(TEST_PROJECT_ROOT, name))
      .filter((candidate) => fs.existsSync(candidate));

    if (candidates.length !== 1) {
      throw new Error(`Expected one ESLint config, found ${candidates.length}: ${candidates.join(', ')}`);
    }
    eslintArgs.push('--config', candidates[0]);
  }

  eslintArgs.push(...args, file);

  return run('eslint', eslintArgs, { cwd: TEST_PROJECT_ROOT, ...opts, throws: false });
}

/**
 * Copy a fixture 'ugly' source file to a destination with the given extension.
 * @param {string} [srcFilename='ugly'] - Base name of the fixture (without extension).
 * @param {string} [destExt='js'] - Destination file extension (with or without leading dot).
 * @returns {string} The path to the written destination file.
 */
function writeUglyCodes(srcFilename = 'ugly', destExt = 'js') {
  const dest = path.join(fixturesDir, `${srcFilename}.${destExt.replace(/^\./, '')}`);
  const uglySource = path.join(PROJECT_ROOT, 'test', 'fixtures', `${srcFilename}.txt`);

  writeFile(dest, fs.readFileSync(uglySource, 'utf8'));

  return dest;
}

/**
 * Install the packed tarball into the test workspace if needed.
 *
 * Checks for an existing TGZ file, compares checksums against a cached value,
 * and runs a package manager (npm or yarn) with the local tarball path when a
 * fresh install is required. Skips installation when the dependency tree is
 * already up to date.
 *
 * @param {Object} [options={}]
 * @param {boolean} [options.cache=true] - When true, skips installation if checksums match.
 * @param {boolean} [options.debug=false] - When true, logs debug information to stdout.
 * @param {'npm' | 'yarn'} [options.pkgMgr='yarn'] - Package manager to use for install.
 * @param {'esm' | 'cjs'} [options.pkgType='cjs'] - Package type for the test project's package.json.
 * @returns {Promise<boolean>} `true` if installation ran, `false` if skipped due to cache.
 */
async function setup({ cache = true, debug = false, pkgMgr = 'yarn', pkgType = 'cjs' } = {}) {
  const log = (...args) => debug && console.log(...args);

  // Ensure the test project root directory exists
  fs.ensureDirSync(TEST_PROJECT_ROOT);

  log(`setup: Starting setup (cache=${cache}, pkgMgr=${pkgMgr}, pkgType=${pkgType})`);

  if (!(await fs.pathExists(PATHS.tgz))) {
    throw new Error(`TGZ file not found: ${PATHS.tgz}`);
  }

  let shouldInstall = true;
  let currentChecksum = '';

  if (cache) {
    const nodeModulesPath = path.join(TEST_PROJECT_ROOT, 'node_modules');

    const [hasYarnLock, hasNodeModules] = await Promise.all([
      fs.pathExists(PATHS.yarnLock),
      fs.pathExists(nodeModulesPath)
    ]);

    const yarnLockContent = hasYarnLock ? (await fs.readFile(PATHS.yarnLock, 'utf8')).trim() : '';

    currentChecksum = await getChecksum(PATHS.tgz);

    const previousChecksum = (await fs.pathExists(PATHS.checksum))
      ? (await fs.readFile(PATHS.checksum, 'utf8')).trim()
      : '';

    shouldInstall = !hasYarnLock || !yarnLockContent || !hasNodeModules || currentChecksum !== previousChecksum;

    log({
      hasYarnLock,
      hasNodeModules,
      currentChecksum,
      previousChecksum,
      shouldInstall
    });

    if (!shouldInstall) {
      log('Dependencies already up to date, skipping yarn install');

      return false;
    }
  }

  // ensure package.json exists for yarn add
  const packageJsonPath = path.join(TEST_PROJECT_ROOT, 'package.json');
  if (!(await fs.pathExists(packageJsonPath))) {
    await fs.writeJson(
      packageJsonPath,
      {
        private: true,
        name: 'test-project',
        version: '1.0.0',
        ...(pkgType === 'esm' ? { type: 'module' } : {}),
        devDependencies: {
          [ESLINT_PACKAGE]: `file:${PATHS.tgz}`
        }
      },
      { spaces: 2 }
    );
  }

  // ensure yarn.lock exists for yarn add (npm does not use yarn.lock)
  if (pkgMgr === 'yarn') {
    const yarnLockPath = path.join(TEST_PROJECT_ROOT, 'yarn.lock');
    if (!(await fs.pathExists(yarnLockPath))) {
      await fs.writeFile(yarnLockPath, '');
    }
  }

  // ensure package-lock.json exists for npm install
  if (pkgMgr === 'npm') {
    const packageLockPath = path.join(TEST_PROJECT_ROOT, 'package-lock.json');
    if (!(await fs.pathExists(packageLockPath))) {
      await fs.writeFile(packageLockPath, '');
    }
  }

  log(cache ? 'Installing package...' : 'Cache disabled, forcing yarn install...');

  if (pkgMgr === 'yarn') {
    run('yarn', ['add', `${ESLINT_PACKAGE}@file:${PATHS.tgz}`], {
      cwd: TEST_PROJECT_ROOT,
      stdio: 'inherit',
      shell: isWin,
      throws: true
    });
  } else {
    run('npm', ['install', `${ESLINT_PACKAGE}@file:${PATHS.tgz}`], {
      cwd: TEST_PROJECT_ROOT,
      stdio: 'inherit',
      shell: isWin,
      throws: true
    });
  }

  // always update checksum after installation to ensure it reflects the current state
  await fs.writeFile(PATHS.checksum, currentChecksum);

  log('setup: Completed');

  return true;
}

/**
 * Build the package and create a packed tarball in the project root.
 * When cache is true, compares the current source-file checksum
 * against the last generated hash in src/_auto_gen/checksum.cjs and skips
 * build+pack if they match.
 * @param {boolean} [cache=false] - When true, skips rebuild if checksum is unchanged.
 * @returns {void}
 */
function buildPackage(cache = false) {
  if (cache) {
    const storedHash = readStoredChecksum();
    const currentHash = computeCurrentChecksum();
    if (storedHash && storedHash === currentHash) {
      console.log('build: checksum unchanged, skipping build and pack');
      return;
    }
  }

  run('yarn', ['run', 'build'], {
    cwd: PROJECT_ROOT,
    stdio: 'inherit',
    shell: isWin,
    throws: true
  });

  run('yarn', ['run', 'pack'], {
    cwd: PROJECT_ROOT,
    stdio: 'inherit',
    shell: isWin,
    throws: true
  });
}

module.exports = {
  fixturesDir,
  generateEsmConfig,
  generateCjsConfig,
  cleanGeneratedConfig,
  runEslint,
  writeUglyCodes,
  setup,
  buildPackage,
  run,
  TEST_PROJECT_ROOT
};
