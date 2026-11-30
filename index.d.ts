export interface SignOptions {
  id: string;
  timestamp?: number;
  payload: string | object;
  secret: string;
}

export interface VerifyOptions {
  payload: string | object;
  headers: Record<string, string | string[]>;
  secrets: string | string[];
  tolerance?: number;
  ignoreTimestamp?: boolean;
}

export interface VerifyResult {
  id: string;
  timestamp: number;
}

export interface ClientOptions {
  baseUrl: string;
  token?: string;
  fetch?: typeof fetch;
  headers?: Record<string, string>;
}

export interface RequestOptions {
  idempotencyKey?: string;
  headers?: Record<string, string>;
  raw?: boolean;
}

export interface EventTypeDefinition {
  name: string;
  schema?: { properties?: Record<string, { type?: string; required?: boolean }> };
  examples?: unknown[];
}

export declare function sign(options: SignOptions): Promise<Record<string, string>>;
export declare function verify(options: VerifyOptions): Promise<VerifyResult>;
export declare function generateId(prefix?: string): string;
export declare function generateTypes(eventTypes: EventTypeDefinition[]): string;
export declare function decodeSecret(secret: string): Uint8Array;
export declare function hmacSha256(keyBytes: Uint8Array, data: string): Promise<string>;

export declare class WebhookClient {
  constructor(options: ClientOptions);
  baseUrl: string;
  token?: string;
  application: ResourceClient;
  endpoint: ResourceClient;
  message: ResourceClient;
  attempt: ResourceClient;
  eventType: ResourceClient;
  inbox: ResourceClient;
  request(method: string, path: string, data?: unknown, options?: RequestOptions): Promise<any>;
  sendMessage(data: Record<string, unknown>, options?: RequestOptions): Promise<any>;
  sendBatch(messages: unknown[]): Promise<any>;
  resend(attemptId: string): Promise<any>;
  portalAccess(data: Record<string, unknown>): Promise<any>;
}

export interface ResourceClient {
  list(params?: Record<string, unknown>): Promise<any>;
  create(data: Record<string, unknown>, options?: RequestOptions): Promise<any>;
  save(data: Record<string, unknown>): Promise<any>;
  remove(data: Record<string, unknown>): Promise<any>;
  detail(params: Record<string, unknown>): Promise<any>;
}
