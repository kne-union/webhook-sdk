/**
 * Webhook JS/TS SDK
 * 同时支持 Node.js 与浏览器：仅依赖 fetch / Web Crypto。
 * Node 回退通过间接 require 加载，避免 bundler 静态解析 node:crypto。
 */

// ---- 签名工具（Standard Webhooks）----

const SECRET_PREFIX = 'whsec_';

/** 惰性加载 node:crypto；浏览器 bundler 不会静态解析到该模块 */
const getNodeCrypto = () => {
  if (getNodeCrypto._cached !== undefined) {
    return getNodeCrypto._cached;
  }
  try {
    // 间接 eval + 字符串模块名，避免 bundler 静态解析 Node 内置 crypto
    getNodeCrypto._cached = (0, eval)('require')('node:crypto');
  } catch {
    getNodeCrypto._cached = null;
  }
  return getNodeCrypto._cached;
};

function decodeSecret(secret) {
  if (typeof secret !== 'string' || !secret) {
    throw new Error('签名密钥不能为空');
  }
  const raw = secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret;
  if (!raw) {
    throw new Error('签名密钥不能为空');
  }
  if (typeof Buffer !== 'undefined') {
    const decoded = Buffer.from(raw, 'base64');
    if (!decoded.length) {
      throw new Error('签名密钥不能为空');
    }
    return decoded instanceof Uint8Array ? decoded : new Uint8Array(decoded);
  }
  const binary = atob(raw);
  if (!binary.length) {
    throw new Error('签名密钥不能为空');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hmacSha256(keyBytes, data) {
  if (typeof globalThis.crypto?.subtle !== 'undefined') {
    const key = keyBytes instanceof Uint8Array ? keyBytes : new Uint8Array(keyBytes);
    const cryptoKey = await globalThis.crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(data));
    const bytes = new Uint8Array(signature);
    let binary = '';
    bytes.forEach(byte => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  }
  const nodeCrypto = getNodeCrypto();
  if (!nodeCrypto) {
    throw new Error('当前环境缺少 Web Crypto，且无法加载 node:crypto');
  }
  const key = keyBytes instanceof Uint8Array ? keyBytes : new Uint8Array(keyBytes);
  return nodeCrypto.createHmac('sha256', Buffer.from(key)).update(data, 'utf8').digest('base64');
}

function base64UrlEncode(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64url');
  }
  let binary = '';
  bytes.forEach(byte => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 生成签名头 */
async function sign({ id, timestamp, payload, secret }) {
  const rawBody = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const ts = timestamp == null ? Math.floor(Date.now() / 1000) : timestamp;
  const value = await hmacSha256(decodeSecret(secret), `${id}.${ts}.${rawBody}`);
  return {
    'webhook-id': id,
    'webhook-timestamp': String(ts),
    'webhook-signature': `v1,${value}`
  };
}

/** 常量时间比较 */
function timingSafeEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * 校验入站 webhook 签名（支持密钥轮换期多签名）
 * @returns {{id: string, timestamp: number}}
 */
async function verify({ payload, headers, secrets, tolerance = 5 * 60 * 1000, ignoreTimestamp = false }) {
  const normalized = {};
  Object.entries(headers || {}).forEach(([key, value]) => {
    normalized[key.toLowerCase()] = value;
  });
  const id = normalized['webhook-id'];
  const tsRaw = normalized['webhook-timestamp'];
  const sigHeader = normalized['webhook-signature'];
  if (!id || !tsRaw || !sigHeader) {
    throw new Error('缺少必需的签名请求头');
  }
  const timestamp = Number(tsRaw);
  if (!Number.isFinite(timestamp)) {
    throw new Error('webhook-timestamp 非法');
  }
  if (!ignoreTimestamp && Math.abs(Math.floor(Date.now() / 1000) - timestamp) * 1000 > tolerance) {
    throw new Error('webhook-timestamp 超出容差');
  }
  const rawBody = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const secretList = Array.isArray(secrets) ? secrets : [secrets];
  const signatures = String(sigHeader).split(/\s+/).filter(Boolean);
  for (const item of signatures) {
    const comma = item.indexOf(',');
    if (comma === -1 || item.slice(0, comma) !== 'v1') {
      continue;
    }
    const candidate = item.slice(comma + 1);
    for (const secret of secretList) {
      const expected = await hmacSha256(decodeSecret(secret), `${id}.${timestamp}.${rawBody}`);
      if (timingSafeEqual(expected, candidate)) {
        return { id, timestamp };
      }
    }
  }
  throw new Error('webhook 签名校验失败');
}

/** 生成安全随机 ID */
function generateId(prefix = 'msg') {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    const nodeCrypto = getNodeCrypto();
    if (!nodeCrypto) {
      throw new Error('当前环境缺少 Web Crypto，且无法加载 node:crypto');
    }
    nodeCrypto.randomFillSync(bytes);
  }
  return `${prefix}_${base64UrlEncode(bytes)}`;
}

// ---- HTTP 客户端 ----

class WebhookClient {
  constructor(options = {}) {
    this.baseUrl = (options.baseUrl || '').replace(/\/$/, '');
    this.token = options.token;
    this.fetchImpl = options.fetch || globalThis.fetch;
    this.defaultHeaders = Object.assign({}, options.headers || {});
    if (this.token) {
      this.defaultHeaders['authorization'] = `Bearer ${this.token}`;
    }
    // 管理子客户端
    this.application = this._resource('application');
    this.endpoint = this._resource('endpoint');
    this.message = this._resource('message');
    this.attempt = this._resource('attempt');
    this.eventType = this._resource('event-type');
    this.inbox = this._resource('inbox');
  }

  async request(method, path, data, options = {}) {
    const url = `${this.baseUrl}${path}`;
    const headers = Object.assign({}, this.defaultHeaders, options.headers || {});
    let body;
    if (data != null) {
      if (options.idempotencyKey) {
        headers['idempotency-key'] = options.idempotencyKey;
      }
      body = typeof data === 'string' ? data : JSON.stringify(data);
      headers['content-type'] = 'application/json';
    }
    const response = await this.fetchImpl(url, { method, headers, body });
    const text = await response.text();
    let result;
    try {
      result = text ? JSON.parse(text) : {};
    } catch {
      result = text;
    }
    if (!response.ok && !options.raw) {
      throw new Error(result?.message || `HTTP ${response.status}`);
    }
    return result;
  }

  _resource(name) {
    return {
      list: (params = {}) => this.request('GET', `/${name}/list${toQuery(params)}`),
      create: (data, options) => this.request('POST', `/${name}/create`, data, options),
      save: data => this.request('POST', `/${name}/save`, data),
      remove: data => this.request('POST', `/${name}/remove`, data),
      detail: params => this.request('GET', `/${name}/detail${toQuery(params)}`)
    };
  }

  /**
   * 发送消息。
   * 幂等键须由调用方传入稳定业务键（options.idempotencyKey）；默认不自动生成，避免网络重试换 key。
   */
  sendMessage(data, options = {}) {
    return this.request('POST', '/message/create', data, options);
  }

  /** 批量发送 */
  sendBatch(messages) {
    return this.request('POST', '/message/create-batch', { messages });
  }

  /** 重放单条投递 */
  resend(attemptId) {
    return this.request('POST', '/attempt/resend', { id: attemptId });
  }

  /** 生成 Portal magic link */
  portalAccess(data) {
    return this.request('POST', '/authentication/app-portal-access', data);
  }
}

function toQuery(params) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value != null) {
      query.set(key, String(value));
    }
  });
  const str = query.toString();
  return str ? `?${str}` : '';
}

/** 由事件 Schema 生成 TS 类型定义（与服务端 generate-sdk 对应） */
function generateTypes(eventTypes) {
  const lines = ['// 自动生成的 Webhook 事件类型定义', '', 'export interface WebhookEventMap {'];
  eventTypes.forEach(event => {
    lines.push(`  '${event.name}': ${sanitize(event.name)}Payload;`);
  });
  lines.push('}', '');
  eventTypes.forEach(event => {
    lines.push(`export interface ${sanitize(event.name)}Payload {`);
    if (event.schema?.properties) {
      Object.entries(event.schema.properties).forEach(([key, value]) => {
        const tsType = value.type === 'number' || value.type === 'integer' ? 'number' : value.type === 'boolean' ? 'boolean' : value.type === 'object' ? 'Record<string, unknown>' : value.type === 'array' ? 'unknown[]' : 'string';
        lines.push(`  ${key}${value.required === false ? '?' : ''}: ${tsType};`);
      });
    } else {
      lines.push('  [key: string]: unknown;');
    }
    lines.push('}', '');
  });
  return lines.join('\n');
}

function sanitize(name) {
  return name.replace(/[^A-Za-z0-9_]/g, '_');
}

module.exports = {
  WebhookClient,
  sign,
  verify,
  generateId,
  generateTypes,
  decodeSecret,
  hmacSha256
};
