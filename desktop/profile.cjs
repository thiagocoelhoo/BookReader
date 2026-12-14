const { existsSync, statSync, lstatSync, readdirSync, mkdirSync, mkdtempSync, cpSync, chmodSync, renameSync, rmdirSync } = require('node:fs');
const path = require('node:path');

// Explicit names only: never sweep unknown files or the user-facing library.
const legacyEntries = new Set([
  'blob_storage', 'Cache', 'Code Cache', 'Crashpad', 'Crash Reports',
  'DawnGraphiteCache', 'DawnWebGPUCache', 'Dictionaries', 'Extension State',
  'GPUCache', 'GPUPersistentCache', 'GrShaderCache', 'ShaderCache',
  'IndexedDB', 'Local Storage', 'Session Storage', 'Shared Dictionary',
  'WebStorage', 'Service Worker', 'Network', 'File System',
  'Local State', 'Network Persistent State', 'Preferences', 'Secure Preferences',
  'window.json', 'DevToolsActivePort',
]);
const legacyEntry = name => legacyEntries.has(name) || /^(declarative_performance_observer\.db|DIPS|Trust Tokens|Cookies|QuotaManager|SharedStorage)(-journal|-wal|-shm)?$/.test(name);

function archiveLegacyProfile(root) {
  const entries = readdirSync(root).filter(legacyEntry);
  if (!entries.length) return;
  const backups = path.join(root, 'backups');
  if (!existsSync(backups)) mkdirSync(backups, { mode: 0o700 });
  if (lstatSync(backups).isSymbolicLink() || !lstatSync(backups).isDirectory()) throw new Error(`${backups} deve ser uma pasta real.`);
  let destination = path.join(backups, 'perfil-antigo');
  try { mkdirSync(destination, { mode: 0o700 }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // A previous backup (including an interrupted batch) is never overwritten.
    destination = mkdtempSync(path.join(backups, 'perfil-antigo-'));
  }
  try {
    for (const name of entries) renameSync(path.join(root, name), path.join(destination, name));
  } catch (error) {
    throw new Error(`Não foi possível concluir a organização do perfil antigo. Nenhum dado foi apagado; os arquivos já movidos estão em ${destination} e os restantes continuam em ${root}. Motivo: ${error.message}`);
  }
}

// Called only after acquiring the legacy single-instance lock. An older
// running version must finish writing before its Chromium stores are copied.
function prepareProfile(home, legacy) {
  const root = path.join(home, '.bookreader');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const destination = path.join(root, 'perfil');
  if (existsSync(destination)) {
    if (lstatSync(destination).isSymbolicLink() || !statSync(destination).isDirectory()) throw new Error(`${destination} deve ser uma pasta real.`);
    archiveLegacyProfile(root);
    return destination;
  }
  // Earlier builds placed Chromium directly at ~/.bookreader. Keep that
  // profile intact as a backup while separating it from the user-facing data.
  if (['Local Storage', 'IndexedDB', 'window.json'].some(name => existsSync(path.join(root, name)))) legacy = root;
  const hasLegacyData = existsSync(legacy) && statSync(legacy).isDirectory();
  if (!hasLegacyData) {
    mkdirSync(destination, { mode: 0o700 });
    archiveLegacyProfile(root);
    return destination;
  }
  // Publish only a complete copy. A failed migration never leaves a partial
  // destination that would be mistaken for an initialized profile next time.
  const staging = mkdtempSync(path.join(home, '.bookreader-migration-'));
  const copy = path.join(staging, 'profile');
  try {
    cpSync(legacy, copy, {
      recursive: true, force: false, errorOnExist: true,
      filter: source => {
        const relative = path.relative(legacy, source);
        if (legacy === root && /^(perfil|backups|desenvolvimento|biblioteca|anotacoes|lixeira|importacoes|configuracoes\.json|biblioteca\.json|organizacao-pendente\.json)([/\\]|$)/.test(relative)) return false;
        return !relative || !/^(Singleton[^/\\]*|DevToolsActivePort)$/.test(relative);
      },
    });
    chmodSync(copy, 0o700);
    renameSync(copy, destination);
  } catch (error) {
    throw new Error(`Não foi possível copiar os dados antigos para ${destination}. Os dados originais foram preservados. Cópia incompleta em ${staging}. Motivo: ${error.message}`);
  }
  try { rmdirSync(staging); } catch { /* An empty staging folder is harmless. */ }
  archiveLegacyProfile(root);
  return destination;
}

module.exports = { prepareProfile };
