import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { Identity } from 'spacetimedb';

import { DbConnection, tables } from '../src/module_bindings/index.ts';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
const STATE_DIR = resolve(REPO_ROOT, '.scratch/mp-test/personas');

const DEFAULT_URI = process.env.VITE_SPACETIME_URI ?? 'http://127.0.0.1:3000';
const DEFAULT_DATABASE = process.env.VITE_SPACETIME_DATABASE ?? 'desktop-companion-presence';
const CONNECT_TIMEOUT_MS = 15_000;
const ACTION_TIMEOUT_MS = 20_000;
const execFileAsync = promisify(execFile);

export type PersonaDefaults = {
  displayName: string;
  avatarColor: string;
};

export type PersonaState = {
  name: string;
  token?: string;
  identity?: string;
  displayName: string;
  avatarColor: string;
  roomId?: number;
  roomCode?: string;
};

export type RoomMemberRow = {
  memberId: bigint | number;
  roomId: bigint | number;
  identity: Identity;
  displayName: string;
  avatarColor: string;
  isActive: boolean;
  leftAt?: { microsSinceUnixEpoch?: bigint };
};

export type RoomRow = {
  roomId: bigint | number;
  roomCode: string;
};

export type TestSession = {
  conn: DbConnection;
  persona: PersonaState;
  rooms: RoomRow[];
  members: RoomMemberRow[];
};

const PERSONA_DEFAULTS: Record<string, PersonaDefaults> = {
  dev: { displayName: 'Desktop Friend', avatarColor: '#4f8cff' },
  host: { displayName: 'Test Host', avatarColor: '#4f8cff' },
  guest: { displayName: 'Test Guest', avatarColor: '#f97316' },
  guest2: { displayName: 'Test Guest 2', avatarColor: '#22c55e' },
};

function personaPath(name: string): string {
  return resolve(STATE_DIR, `${name}.json`);
}

export async function loadPersona(name: string): Promise<PersonaState> {
  const defaults = PERSONA_DEFAULTS[name] ?? {
    displayName: `Test ${name}`,
    avatarColor: '#4f8cff',
  };

  try {
    const raw = await readFile(personaPath(name), 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersonaState>;
    return {
      name,
      token: typeof parsed.token === 'string' ? parsed.token : undefined,
      identity: typeof parsed.identity === 'string' ? parsed.identity : undefined,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : defaults.displayName,
      avatarColor: typeof parsed.avatarColor === 'string' ? parsed.avatarColor : defaults.avatarColor,
      roomId: typeof parsed.roomId === 'number' ? parsed.roomId : undefined,
      roomCode: typeof parsed.roomCode === 'string' ? parsed.roomCode : undefined,
    };
  } catch {
    return { name, ...defaults };
  }
}

export async function savePersona(persona: PersonaState): Promise<void> {
  await mkdir(STATE_DIR, { recursive: true });
  await writeFile(personaPath(persona.name), `${JSON.stringify(persona, null, 2)}\n`, 'utf8');
}

function readRows<T>(iter: Iterable<T>): T[] {
  return Array.from(iter);
}

function toNumber(value: bigint | number): number {
  return typeof value === 'bigint' ? Number(value) : value;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeIdentityHex(identity: string): string {
  const trimmed = identity.trim().toLowerCase();
  return trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
}

async function runSpacetimeSql(query: string): Promise<string> {
  const path = `${process.env.HOME}/.local/bin:${process.env.PATH ?? ''}`;
  const { stdout } = await execFileAsync('spacetime', ['sql', DEFAULT_DATABASE, query, '-y'], {
    env: { ...process.env, PATH: path },
  });
  return stdout;
}

function parseSqlTable(output: string): Record<string, string>[] {
  const lines = output
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0 && !line.startsWith('WARNING') && !line.startsWith('Error'));

  const headerIndex = lines.findIndex((line) => line.includes('|') && !line.startsWith('-'));
  if (headerIndex === -1) {
    return [];
  }

  const headers = lines[headerIndex].split('|').map((cell) => cell.trim());
  const rows: Record<string, string>[] = [];

  for (const line of lines.slice(headerIndex + 2)) {
    if (!line.includes('|') || line.startsWith('-')) {
      continue;
    }

    const values = line.split('|').map((cell) => cell.trim());
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = values[index] ?? '';
    });
    rows.push(row);
  }

  return rows;
}

function parseSqlString(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

async function syncRoomFromSql(persona: PersonaState): Promise<boolean> {
  if (!persona.identity) {
    return false;
  }

  const identity = normalizeIdentityHex(persona.identity);
  const [memberOutput, roomOutput] = await Promise.all([
    runSpacetimeSql('SELECT * FROM room_member'),
    runSpacetimeSql('SELECT * FROM room'),
  ]);

  const members = parseSqlTable(memberOutput);
  const rooms = parseSqlTable(roomOutput);
  const roomCodeById = new Map(rooms.map((room) => [room.room_id, parseSqlString(room.room_code)]));

  const activeMemberships = members
    .filter(
      (member) =>
        normalizeIdentityHex(member.identity) === identity &&
        member.is_active === 'true' &&
        parseSqlString(member.display_name) === persona.displayName,
    )
    .map((member) => Number(member.room_id))
    .filter((roomId) => Number.isFinite(roomId));

  const roomId = activeMemberships.sort((a, b) => b - a)[0];
  if (roomId === undefined) {
    return false;
  }

  const roomCode = roomCodeById.get(String(roomId));
  if (!roomCode) {
    return false;
  }

  persona.roomId = roomId;
  persona.roomCode = roomCode;
  return true;
}

export async function connectPersona(personaName: string): Promise<TestSession> {
  const persona = await loadPersona(personaName);
  let rooms: RoomRow[] = [];
  let members: RoomMemberRow[] = [];

  const conn = await new Promise<DbConnection>((resolvePromise, rejectPromise) => {
    const timeout = setTimeout(() => {
      rejectPromise(new Error(`Timed out connecting persona "${personaName}"`));
    }, CONNECT_TIMEOUT_MS);

    const refresh = (connection: DbConnection) => {
      rooms = readRows(connection.db.room.iter() as Iterable<RoomRow>);
      const currentMembers = readRows(connection.db.current_room_member.iter() as Iterable<RoomMemberRow>);
      members = currentMembers.length > 0
        ? currentMembers
        : readRows(connection.db.room_member.iter() as Iterable<RoomMemberRow>);
    };

    const builder = DbConnection.builder()
      .withUri(DEFAULT_URI)
      .withDatabaseName(DEFAULT_DATABASE)
      .onConnect((connection, identity, token) => {
        persona.token = token;
        persona.identity = identity.toHexString();

        connection.db.room.onInsert(() => refresh(connection));
        connection.db.room.onUpdate(() => refresh(connection));
        connection.db.current_room_member.onInsert(() => refresh(connection));
        connection.db.current_room_member.onUpdate(() => refresh(connection));
        connection.db.current_room_member.onDelete(() => refresh(connection));
        connection.db.room_member.onInsert(() => refresh(connection));
        connection.db.room_member.onUpdate(() => refresh(connection));

        clearTimeout(timeout);
        resolvePromise(connection);

        connection
          .subscriptionBuilder()
          .onApplied(() => refresh(connection))
          .onError((_ctx, error) => {
            console.warn(`Subscription warning for ${personaName}: ${error.message}`);
          })
          .subscribe([
            tables.current_room,
            tables.current_room_member,
          ]);
      })
      .onConnectError((_ctx, error) => {
        clearTimeout(timeout);
        rejectPromise(error);
      });

    if (persona.token) {
      builder.withToken(persona.token);
    }

    builder.build();
  });

  return { conn, persona, rooms, members };
}

export async function withPersona<T>(
  personaName: string,
  action: (session: TestSession) => Promise<T>,
): Promise<T> {
  const session = await connectPersona(personaName);
  try {
    const result = await action(session);
    await savePersona(session.persona);
    return result;
  } finally {
    session.conn.disconnect();
  }
}

export async function waitForRoomState(
  session: TestSession,
  predicate: (rooms: RoomRow[], members: RoomMemberRow[]) => boolean,
): Promise<void> {
  const deadline = Date.now() + ACTION_TIMEOUT_MS;
  while (Date.now() < deadline) {
    session.rooms = readRows(session.conn.db.room.iter() as Iterable<RoomRow>);
    session.members = readRows(session.conn.db.room_member.iter() as Iterable<RoomMemberRow>);
    if (predicate(session.rooms, session.members)) {
      return;
    }

    if (await syncRoomFromSql(session.persona)) {
      return;
    }

    await wait(200);
  }

  throw new Error('Timed out waiting for room state update');
}

export async function waitForPersonaRoom(persona: PersonaState, roomCode?: string): Promise<void> {
  const deadline = Date.now() + ACTION_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await syncRoomFromSql(persona)) {
      if (!roomCode || persona.roomCode?.toUpperCase() === roomCode.toUpperCase()) {
        return;
      }
    }
    await wait(200);
  }

  throw new Error(
    roomCode
      ? `Timed out waiting for persona "${persona.name}" to join room ${roomCode}`
      : `Timed out waiting for persona "${persona.name}" to enter a room`,
  );
}

export async function syncPersonaRoom(session: TestSession): Promise<void> {
  session.rooms = readRows(session.conn.db.room.iter() as Iterable<RoomRow>);
  session.members = readRows(session.conn.db.room_member.iter() as Iterable<RoomMemberRow>);

  const identity = session.persona.identity;
  const memberRoomIds = new Set(
    session.members
      .filter((member) => member.isActive && (!identity || member.identity.toHexString() === identity))
      .map((member) => toNumber(member.roomId)),
  );

  const room =
    session.rooms
      .filter((row) => memberRoomIds.has(toNumber(row.roomId)))
      .sort((a, b) => toNumber(b.roomId) - toNumber(a.roomId))[0] ?? session.rooms.sort((a, b) => toNumber(b.roomId) - toNumber(a.roomId))[0];

  if (!room) {
    await syncRoomFromSql(session.persona);
    return;
  }

  session.persona.roomId = toNumber(room.roomId);
  session.persona.roomCode = room.roomCode;
}

export async function requireRoom(session: TestSession): Promise<{ roomId: number; roomCode: string }> {
  await syncPersonaRoom(session);
  if (session.persona.roomId === undefined || !session.persona.roomCode) {
    throw new Error(`Persona "${session.persona.name}" is not in a room. Run create or join first.`);
  }

  return { roomId: session.persona.roomId, roomCode: session.persona.roomCode };
}

export function activeMembers(session: TestSession): RoomMemberRow[] {
  return session.members.filter((member) => member.isActive);
}

export async function resolveTargetIdentity(session: TestSession, target: string): Promise<Identity> {
  const normalized = target.trim().toLowerCase();

  if (/^[0-9a-f]{64}$/i.test(normalized)) {
    return Identity.fromString(normalized);
  }

  if (normalized === 'host' || normalized === 'guest' || normalized === 'guest2') {
    const persona = await loadPersona(normalized);
    if (persona.identity) {
      return Identity.fromString(persona.identity);
    }
  }

  const member = activeMembers(session).find(
    (row) => row.displayName.toLowerCase() === normalized || row.displayName.toLowerCase().includes(normalized),
  );
  if (member) {
    return member.identity;
  }

  const memberOutput = await runSpacetimeSql('SELECT * FROM room_member');
  const sqlMember = parseSqlTable(memberOutput).find((row) => {
    const displayName = parseSqlString(row.display_name).toLowerCase();
    return displayName === normalized || displayName.includes(normalized);
  });
  if (sqlMember) {
    return Identity.fromString(sqlMember.identity.replace(/^0x/i, ''));
  }

  throw new Error(`Could not resolve target "${target}". Use a display name, persona name, or 64-char identity hex.`);
}

export async function printMembers(session: TestSession): Promise<void> {
  const room = await requireRoom(session);
  const cachedRows = activeMembers(session).filter((member) => toNumber(member.roomId) === room.roomId);

  if (cachedRows.length > 0) {
    for (const member of cachedRows) {
      const identity = member.identity.toHexString();
      console.log(
        [
          member.displayName,
          `room=${room.roomCode}`,
          `identity=${identity.slice(0, 8)}…`,
          `color=${member.avatarColor}`,
        ].join(' | '),
      );
    }
    return;
  }

  const memberOutput = await runSpacetimeSql('SELECT * FROM room_member');
  const rows = parseSqlTable(memberOutput).filter(
    (member) => member.room_id === String(room.roomId) && member.is_active === 'true',
  );

  if (rows.length === 0) {
    console.log('No active members.');
    return;
  }

  for (const member of rows) {
    console.log(
      [
        parseSqlString(member.display_name),
        `room=${room.roomCode}`,
        `identity=${member.identity.slice(0, 10)}…`,
        `color=${parseSqlString(member.avatar_color)}`,
      ].join(' | '),
    );
  }
}

export function printPersonasSummary(): Promise<void> {
  return (async () => {
    const names = Object.keys(PERSONA_DEFAULTS);
    console.log('Saved personas:');
    for (const name of names) {
      const persona = await loadPersona(name);
      const room = persona.roomCode ? `room ${persona.roomCode} (#${persona.roomId})` : 'no room';
      const identity = persona.identity ? `${persona.identity.slice(0, 8)}…` : 'new identity on connect';
      console.log(`  ${name}: ${persona.displayName} | ${room} | ${identity}`);
    }
  })();
}
