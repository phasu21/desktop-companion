import type { RoomMemberView } from '@/multiplayer/types';
import { cn } from '@/lib/utils';

type MemberAvatarsProps = {
  members: RoomMemberView[];
  selfIdentity?: string;
  roomCode?: string;
};

function initials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function MemberAvatars({ members, selfIdentity, roomCode }: MemberAvatarsProps) {
  if (members.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {roomCode ? `No active members in room ${roomCode}.` : 'No active members yet.'}
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-3">
      {members.map((member) => {
        const isSelf = member.identity === selfIdentity;
        return (
          <div
            key={member.memberId}
            className={cn(
              'flex min-w-[88px] flex-col items-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-center shadow-sm',
              isSelf && 'ring-2 ring-primary/40',
            )}
          >
            <div
              className="flex h-12 w-12 items-center justify-center rounded-full text-sm font-semibold text-white shadow-inner"
              style={{ backgroundColor: member.avatarColor }}
              title={member.displayName}
            >
              {initials(member.displayName)}
            </div>
            <span className="max-w-[88px] truncate text-xs font-medium">{member.displayName}</span>
            {isSelf && <span className="text-[10px] uppercase tracking-wide text-muted-foreground">You</span>}
          </div>
        );
      })}
    </div>
  );
}
