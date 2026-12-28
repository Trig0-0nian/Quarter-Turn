/**
 * The small part of MQTT 3.1.1 that a phone link needs: connect, subscribe,
 * publish at most once, stay alive. Written out so that nothing else has to be
 * downloaded, and so that every byte that leaves the page can be read here.
 */
export interface MqttHandlers {
  onOpen: () => void;
  onMessage: (payload: Uint8Array) => void;
  onClose: () => void;
}

const text = new TextEncoder();

function field(bytes: Uint8Array): number[] {
  return [bytes.length >> 8, bytes.length & 255, ...bytes];
}
export function encodeLength(n: number): number[] {
  const out: number[] = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 128;
    out.push(b);
  } while (n > 0);
  return out;
}
export function packet(head: number, body: ArrayLike<number>): Uint8Array<ArrayBuffer> {
  const len = encodeLength(body.length);
  const p = new Uint8Array(1 + len.length + body.length);
  p[0] = head;
  p.set(len, 1);
  p.set(body, 1 + len.length);
  return p;
}
export const connectPacket = (clientId: string): Uint8Array<ArrayBuffer> => packet(0x10, [...field(text.encode('MQTT')), 4, 2, 0, 40, ...field(text.encode(clientId))]);
export const subscribePacket = (topic: string): Uint8Array<ArrayBuffer> => packet(0x82, [0, 1, ...field(text.encode(topic)), 0]);
export function publishPacket(topic: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const t = field(text.encode(topic));
  const body = new Uint8Array(t.length + payload.length);
  body.set(t, 0);
  body.set(payload, t.length);
  return packet(0x30, body);
}

/** Splits a byte stream into packets, however the network has cut it up. */
export class PacketReader {
  private buf = new Uint8Array(0);
  push(chunk: Uint8Array): { head: number; body: Uint8Array }[] {
    const next = new Uint8Array(this.buf.length + chunk.length);
    next.set(this.buf);
    next.set(chunk, this.buf.length);
    this.buf = next;
    const out: { head: number; body: Uint8Array }[] = [];
    for (;;) {
      if (this.buf.length < 2) break;
      let len = 0;
      let mul = 1;
      let i = 1;
      let b = 0;
      do {
        if (i >= this.buf.length) return out;
        b = this.buf[i++];
        len += (b & 127) * mul;
        mul *= 128;
      } while (b & 128 && i < 5);
      if (this.buf.length < i + len) break;
      out.push({ head: this.buf[0], body: this.buf.slice(i, i + len) });
      this.buf = this.buf.slice(i + len);
    }
    return out;
  }
}

export class MqttSocket {
  private ws: WebSocket | null = null;
  private ping = 0;
  private ready = false;
  private closed = false;

  constructor(
    readonly url: string,
    private readonly inTopic: string,
    private readonly outTopic: string,
    private readonly on: MqttHandlers,
  ) {
    try {
      const ws = new WebSocket(url, 'mqtt');
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      const reader = new PacketReader();
      const id = `qt${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
      ws.onopen = () => ws.send(connectPacket(id));
      ws.onmessage = (e: MessageEvent<ArrayBuffer>) => {
        for (const p of reader.push(new Uint8Array(e.data))) {
          const kind = p.head >> 4;
          if (kind === 2) {
            if (p.body[1] !== 0) {
              this.close();
              return;
            }
            ws.send(subscribePacket(this.inTopic));
          } else if (kind === 9) {
            this.ready = true;
            this.ping = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send(packet(0xc0, [])), 25000);
            this.on.onOpen();
          } else if (kind === 3) {
            const n = (p.body[0] << 8) | p.body[1];
            const skip = 2 + n + ((p.head & 6) > 0 ? 2 : 0);
            this.on.onMessage(p.body.slice(skip));
          }
        }
      };
      ws.onclose = () => this.finish();
      ws.onerror = () => this.finish();
    } catch {
      queueMicrotask(() => this.finish());
    }
  }

  get open(): boolean {
    return this.ready && this.ws?.readyState === WebSocket.OPEN;
  }
  send(payload: Uint8Array): void {
    if (this.open) this.ws?.send(publishPacket(this.outTopic, payload));
  }
  private finish(): void {
    if (this.closed) return;
    this.closed = true;
    this.ready = false;
    window.clearInterval(this.ping);
    this.on.onClose();
  }
  close(): void {
    const ws = this.ws;
    this.finish();
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(packet(0xe0, []));
    ws?.close();
  }
}
