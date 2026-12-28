import { linkMessageSchema, type LinkMessage } from '../core/schema';
import { MqttSocket } from './mqtt';

/**
 * A private line between a phone and a screen.
 *
 * The secret sits in the part of the address after #, which browsers never send
 * to any server. It gives both the meeting place (a hash) and the key (AES-GCM),
 * so the public relay in the middle carries bytes it cannot read. Two tabs in
 * one browser talk directly and need no network at all.
 */
export type LinkStatus = 'opening' | 'waiting' | 'linked' | 'lost' | 'offline';

const DEFAULT_BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];

export function brokers(): string[] {
  const v = import.meta.env.VITE_LINK_BROKERS;
  if (v === 'off') return [];
  if (v) return v.split(',').map((s: string) => s.trim()).filter(Boolean);
  return DEFAULT_BROKERS;
}

const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export const newSecret = (): string => b64(crypto.getRandomValues(new Uint8Array(16)));

type Body = LinkMessage extends infer M ? (M extends LinkMessage ? Omit<M, 'id' | 'n'> : never) : never;

export class LinkChannel {
  status: LinkStatus = 'opening';
  /** Round trip is not measured; this is only when the other side was last heard. */
  lastHeard = 0;
  relays = 0;
  private readonly id = b64(crypto.getRandomValues(new Uint8Array(6)));
  private n = 0;
  private seen = new Map<string, number>();
  private sockets: MqttSocket[] = [];
  private local: BroadcastChannel | null = null;
  private key: CryptoKey | null = null;
  private beat = 0;
  private closed = false;
  private retry = 0;
  private topic = '';

  constructor(
    private readonly secret: string,
    private readonly role: 'phone' | 'screen',
    private readonly onMessage: (m: LinkMessage) => void,
    private readonly onStatus: (s: LinkStatus) => void,
  ) {
    void this.start();
  }

  private set(s: LinkStatus): void {
    if (this.status === s || this.closed) return;
    this.status = s;
    this.onStatus(s);
  }

  private async start(): Promise<void> {
    const raw = unb64(this.secret);
    if (!globalThis.crypto?.subtle) {
      this.set('offline');
      return;
    }
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([...raw, 1])));
    const room = b64(hash.slice(0, 15));
    this.key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    if (this.closed) return;
    this.topic = `quarter-turn/1/${room}`;
    if ('BroadcastChannel' in window) {
      this.local = new BroadcastChannel(`qt-${room}`);
      this.local.onmessage = (e: MessageEvent<Uint8Array<ArrayBuffer>>) => void this.receive(e.data);
    }
    this.dial();
    this.beat = window.setInterval(() => this.pulse(), 2000);
    this.set('waiting');
    this.hello();
  }

  private dial(): void {
    const other = this.role === 'phone' ? 'screen' : 'phone';
    for (const url of brokers()) {
      if (this.sockets.some((s) => s.url === url)) continue;
      const s = new MqttSocket(url, `${this.topic}/${this.role}`, `${this.topic}/${other}`, {
        onOpen: () => {
          this.relays = this.sockets.filter((x) => x.open).length;
          this.hello();
        },
        onMessage: (p) => void this.receive(p),
        onClose: () => {
          this.sockets = this.sockets.filter((x) => x !== s);
          this.relays = this.sockets.filter((x) => x.open).length;
        },
      });
      this.sockets.push(s);
    }
  }

  private hello(): void {
    this.send({ type: 'hello', from: this.role } as Body);
  }

  private pulse(): void {
    this.hello();
    if (this.lastHeard && performance.now() - this.lastHeard > 7000) this.set('lost');
    if (this.status !== 'linked' && ++this.retry % 4 === 0) this.dial();
    if (!navigator.onLine && this.status === 'waiting') this.set('offline');
    if (navigator.onLine && this.status === 'offline') this.set('waiting');
  }

  send(body: Body): void {
    void this.push({ ...body, id: this.id, n: ++this.n } as LinkMessage);
  }

  private async push(m: LinkMessage): Promise<void> {
    if (!this.key || this.closed) return;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(m));
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, plain));
    const out = new Uint8Array(12 + body.length);
    out.set(iv);
    out.set(body, 12);
    if (this.closed) return;
    this.local?.postMessage(out);
    for (const s of this.sockets) s.send(out);
  }

  private async receive(p: Uint8Array): Promise<void> {
    if (!this.key || this.closed || p.length < 29 || p.length > 60000) return;
    let m: LinkMessage;
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: p.slice(0, 12) as Uint8Array<ArrayBuffer> }, this.key, p.slice(12) as Uint8Array<ArrayBuffer>);
      const parsed = linkMessageSchema.safeParse(JSON.parse(new TextDecoder().decode(plain)));
      if (!parsed.success) return;
      m = parsed.data;
    } catch {
      return;
    }
    if (m.id === this.id) return;
    // The same message can come by several relays. Keep the first copy, drop anything older.
    if (m.n <= (this.seen.get(m.id) ?? 0)) return;
    this.seen.set(m.id, m.n);
    if (m.type === 'hello' && m.from === this.role) return;
    const first = this.status !== 'linked';
    this.lastHeard = performance.now();
    if (m.type === 'bye') {
      this.set('lost');
      return;
    }
    this.set('linked');
    if (first) this.hello();
    this.onMessage(m);
  }

  close(): void {
    if (this.closed) return;
    this.send({ type: 'bye' } as Body);
    window.setTimeout(() => {
      this.closed = true;
      window.clearInterval(this.beat);
      this.local?.close();
      this.sockets.forEach((s) => s.close());
      this.sockets = [];
    }, 60);
  }
}
