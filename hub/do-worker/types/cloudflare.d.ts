declare global {
  interface SqlStorageCursor<T = Record<string, unknown>> {
    toArray(): T[];
    one(): T;
    raw(): unknown[][];
    readonly columnNames: string[];
    readonly rowsRead: number;
    readonly rowsWritten: number;
  }

  interface SqlStorage {
    exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlStorageCursor<T>;
    readonly databaseSize: number;
  }

  interface DurableObjectStorage {
    get<T = unknown>(key: string): Promise<T | undefined>;
    put<T = unknown>(key: string, value: T): Promise<void>;
    delete(key: string): Promise<boolean>;
    list<T = unknown>(options?: { prefix?: string; limit?: number }): Promise<Map<string, T>>;
    transactionSync<T>(closure: () => T): T;
    readonly sql: SqlStorage;
  }

  interface DurableObjectState {
    readonly id: { toString(): string; name?: string };
    readonly storage: DurableObjectStorage;
    blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
    acceptWebSocket(ws: WebSocket, tags?: string[]): void;
    getWebSockets(tag?: string): WebSocket[];
    setWebSocketAutoResponse(pair?: WebSocketRequestResponsePair): void;
  }

  class WebSocketRequestResponsePair {
    constructor(request: string, response: string);
  }

  class WebSocketPair {
    0: WebSocket;
    1: WebSocket;
  }

  interface CloudflareWebSocket extends WebSocket {
    accept?(): void;
    serializeAttachment?(attachment: unknown): void;
    deserializeAttachment?(): unknown;
  }

  interface ResponseInit {
    webSocket?: WebSocket;
  }

  interface DurableObjectNamespace {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(req: RequestInfo | URL, init?: RequestInit): Promise<Response> };
  }
}

export {};
