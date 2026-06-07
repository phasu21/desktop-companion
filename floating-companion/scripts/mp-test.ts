#!/usr/bin/env tsx
import {
  loadPersona,
  printMembers,
  printPersonasSummary,
  requireRoom,
  resolveTargetIdentity,
  syncPersonaRoom,
  waitForPersonaRoom,
  waitForRoomState,
  withPersona,
} from './mp-test-lib.ts';

type ParsedArgs = {
  command: string;
  positional: string[];
  flags: Record<string, string | boolean>;
};

function parseArgs(argv: string[]): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[index + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        index += 1;
      }
      continue;
    }

    positional.push(arg);
  }

  return {
    command: positional[0] ?? 'help',
    positional,
    flags,
  };
}

function flagString(flags: Record<string, string | boolean>, key: string, fallback = ''): string {
  const value = flags[key];
  return typeof value === 'string' ? value : fallback;
}

function flagBool(flags: Record<string, string | boolean>, key: string): boolean {
  return flags[key] === true;
}

function printHelp(): void {
  console.log(`Multiplayer presence test CLI

Usage:
  pnpm mp:test <command> [options]

Commands:
  help                         Show this help
  personas                     List saved test personas and room state
  create                       Create a room as a persona
  join <room-code>             Join a room as a persona
  leave                        Leave the current room
  kick --target <name|identity>  Kick a member (room creator only)
  presence                     Publish manual presence for the persona
  emote <id>                   Send an emote (wave, thumbs-up, sparkle)
  members                      List active members in the persona's room
  demo                         Run host create → guest join → emote → kick flow

Options:
  --as <persona>               Persona name (default: host/guest depending on command)
  --name <display-name>        Override display name
  --color <hex>                Override avatar color
  --target <name|identity>     Kick target (display name or identity hex)
  --room <code>                Room code for join
  --app <name>                 Focused app name for presence
  --music <title>              Music title for presence
  --afk                        Mark persona as AFK in presence

Persona state is stored under .scratch/mp-test/personas/*.json with persistent SpacetimeDB tokens.

Examples:
  pnpm mp:test create --as host
  pnpm mp:test join SQHZTC --as guest
  pnpm mp:test members --as host
  pnpm mp:test presence --as guest --app Cursor --music "Track One"
  pnpm mp:test emote wave --as guest
  pnpm mp:test kick --as host --target guest
  pnpm mp:test leave --as guest
  pnpm mp:test demo
`);
}

async function applyProfileOverrides(
  personaName: string,
  flags: Record<string, string | boolean>,
): Promise<Awaited<ReturnType<typeof loadPersona>>> {
  const persona = await loadPersona(personaName);
  const name = flagString(flags, 'name');
  const color = flagString(flags, 'color');
  if (name) persona.displayName = name;
  if (color) persona.avatarColor = color;
  return persona;
}

async function runCreate(flags: Record<string, string | boolean>): Promise<void> {
  const personaName = flagString(flags, 'as', 'host');

  await withPersona(personaName, async (session) => {
    const persona = await applyProfileOverrides(personaName, flags);
    session.persona.displayName = persona.displayName;
    session.persona.avatarColor = persona.avatarColor;

    await session.conn.reducers.createRoom({
      displayName: session.persona.displayName,
      avatarColor: session.persona.avatarColor,
      avatarId: 'knight',
    });

    await waitForRoomState(session, (rooms) => rooms.length > 0);
    await syncPersonaRoom(session);

    const room = await requireRoom(session);
    console.log(`Created room ${room.roomCode} (id=${room.roomId}) as ${session.persona.displayName}`);
    console.log(`Identity: ${session.persona.identity}`);
  });
}

async function runJoin(flags: Record<string, string | boolean>, roomCodeArg?: string): Promise<void> {
  const personaName = flagString(flags, 'as', 'guest');
  const roomCode = roomCodeArg ?? flagString(flags, 'room');
  if (!roomCode) {
    throw new Error('Room code is required. Usage: pnpm mp:test join <room-code> --as guest');
  }

  await withPersona(personaName, async (session) => {
    const persona = await applyProfileOverrides(personaName, flags);
    session.persona.displayName = persona.displayName;
    session.persona.avatarColor = persona.avatarColor;

    await session.conn.reducers.joinRoom({
      roomCode,
      displayName: session.persona.displayName,
      avatarColor: session.persona.avatarColor,
      avatarId: 'knight',
    });

    await waitForPersonaRoom(session.persona, roomCode);
    await syncPersonaRoom(session);

    const room = await requireRoom(session);
    console.log(`Joined room ${room.roomCode} (id=${room.roomId}) as ${session.persona.displayName}`);
    console.log(`Identity: ${session.persona.identity}`);
  });
}

async function runLeave(flags: Record<string, string | boolean>): Promise<void> {
  const personaName = flagString(flags, 'as', 'guest');

  await withPersona(personaName, async (session) => {
    const room = await requireRoom(session);
    await session.conn.reducers.leaveRoom({ roomId: BigInt(room.roomId) });
    session.persona.roomId = undefined;
    session.persona.roomCode = undefined;
    console.log(`Left room ${room.roomCode} as ${session.persona.displayName}`);
  });
}

async function runKick(flags: Record<string, string | boolean>): Promise<void> {
  const personaName = flagString(flags, 'as', 'host');
  const target = flagString(flags, 'target');
  if (!target) {
    throw new Error('Kick requires --target <display-name|identity>. Example: --target guest');
  }

  await withPersona(personaName, async (session) => {
    const room = await requireRoom(session);
    const targetIdentity = await resolveTargetIdentity(session, target);

    await session.conn.reducers.kickMember({
      roomId: BigInt(room.roomId),
      targetIdentity,
    });

    await waitForRoomState(session, (_rooms, members) => {
      const row = members.find((member) => member.identity.isEqual(targetIdentity));
      return row ? !row.isActive : true;
    });

    console.log(`Kicked ${target} from room ${room.roomCode}`);
  });
}

async function runPresence(flags: Record<string, string | boolean>): Promise<void> {
  const personaName = flagString(flags, 'as', 'host');

  await withPersona(personaName, async (session) => {
    const room = await requireRoom(session);
    const app = flagString(flags, 'app');
    const music = flagString(flags, 'music');

    await session.conn.reducers.updatePresence({
      roomId: BigInt(room.roomId),
      patch: {
        isAfk: flagBool(flags, 'afk') ? true : undefined,
        focusedAppName: app || undefined,
        musicTitle: music || undefined,
      },
    });

    console.log(`Updated presence in room ${room.roomCode} as ${session.persona.displayName}`);
  });
}

async function runEmote(flags: Record<string, string | boolean>, emoteId?: string): Promise<void> {
  const personaName = flagString(flags, 'as', 'guest');
  const emote = emoteId ?? 'wave';

  await withPersona(personaName, async (session) => {
    const room = await requireRoom(session);
    await session.conn.reducers.sendEmote({
      roomId: BigInt(room.roomId),
      emoteId: emote,
      targetIdentity: undefined,
    });
    console.log(`Sent emote "${emote}" in room ${room.roomCode} as ${session.persona.displayName}`);
  });
}

async function runMembers(flags: Record<string, string | boolean>): Promise<void> {
  const personaName = flagString(flags, 'as', 'host');

  await withPersona(personaName, async (session) => {
    await requireRoom(session);
    await printMembers(session);
  });
}

async function runDemo(): Promise<void> {
  console.log('Running demo flow: host create → guest join → presence → emote → members → kick');

  await runCreate({ as: 'host', name: 'Demo Host' });

  const host = await loadPersona('host');
  if (!host.roomCode) {
    throw new Error('Demo failed: host has no room code after create');
  }

  await runJoin({ as: 'guest', name: 'Demo Guest' }, host.roomCode);
  await runPresence({ as: 'host', app: 'Cursor', music: 'Demo Track' });
  await runEmote({ as: 'guest' }, 'wave');
  await runMembers({ as: 'host' });
  await runKick({ as: 'host', target: 'guest' });
  await runMembers({ as: 'host' });

  console.log('Demo flow completed.');
}

async function main(): Promise<void> {
  const { command, positional, flags } = parseArgs(process.argv.slice(2));

  switch (command) {
    case 'help':
    case '--help':
    case '-h':
      printHelp();
      return;
    case 'personas':
      await printPersonasSummary();
      return;
    case 'create':
      await runCreate(flags);
      return;
    case 'join':
      await runJoin(flags, positional[1]);
      return;
    case 'leave':
      await runLeave(flags);
      return;
    case 'kick':
      await runKick(flags);
      return;
    case 'presence':
      await runPresence(flags);
      return;
    case 'emote':
      await runEmote(flags, positional[1]);
      return;
    case 'members':
      await runMembers(flags);
      return;
    case 'demo':
      await runDemo();
      return;
    default:
      console.error(`Unknown command: ${command}`);
      printHelp();
      process.exitCode = 1;
  }
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
