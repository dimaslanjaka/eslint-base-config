'use strict';

const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

const { delimiter, resolve } = path;

/**
 * Get project-local executable directories.
 *
 * @param {string} cwd
 * @returns {string[]}
 */
function getExecutablePaths(cwd = process.cwd()) {
  const paths = [
    // Node.js binaries
    'node_modules/.bin',

    // Python virtual environments
    'venv/bin',
    'venv/Scripts',

    // Python alternative
    '.venv/bin',
    '.venv/Scripts',

    // PHP Composer
    'vendor/bin'
  ];

  return paths.map((directory) => resolve(cwd, directory)).filter((directory) => fs.existsSync(directory));
}

/**
 * Extend PATH without modifying process.env.
 *
 * @param {object} options
 * @returns {object}
 */
function extendPath(options = {}) {
  const { cwd = process.cwd(), env = process.env, extraPaths = [] } = options;

  const existingPath = env.PATH || env.Path || '';

  const paths = [...getExecutablePaths(cwd), ...extraPaths.map((directory) => resolve(cwd, directory)), existingPath];

  return {
    ...env,
    PATH: [...new Set(paths.filter(Boolean))].join(delimiter)
  };
}

/**
 * Execute a command synchronously with extended PATH.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {object} options
 * @returns {import('node:child_process').SpawnSyncReturns<Buffer>}
 */
function spawnSync(command, args = [], options = {}) {
  const cwd = options.cwd || process.cwd();

  return childProcess.spawnSync(command, args, {
    ...options,
    env: extendPath({
      cwd,
      env: options.env || process.env,
      extraPaths: options.extraPaths || []
    })
  });
}

module.exports = {
  spawnSync,
  extendPath,
  getExecutablePaths
};
