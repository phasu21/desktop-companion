import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpacetimeMultiplayerTransport } from './spacetimeClient';

const mockState = vi.hoisted(() => {
  type CallbackSet = {
    onConnect?: (ctx: any, identity?: any, token?: string) => void;
    onDisconnect?: () => void;
    onConnectError?: (ctx: any, error: Error) => void;
  };

  return {
    builders: [] as Array<{ callbacks: CallbackSet; conn: any }>,
    subscriptionCallbacks: [] as Array<{ onApplied?: () => void; onError?: (ctx: any, error: Error) => void }>,
  };
});

function createConnection() {
  const currentRoomRows: any[] = [];

  return {
    identity: 'self-identity',
    disconnect: vi.fn(),
    reducers: {
      createRoom: vi.fn(async () => {
        currentRoomRows.splice(0, currentRoomRows.length, { roomId: 42, roomCode: 'ABC234' });
      }),
      joinRoom: vi.fn(),
      leaveRoom: vi.fn(),
      updateMemberProfile: vi.fn(),
      updatePresence: vi.fn(),
      sendEmote: vi.fn(),
      heartbeat: vi.fn(),
    },
    subscriptionBuilder: vi.fn(() => {
      const callbacks: { onApplied?: () => void; onError?: (ctx: any, error: Error) => void } = {};
      const subscription = {
        onApplied: vi.fn((callback) => {
          callbacks.onApplied = callback;
          return subscription;
        }),
        onError: vi.fn((callback) => {
          callbacks.onError = callback;
          return subscription;
        }),
        subscribe: vi.fn(() => ({ unsubscribe: vi.fn() })),
      };
      mockState.subscriptionCallbacks.push(callbacks);
      return subscription;
    }),
    db: {
      room: { iter: vi.fn(() => []), onInsert: vi.fn(), onUpdate: vi.fn() },
      current_room: { iter: vi.fn(() => currentRoomRows), onInsert: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn() },
      current_room_member: { iter: vi.fn(() => []), onInsert: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn() },
      room_member: { iter: vi.fn(() => []), onInsert: vi.fn(), onUpdate: vi.fn() },
      presence: { iter: vi.fn(() => []), onInsert: vi.fn(), onUpdate: vi.fn() },
      emote_event: { iter: vi.fn(() => []), onInsert: vi.fn() },
      companion_transform: {
        iter: vi.fn(() => []),
        onInsert: vi.fn(),
        onUpdate: vi.fn(),
        onDelete: vi.fn(),
      },
    },
  };
}

vi.mock('../module_bindings', () => {
  function createTable(name: string) {
    const table = {
      name,
      leftSemijoin: vi.fn((other: { name: string }) => `left-${name}-${other.name}`),
      rightSemijoin: vi.fn((other: { name: string }) => `right-${name}-${other.name}`),
    };

    return {
      ...table,
    };
  }

  const tables = {
    current_room: createTable('current_room'),
    current_room_member: createTable('current_room_member'),
    room: createTable('room'),
    room_member: createTable('room_member'),
    presence: createTable('presence'),
    emote_event: createTable('emote_event'),
    companion_transform: createTable('companion_transform'),
  };

  return {
    tables,
    DbConnection: {
      builder: vi.fn(() => {
        const callbacks: {
          onConnect?: (ctx: any, identity?: any, token?: string) => void;
          onDisconnect?: () => void;
          onConnectError?: (ctx: any, error: Error) => void;
        } = {};
        const builder = {
          withUri: vi.fn(() => builder),
          withDatabaseName: vi.fn(() => builder),
          withToken: vi.fn(() => builder),
          onConnect: vi.fn((callback) => {
            callbacks.onConnect = callback;
            return builder;
          }),
          onDisconnect: vi.fn((callback) => {
            callbacks.onDisconnect = callback;
            return builder;
          }),
          onConnectError: vi.fn((callback) => {
            callbacks.onConnectError = callback;
            return builder;
          }),
          build: vi.fn(() => {
            const conn = createConnection();
            mockState.builders.push({ callbacks, conn });
            return conn;
          }),
        };

        return builder;
      }),
    },
  };
});

describe('SpacetimeMultiplayerTransport', () => {
  beforeEach(() => {
    mockState.builders.length = 0;
    mockState.subscriptionCallbacks.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('ignores disconnect callbacks from stale connections', async () => {
    const transport = new SpacetimeMultiplayerTransport({
      uri: 'ws://localhost:3000',
      databaseName: 'desktop-companion-presence',
    });
    const statuses: string[] = [];
    transport.subscribe((snapshot) => statuses.push(snapshot.status));

    await transport.connect();
    const firstConnection = mockState.builders[0];
    firstConnection.callbacks.onConnect?.(firstConnection.conn);

    await transport.connect();
    const secondConnection = mockState.builders[1];
    secondConnection.callbacks.onConnect?.(secondConnection.conn);
    firstConnection.callbacks.onDisconnect?.();

    expect(statuses[statuses.length - 1]).toBe('connected');
  });

  it('reconnects after an unexpected disconnect', async () => {
    vi.useFakeTimers();
    const transport = new SpacetimeMultiplayerTransport({
      uri: 'ws://localhost:3000',
      databaseName: 'desktop-companion-presence',
    });

    await transport.connect();
    const firstConnection = mockState.builders[0];
    firstConnection.callbacks.onConnect?.(firstConnection.conn);
    firstConnection.callbacks.onDisconnect?.();

    expect(mockState.builders).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(mockState.builders).toHaveLength(2);
  });

  it('moves to error when a connection attempt never settles', async () => {
    vi.useFakeTimers();
    const transport = new SpacetimeMultiplayerTransport({
      uri: 'ws://localhost:3000',
      databaseName: 'desktop-companion-presence',
    });
    const snapshots: string[] = [];
    transport.subscribe((snapshot) => snapshots.push(snapshot.error ?? snapshot.status));

    await transport.connect();
    await vi.advanceTimersByTimeAsync(8_000);

    expect(snapshots[snapshots.length - 1]).toBe('Timed out connecting to SpacetimeDB');
  });

  it('keeps the transport connected when a subscription warning is reported', async () => {
    const transport = new SpacetimeMultiplayerTransport({
      uri: 'ws://localhost:3000',
      databaseName: 'desktop-companion-presence',
    });
    const snapshots: Array<{ status: string; error?: string }> = [];
    transport.subscribe((snapshot) => snapshots.push({ status: snapshot.status, error: snapshot.error }));

    await transport.connect();
    const connection = mockState.builders[0];
    connection.callbacks.onConnect?.(connection.conn);
    mockState.subscriptionCallbacks[0].onError?.(
      {},
      new Error('Subscriptions require indexes on join columns'),
    );

    expect(snapshots[snapshots.length - 1]).toEqual({ status: 'connected', error: undefined });
  });

  it('uses current_room instead of a joined room-summary subscription', async () => {
    const transport = new SpacetimeMultiplayerTransport({
      uri: 'ws://localhost:3000',
      databaseName: 'desktop-companion-presence',
    });

    await transport.connect();
    const connection = mockState.builders[0];
    connection.callbacks.onConnect?.(connection.conn);

    const subscribeCall = connection.conn.subscriptionBuilder.mock.results[0].value.subscribe.mock.calls[0][0];
    expect(subscribeCall[0].name).toBe('current_room');
    expect(subscribeCall[1].name).toBe('current_room_member');
    expect(subscribeCall).not.toContain('right-room_member-room');
    expect(subscribeCall).not.toContain('left-room_member-room');
  });

  it('refreshes room state after create resolves even without a subscription callback', async () => {
    const transport = new SpacetimeMultiplayerTransport({
      uri: 'ws://localhost:3000',
      databaseName: 'desktop-companion-presence',
    });
    const roomCodes: Array<string | undefined> = [];
    transport.subscribe((snapshot) => roomCodes.push(snapshot.currentRoom?.roomCode));

    await transport.connect();
    const connection = mockState.builders[0];
    connection.callbacks.onConnect?.(connection.conn);
    await transport.createRoom('Desktop Friend', '#4f8cff', 'knight');

    expect(roomCodes[roomCodes.length - 1]).toBe('ABC234');
  });

  it('publishes member profile updates immediately', async () => {
    const transport = new SpacetimeMultiplayerTransport({
      uri: 'ws://localhost:3000',
      databaseName: 'desktop-companion-presence',
    });

    await transport.connect();
    const connection = mockState.builders[0];
    connection.callbacks.onConnect?.(connection.conn);

    await transport.updateMemberProfile(42, 'Desktop Friend', '#4f8cff', 'mage');

    expect(connection.conn.reducers.updateMemberProfile).toHaveBeenCalledWith({
      roomId: 42n,
      displayName: 'Desktop Friend',
      avatarColor: '#4f8cff',
      avatarId: 'mage',
    });
  });
});
