import { MultiplayerPanel } from '@/presence-ui/MultiplayerPanel';
import type { MultiplayerTransport } from '@/multiplayer/types';

type AppProps = {
  transport: MultiplayerTransport;
};

export function App({ transport }: AppProps) {
  return <MultiplayerPanel transport={transport} />;
}
