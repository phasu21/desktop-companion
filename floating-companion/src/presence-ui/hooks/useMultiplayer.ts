import { useEffect, useMemo, useState } from 'react';
import { PresenceController } from '@/multiplayer/presenceController';
import type { MultiplayerSnapshot, MultiplayerTransport } from '@/multiplayer/types';
import { createEmptySnapshot } from '@/multiplayer/types';

export function useMultiplayer(transport: MultiplayerTransport) {
  const [snapshot, setSnapshot] = useState<MultiplayerSnapshot>(createEmptySnapshot());
  const controller = useMemo(() => new PresenceController(transport), [transport]);

  useEffect(() => {
    const unsubscribe = transport.subscribe(setSnapshot);
    void transport.connect();
    return () => {
      unsubscribe();
      transport.disconnect();
    };
  }, [transport]);

  useEffect(() => {
    controller.setRoomId(snapshot.currentRoom?.roomId);
  }, [controller, snapshot.currentRoom?.roomId]);

  return { snapshot, controller };
}
