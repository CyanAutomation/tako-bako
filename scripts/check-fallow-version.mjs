import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const expected = '4.0.1';
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const installed = JSON.parse(readFileSync(new URL('../node_modules/fallow/package.json', import.meta.url), 'utf8'));
const cli = spawnSync(fileURLToPath(new URL('../node_modules/.bin/fallow', import.meta.url)), ['--version'], {
  encoding: 'utf8',
});
const lockPlatforms = Object.entries(lock.packages ?? {})
  .filter(([path]) => path.startsWith('node_modules/@fallow-cli/'));

const checks = [
  ['package.json', manifest.devDependencies?.fallow === expected],
  ['package-lock root dependency', lock.packages?.['']?.devDependencies?.fallow === expected],
  ['package-lock Fallow package', lock.packages?.['node_modules/fallow']?.version === expected],
  ['installed Fallow package', installed.version === expected],
  ['all eight platform packages with integrity', lockPlatforms.length === 8
    && lockPlatforms.every(([, entry]) => entry.version === expected && typeof entry.integrity === 'string')],
  ['Fallow CLI process', cli.status === 0 && cli.error === undefined],
  ['Fallow CLI version', /^fallow 4\.0\.1$/m.test(cli.stdout ?? '')],
  ['signed CLI verification', /verified: yes.*fallow 4\.0\.1 signed/s.test((cli.stdout ?? '') + (cli.stderr ?? ''))],
];
const failed = checks.filter(([, passed]) => !passed).map(([name]) => name);
if (failed.length) {
  console.error('Fallow 4.0.1 verification failed: ' + failed.join(', '));
  process.exitCode = 2;
} else {
  console.log('Verified lockfile, package, platform integrity, signed Fallow CLI, and exact version 4.0.1.');
}
