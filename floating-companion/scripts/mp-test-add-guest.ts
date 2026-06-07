#!/usr/bin/env tsx
import { loadDevPersonaFromTauri, saveDevRoomCode } from './load-dev-persona.ts';
import { loadPersona, savePersona, waitForPersonaRoom, withPersona } from './mp-test-lib.ts';

async function main(): Promise<void> {
  await loadDevPersonaFromTauri();

  let dev = await loadPersona('dev');
  let roomCode = dev.roomCode?.trim();

  if (!roomCode || roomCode.length !== 6) {
    console.log('No active dev room found. Creating one as your Tauri identity...');
    await withPersona('dev', async (session) => {
      await session.conn.reducers.createRoom({
        displayName: dev.displayName,
        avatarColor: dev.avatarColor,
        avatarId: 'knight',
      });
      await waitForPersonaRoom(session.persona);
      roomCode = session.persona.roomCode;
      if (!roomCode) {
        throw new Error('Failed to create a room for the dev persona');
      }
      await saveDevRoomCode(roomCode);
      console.log(`Created dev room ${roomCode}`);
    });
    dev = await loadPersona('dev');
    roomCode = dev.roomCode;
  }

  if (!roomCode) {
    throw new Error('Dev room code is still missing after create');
  }

  await withPersona('guest2', async (session) => {
    await session.conn.reducers.joinRoom({
      roomCode,
      displayName: 'Alex',
      avatarColor: '#e11d48',
      avatarId: 'knight',
    });
    await waitForPersonaRoom(session.persona, roomCode);
    await savePersona(session.persona);
    console.log(`Joined ${roomCode} as Alex (guest2)`);
  });

  console.log('');
  console.log('Done. In your running Presence panel:');
  console.log(`  1. Set room code to ${roomCode} if needed`);
  console.log('  2. Click Join (or reload the Presence window)');
  console.log('  3. Look under "Room avatars" — you should see Desktop Friend + Alex');
  console.log('');
  console.log('Note: a second 3D companion on the desktop is Phase 4; avatars show in the Presence window for now.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
