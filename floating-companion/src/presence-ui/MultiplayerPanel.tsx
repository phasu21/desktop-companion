import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { AVATARS } from '@/companion/avatarRegistry';
import type { PresenceController } from '@/multiplayer/presenceController';
import type { MultiplayerSnapshot, MultiplayerTransport } from '@/multiplayer/types';
import {
  defaultLocalPresenceSettings,
  loadLocalPresenceSettings,
  saveLocalPresenceSettings,
  type LocalPresenceSettings,
} from '@/presence/settings';
import type { LocalPresence } from '@/presence/types';
import { useMultiplayer } from '@/presence-ui/hooks/useMultiplayer';
import { MemberAvatars } from '@/presence-ui/MemberAvatars';

const EMOTES = ['wave', 'thumbs-up', 'sparkle'] as const;

type MultiplayerPanelProps = {
  transport: MultiplayerTransport;
};

function statusBadgeVariant(status: MultiplayerSnapshot['status']): 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'connected':
      return 'default';
    case 'connecting':
      return 'secondary';
    case 'error':
      return 'destructive';
    default:
      return 'outline';
  }
}

function readPresenceFromForm(form: {
  isAfk: boolean;
  focusedAppName: string;
  musicTitle: string;
  musicArtist: string;
  musicLink: string;
  videoTitle: string;
  videoLink: string;
}): LocalPresence {
  const focusedAppName = form.focusedAppName.trim();
  const musicTitle = form.musicTitle.trim();
  const videoTitle = form.videoTitle.trim();

  return {
    isAfk: form.isAfk,
    focusedApp: focusedAppName ? { appName: focusedAppName } : undefined,
    music: musicTitle
      ? {
          title: musicTitle,
          artist: form.musicArtist.trim() || undefined,
          link: form.musicLink.trim() || undefined,
        }
      : undefined,
    video: videoTitle
      ? {
          title: videoTitle,
          link: form.videoLink.trim() || undefined,
        }
      : undefined,
  };
}

async function runAction(action: () => Promise<void>, setError: (message: string | undefined) => void) {
  setError(undefined);
  try {
    await action();
  } catch (error) {
    setError(error instanceof Error ? error.message : 'Action failed');
  }
}

function PresenceForm({
  controller,
  settings,
}: {
  controller: PresenceController;
  settings: LocalPresenceSettings;
}) {
  const [form, setForm] = useState({
    isAfk: false,
    focusedAppName: '',
    musicTitle: '',
    musicArtist: '',
    musicLink: '',
    videoTitle: '',
    videoLink: '',
  });

  useEffect(() => {
    controller.setSettings(settings.sharing);
  }, [controller, settings.sharing]);

  useEffect(() => {
    controller.setLocalPresence(readPresenceFromForm(form));
  }, [controller, form]);

  const update = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <Checkbox id="is-afk" checked={form.isAfk} onCheckedChange={(checked) => update({ isAfk: checked === true })} />
        <Label htmlFor="is-afk">AFK</Label>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="focused-app">Focused app</Label>
          <Input
            id="focused-app"
            value={form.focusedAppName}
            onChange={(event) => update({ focusedAppName: event.target.value })}
            placeholder="Cursor"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="music-title">Music title</Label>
          <Input
            id="music-title"
            value={form.musicTitle}
            onChange={(event) => update({ musicTitle: event.target.value })}
            placeholder="Track name"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="music-artist">Artist</Label>
          <Input
            id="music-artist"
            value={form.musicArtist}
            onChange={(event) => update({ musicArtist: event.target.value })}
            placeholder="Artist"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="music-link">Music link</Label>
          <Input
            id="music-link"
            value={form.musicLink}
            onChange={(event) => update({ musicLink: event.target.value })}
            placeholder="https://..."
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="video-title">Video title</Label>
          <Input
            id="video-title"
            value={form.videoTitle}
            onChange={(event) => update({ videoTitle: event.target.value })}
            placeholder="Video name"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="video-link">Video link</Label>
          <Input
            id="video-link"
            value={form.videoLink}
            onChange={(event) => update({ videoLink: event.target.value })}
            placeholder="https://..."
          />
        </div>
      </div>
    </div>
  );
}

export function MultiplayerPanel({ transport }: MultiplayerPanelProps) {
  const { snapshot, controller } = useMultiplayer(transport);
  const autoRoomAttemptedRef = useRef(false);
  const [settings, setSettings] = useState<LocalPresenceSettings>(() => ({
    ...defaultLocalPresenceSettings,
    ...loadLocalPresenceSettings(),
  }));
  const [actionError, setActionError] = useState<string | undefined>();

  const isConnected = snapshot.status === 'connected';
  const activeMembers = snapshot.members.filter(
    (member) => !member.leftAt && member.roomId === snapshot.currentRoom?.roomId,
  );
  const memberNameByIdentity = new Map(activeMembers.map((member) => [member.identity, member.displayName]));
  const recentEmotes = [...snapshot.emotes].sort((a, b) => b.eventId - a.eventId).slice(0, 20);

  const persistSettings = (next: LocalPresenceSettings) => {
    setSettings(next);
    saveLocalPresenceSettings(next);
  };

  const persistProfileSettings = (
    patch: Pick<Partial<LocalPresenceSettings>, 'displayName' | 'avatarColor' | 'avatarId'>,
  ) => {
    const next = { ...settings, ...patch };
    persistSettings(next);

    if (!isConnected || !snapshot.currentRoom) {
      return;
    }

    void runAction(
      () =>
        transport.updateMemberProfile(
          snapshot.currentRoom!.roomId,
          next.displayName,
          next.avatarColor,
          next.avatarId,
        ),
      setActionError,
    );
  };

  useEffect(() => {
    if (!snapshot.currentRoom || settings.roomCode === snapshot.currentRoom.roomCode) {
      return;
    }

    persistSettings({ ...settings, roomCode: snapshot.currentRoom.roomCode });
  }, [snapshot.currentRoom?.roomCode]);

  useEffect(() => {
    if (snapshot.status !== 'connected' || snapshot.currentRoom || autoRoomAttemptedRef.current) {
      return;
    }

    const timeoutId = setTimeout(() => {
      if (autoRoomAttemptedRef.current) {
        return;
      }

      autoRoomAttemptedRef.current = true;
      void runAction(
        () => transport.createRoom(settings.displayName, settings.avatarColor, settings.avatarId),
        setActionError,
      );
    }, 750);

    return () => clearTimeout(timeoutId);
  }, [snapshot.status, snapshot.currentRoom?.roomId, settings.displayName, settings.avatarColor, settings.avatarId, transport]);

  return (
    <div className="min-h-full bg-background p-4">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle>{snapshot.currentRoom ? `Room ${snapshot.currentRoom.roomCode}` : 'Presence room'}</CardTitle>
              <CardDescription>Share manual presence with friends in a private room.</CardDescription>
            </div>
            <Badge variant={statusBadgeVariant(snapshot.status)} className="shrink-0 capitalize">
              {snapshot.status === 'connecting' ? (
                <span className="inline-flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  connecting
                </span>
              ) : (
                snapshot.status
              )}
            </Badge>
          </div>
          {(snapshot.error || actionError || snapshot.status === 'disconnected') && (
            <div className="space-y-2">
              {(actionError || snapshot.error) && (
                <p className="text-sm text-destructive">{actionError ?? snapshot.error}</p>
              )}
              {(snapshot.status === 'error' || snapshot.status === 'disconnected') && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void runAction(() => transport.reconnect(), setActionError)}
                >
                  Reconnect
                </Button>
              )}
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="display-name">Display name</Label>
              <Input
                id="display-name"
                value={settings.displayName}
                onChange={(event) => persistProfileSettings({ displayName: event.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="avatar-color">Avatar color</Label>
              <Input
                id="avatar-color"
                value={settings.avatarColor}
                onChange={(event) => persistProfileSettings({ avatarColor: event.target.value })}
                placeholder="#4f8cff"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="avatar-id">Avatar</Label>
              <select
                id="avatar-id"
                className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                value={settings.avatarId}
                onChange={(event) => persistProfileSettings({ avatarId: event.target.value as typeof settings.avatarId })}
              >
                {AVATARS.map((avatar) => (
                  <option key={avatar.id} value={avatar.id}>
                    {avatar.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
            <div className="grid gap-1.5">
              <Label htmlFor="room-code">Room code</Label>
              <Input
                id="room-code"
                value={settings.roomCode ?? ''}
                onChange={(event) => persistSettings({ ...settings, roomCode: event.target.value })}
                placeholder="ABC234"
              />
            </div>
            <div className="flex items-end gap-2">
              <Button
                disabled={!isConnected}
                onClick={() =>
                  void runAction(
                    () => transport.createRoom(settings.displayName, settings.avatarColor, settings.avatarId),
                    setActionError,
                  )
                }
              >
                New room
              </Button>
              <Button
                variant="secondary"
                disabled={!isConnected}
                onClick={() =>
                  void runAction(
                    () =>
                      transport.joinRoom(
                        settings.roomCode ?? '',
                        settings.displayName,
                        settings.avatarColor,
                        settings.avatarId,
                      ),
                    setActionError,
                  )
                }
              >
                Join
              </Button>
              {snapshot.currentRoom && (
                <Button
                  variant="outline"
                  disabled={!isConnected}
                  onClick={() =>
                    void runAction(async () => {
                      await transport.leaveRoom(snapshot.currentRoom!.roomId);
                      controller.setRoomId(undefined);
                    }, setActionError)
                  }
                >
                  Leave
                </Button>
              )}
            </div>
          </div>

          {snapshot.currentRoom && (
            <>
              <Separator />
              <PresenceForm controller={controller} settings={settings} />

              <div className="flex flex-wrap gap-2">
                {EMOTES.map((emote) => (
                  <Button
                    key={emote}
                    size="sm"
                    variant="outline"
                    disabled={!isConnected}
                    onClick={() =>
                      void runAction(
                        () => transport.sendEmote(snapshot.currentRoom!.roomId, emote),
                        setActionError,
                      )
                    }
                  >
                    {emote}
                  </Button>
                ))}
              </div>
            </>
          )}

          <Separator />

          <div className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">Room avatars</h2>
            <MemberAvatars
              members={activeMembers}
              selfIdentity={snapshot.selfIdentity}
              roomCode={snapshot.currentRoom?.roomCode}
            />
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">Members</h2>
            <ScrollArea className="h-28 rounded-md border p-2">
              {activeMembers.length === 0 ? (
                <p className="text-sm text-muted-foreground">No members in room</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {activeMembers.map((member) => {
                    const memberPresence = snapshot.presence.find((presence) => presence.identity === member.identity);
                    const summary = [
                      member.displayName,
                      memberPresence?.isAfk ? 'AFK' : 'active',
                      memberPresence?.focusedApp?.appName,
                      memberPresence?.music?.title,
                      memberPresence?.video?.title,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <li key={member.memberId} className="truncate">
                        <span
                          className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
                          style={{ backgroundColor: member.avatarColor }}
                        />
                        {summary}
                      </li>
                    );
                  })}
                </ul>
              )}
            </ScrollArea>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">Recent emotes</h2>
            <ScrollArea className="h-20 rounded-md border p-2">
              {recentEmotes.length === 0 ? (
                <p className="text-sm italic text-muted-foreground">No emotes yet</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {recentEmotes.map((emote) => (
                    <li key={emote.eventId} className="truncate">
                      {(memberNameByIdentity.get(emote.senderIdentity) ?? 'Unknown') + ' · ' + emote.emoteId}
                    </li>
                  ))}
                </ul>
              )}
            </ScrollArea>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
