import { computed, signal } from '@angular/core';
import {
  DOC_KEYS,
  YJS_PATH,
  type PlayerIdentity,
  type PresenceState,
  type Token,
} from '@battlemap/shared';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { randomId } from './ids';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface Peer extends PresenceState {
  clientId: number;
  isMe: boolean;
}

/**
 * One live connection to a room: the shared Yjs document, the WebSocket provider and
 * Angular signals derived from both. Reconnects are handled by y-websocket (exponential
 * backoff); we additionally reconnect immediately when the tab becomes visible or the
 * device comes back online, which matters on phones.
 */
export class RoomConnection {
  readonly doc = new Y.Doc();
  readonly tokensMap = this.doc.getMap<Token>(DOC_KEYS.tokens);
  private readonly provider: WebsocketProvider;

  readonly status = signal<ConnectionStatus>('connecting');
  /** True once the initial state has arrived from the server. */
  readonly synced = signal(false);
  readonly tokens = signal<Token[]>([]);
  readonly peers = signal<Peer[]>([]);
  readonly onlinePlayers = computed(() => {
    const seen = new Map<string, Peer>();
    for (const peer of this.peers()) seen.set(peer.user.id, peer);
    return [...seen.values()];
  });

  private readonly cleanups: (() => void)[] = [];

  constructor(
    readonly roomId: string,
    readonly me: PlayerIdentity,
  ) {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.provider = new WebsocketProvider(
      `${protocol}//${location.host}${YJS_PATH}`,
      roomId,
      this.doc,
      {
        maxBackoffTime: 5000,
      },
    );

    this.provider.on('status', ({ status }) => this.status.set(status));
    this.provider.on('sync', (isSynced) => this.synced.set(isSynced));

    const updateTokens = () => this.tokens.set([...this.tokensMap.values()]);
    this.tokensMap.observe(updateTokens);
    updateTokens();

    const awareness = this.provider.awareness;
    const updatePeers = () => {
      const peers: Peer[] = [];
      awareness.getStates().forEach((state, clientId) => {
        const presence = state as Partial<PresenceState>;
        if (presence.user) {
          peers.push({
            ...(presence as PresenceState),
            clientId,
            isMe: clientId === this.doc.clientID,
          });
        }
      });
      this.peers.set(peers);
    };
    awareness.on('change', updatePeers);
    awareness.setLocalStateField('user', me);
    updatePeers();

    const reconnectNow = () => {
      // While waiting for the next backoff attempt there is no socket; connect() retries at once.
      if (document.visibilityState === 'visible' && this.provider.ws === null) {
        this.provider.connect();
      }
    };
    document.addEventListener('visibilitychange', reconnectNow);
    window.addEventListener('online', reconnectNow);
    this.cleanups.push(() => {
      document.removeEventListener('visibilitychange', reconnectNow);
      window.removeEventListener('online', reconnectNow);
    });
  }

  /** Live drag position, shown to others while the mouse/finger is still down. */
  setDrag(drag: PresenceState['drag']): void {
    this.provider.awareness.setLocalStateField('drag', drag ?? null);
  }

  upsertToken(token: Token): void {
    this.tokensMap.set(token.id, token);
  }

  moveToken(id: string, col: number, row: number): void {
    const token = this.tokensMap.get(id);
    if (token && (token.col !== col || token.row !== row)) {
      this.tokensMap.set(id, { ...token, col, row });
    }
  }

  addOwnToken(): Token {
    const { col, row } = this.firstFreeCell();
    const token: Token = {
      id: randomId(),
      col,
      row,
      size: 1,
      label: initials(this.me.name),
      color: this.me.color,
      ownerId: this.me.id,
      name: this.me.name,
      showNamePlate: true,
    };
    this.upsertToken(token);
    return token;
  }

  /** Top-left-most square not covered by any token (row by row). */
  private firstFreeCell(maxCols = 24, maxRows = 16): { col: number; row: number } {
    const occupied = new Set<string>();
    for (const t of this.tokens()) {
      for (let c = t.col; c < t.col + t.size; c++) {
        for (let r = t.row; r < t.row + t.size; r++) occupied.add(`${c}:${r}`);
      }
    }
    for (let row = 0; row < maxRows; row++) {
      for (let col = 0; col < maxCols; col++) {
        if (!occupied.has(`${col}:${row}`)) return { col, row };
      }
    }
    return { col: 0, row: 0 };
  }

  ownerName(ownerId: string | undefined): string | undefined {
    if (!ownerId) return undefined;
    return (
      this.onlinePlayers().find((p) => p.user.id === ownerId)?.user.name ??
      this.tokens().find((t) => t.ownerId === ownerId && t.name)?.name
    );
  }

  destroy(): void {
    this.cleanups.forEach((fn) => fn());
    this.provider.destroy();
    this.doc.destroy();
  }
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
}
