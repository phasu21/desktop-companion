import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
const PERSONA_PATH = resolve(REPO_ROOT, '.scratch/mp-test/personas/dev.json');

const WEBKIT_DB =
  '/Users/alkanepk/Library/WebKit/floating-companion/WebsiteData/Default/Gsi2OkdPuMr0dbChMae7x2E_wBKKXWOm6vmpx-N9-NE/Gsi2OkdPuMr0dbChMae7x2E_wBKKXWOm6vmpx-N9-NE/LocalStorage/localstorage.sqlite3';

function decodeValue(raw: string | Buffer | Uint8Array): string {
  if (typeof raw === 'string') {
    return raw;
  }
  return Buffer.from(raw).toString('utf16le');
}

export async function loadDevPersonaFromTauri(): Promise<void> {
  const db = new DatabaseSync(WEBKIT_DB);
  const settingsRow = db
    .prepare("SELECT value FROM ItemTable WHERE key = 'desktop-companion.presence-settings.v1'")
    .get() as { value: string | Buffer | Uint8Array } | undefined;
  const tokenRow = db
    .prepare("SELECT value FROM ItemTable WHERE key = 'desktop-companion.spacetime-token.v1'")
    .get() as { value: string | Buffer | Uint8Array } | undefined;

  if (!tokenRow) {
    throw new Error('No SpacetimeDB token found in Tauri localStorage. Open the Presence panel once while dev is running.');
  }

  const settings = settingsRow ? JSON.parse(decodeValue(settingsRow.value)) : {};
  const token = decodeValue(tokenRow.value);

  await mkdir(dirname(PERSONA_PATH), { recursive: true });
  await writeFile(
    PERSONA_PATH,
    `${JSON.stringify(
      {
        name: 'dev',
        token,
        displayName: settings.displayName ?? 'Desktop Friend',
        avatarColor: settings.avatarColor ?? '#4f8cff',
        roomCode: settings.roomCode,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
}

export async function saveDevRoomCode(roomCode: string): Promise<void> {
  const db = new DatabaseSync(WEBKIT_DB);
  const settingsRow = db
    .prepare("SELECT value FROM ItemTable WHERE key = 'desktop-companion.presence-settings.v1'")
    .get() as { value: string | Buffer | Uint8Array } | undefined;

  const settings = settingsRow ? JSON.parse(decodeValue(settingsRow.value)) : {};
  settings.roomCode = roomCode;
  const encoded = Buffer.from(JSON.stringify(settings), 'utf16le');

  db.prepare('UPDATE ItemTable SET value = ? WHERE key = ?').run(encoded, 'desktop-companion.presence-settings.v1');

  const persona = JSON.parse(await readFile(PERSONA_PATH, 'utf8'));
  persona.roomCode = roomCode;
  await writeFile(PERSONA_PATH, `${JSON.stringify(persona, null, 2)}\n`, 'utf8');
}

const isMain = process.argv[1]?.endsWith('load-dev-persona.ts');
if (isMain) {
  loadDevPersonaFromTauri()
    .then(() => console.log(`Synced dev persona to ${PERSONA_PATH}`))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
