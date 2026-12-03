const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function getElectronSqliteBinary() {
  const nativeDirectory = path.join(__dirname, '..', 'native', 'better-sqlite3-electron', 'build', 'Release');
  const binaryPath = path.join(nativeDirectory, 'better_sqlite3.node');
  const metadataPath = path.join(nativeDirectory, '.forge-meta');
  const metadata = fs.readFileSync(metadataPath, 'utf8').trim();
  const electronBinary = require('electron');
  const modulePath = path.join(__dirname, '..', 'native', 'better-sqlite3-electron');
  const validationScript = `const Database = require(${JSON.stringify(modulePath)}); const db = new Database(':memory:'); const ok = db.prepare('SELECT 1 AS ok').get().ok; db.close(); if (ok !== 1) throw new Error('SQLite smoke test failed'); console.log(JSON.stringify({ abi: process.versions.modules, ok }));`;
  const runtime = JSON.parse(execFileSync(electronBinary, ['--eval', validationScript], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
  }).trim());
  const expectedMetadata = `${process.arch}--${runtime.abi}`;

  if (!fs.existsSync(binaryPath)) {
    throw new Error(`Module SQLite Electron introuvable: ${binaryPath}`);
  }
  if (metadata !== expectedMetadata || runtime.ok !== 1) {
    throw new Error(`Module SQLite incompatible: ${metadata}; attendu ${expectedMetadata}`);
  }

  return binaryPath;
}

module.exports = getElectronSqliteBinary;

if (require.main === module) {
  console.log(`Module SQLite Electron vérifié: ${getElectronSqliteBinary()}`);
}
