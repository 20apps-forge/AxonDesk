declare global {
  interface DurableObjectId {
    toString(): string;
    equals(other: DurableObjectId): boolean;
    readonly name?: string;
  }

  interface DurableObjectStub {
    readonly id: DurableObjectId;
    readonly name?: string;
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  }

  interface DurableObjectNamespace {
    idFromName(name: string): DurableObjectId;
    idFromString(id: string): DurableObjectId;
    newUniqueId(options?: { jurisdiction?: string }): DurableObjectId;
    get(id: DurableObjectId): DurableObjectStub;
  }

  interface SessionUserData {
    id: string;
    name: string;
    email: string;
    role: "user" | "admin";
    status: "active" | "suspended";
    active: boolean;
    max_devices: number;
  }

  interface PagesMiddlewareData extends Record<string, unknown> {
    sessionToken?: string;
    sessionUser?: SessionUserData | null;
    adminKeyValid?: boolean;
    mcpHubUserId?: string;
    mcpClientName?: string;
    mcpAuthType?: string;
  }

  interface PagesEventContext<
    Env = Record<string, unknown>,
    Params extends string = string,
    Data extends Record<string, unknown> = PagesMiddlewareData
  > {
    request: Request;
    functionPath: string;
    waitUntil(promise: Promise<unknown>): void;
    passThroughOnException(): void;
    next(input?: Request | string, init?: RequestInit): Promise<Response>;
    env: Env;
    params: Record<Params, string | string[]>;
    data: Data;
  }

  type PagesFunction<
    Env = Record<string, unknown>,
    Params extends string = string,
    Data extends Record<string, unknown> = PagesMiddlewareData
  > = (context: PagesEventContext<Env, Params, Data>) => Response | Promise<Response>;

  interface HubEnv {
    HUB_DO: DurableObjectNamespace;
    ADMIN_KEY?: string;
    ALLOWED_ORIGINS?: string;
  }
}

export {};
