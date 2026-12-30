// Builds the installer and the portable version into release/.
const { spawnSync } = require('child_process');
const path = require('path');

const env = { ...process.env };
if (process.platform === 'linux') env.PATH = path.join(__dirname, 'tools') + path.delimiter + env.PATH;   // tools/wine
const cli = path.join(__dirname, 'node_modules/electron-builder/cli.js');
const { status } = spawnSync(process.execPath, [cli, '--win', '--x64', '--publish', 'never'], { cwd: __dirname, env, stdio: 'inherit' });
process.exit(status ?? 1);
