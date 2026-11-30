# webhook-sdk

### 描述

Webhook JS/TS SDK：管理 API、发送 API、Standard Webhooks 验签与类型化客户端

### 关键词

webhook, standard-webhooks, sdk, signature

### 安装

```shell
npm i --save @kne/webhook-sdk
```

### 概述

#### 项目概述

`@kne/webhook-sdk` 是 Webhook 服务的 JavaScript / TypeScript 客户端，同时支持 Node.js 与浏览器环境。SDK 仅依赖 `fetch` 与 Web Crypto，不引入 Node 专有模块，可在前端页面、Edge Runtime 与服务端通用。

#### 主要特性

- 单一 JS/TS 包：同时提供管理 API 客户端、消息发送接口与签名验签工具
- 双环境运行：浏览器使用 Web Crypto，Node.js 自动回退到 `node:crypto`
- 标准签名：HMAC-SHA256，支持 `whsec_` 前缀密钥、密钥轮换期多签名、时间戳容差与忽略容差模式
- 资源客户端：`application`、`endpoint`、`message`、`attempt`、`eventType`、`inbox` 统一 CRUD 风格
- 幂等支持：`sendMessage` 通过 `options.idempotencyKey` 传入稳定业务键；默认不自动生成，避免网络重试换 key
- 类型生成：由事件 Schema 生成 TypeScript 接口定义
- 类型声明：随包提供 `.d.ts`
- 租户上下文：通过 `headers` 或宿主鉴权透传，非租户项目无需额外配置

#### 安装

```bash
npm install @kne/webhook-sdk
```

#### 基础配置

```javascript
const { WebhookClient } = require('@kne/webhook-sdk');

const client = new WebhookClient({
  baseUrl: 'https://example.com/api/v1/webhook',
  token: 'your-auth-token'
});

// 无需鉴权的公共场景
const publicClient = new WebhookClient({ baseUrl: 'https://example.com/api/v1/webhook' });
```

#### 主要导出

| 导出 | 类型 | 说明 |
|---|---|---|
| `WebhookClient` | class | 管理 API 与发送 API 客户端 |
| `sign` | function | 生成签名请求头 |
| `verify` | function | 校验入站签名 |
| `generateId` | function | 生成安全随机 ID |
| `generateTypes` | function | 由事件 Schema 生成 TypeScript 定义 |
| `decodeSecret` | function | 解码 `whsec_` 密钥 |

#### 典型用法

```javascript
// 发送事件（调用方传入稳定幂等键）
await client.sendMessage(
  {
    applicationId: 'app_1',
    type: 'invoice.paid',
    payload: { id: 'inv_1' }
  },
  { idempotencyKey: 'invoice.paid:inv_1' }
);

// 验签入站 webhook
const result = await verify({
  payload: rawBody,
  headers: request.headers,
  secrets: [secret]
});
```

#### 安全提示

- 验签时传入的 `payload` 必须是原始请求体字符串；传入对象会重新序列化，可能破坏签名
- 密钥轮换期把新旧密钥一起传入 `secrets`，SDK 会逐个尝试
- `ignoreTimestamp` 仅跳过时间窗检查，签名仍绑定 header 中的时间戳
- 租户身份由宿主鉴权后注入后端，SDK 不在请求体中伪造 tenantId


### 示例

### API

#### WebhookClient

管理 API 与发送 API 客户端。

##### 构造参数

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `baseUrl` | string | 否 | 空字符串 | API 基础地址，末尾斜杠自动去除 |
| `token` | string | 否 | - | 传入时自动添加 `Authorization: Bearer <token>` |
| `fetch` | function | 否 | `globalThis.fetch` | 自定义 fetch 实现 |
| `headers` | object | 否 | `{}` | 附加到所有请求的默认请求头 |

##### 方法说明

| 方法名 | 参数 | 返回值 | 说明 |
|---|---|---|---|
| `request` | `(method, path, data?, options?)` | `Promise<any>` | 发起请求并解析 JSON；`options.raw = true` 时不抛错 |
| `sendMessage` | `(data, options?)` | `Promise<any>` | 发送事件；仅当传入 `options.idempotencyKey` 时写入 `Idempotency-Key`（须为稳定业务键） |
| `sendBatch` | `(messages)` | `Promise<any>` | 批量发送 |
| `resend` | `(attemptId)` | `Promise<any>` | 重放单条投递记录 |
| `portalAccess` | `(data)` | `Promise<any>` | 生成 App Portal magic link |

##### 资源客户端

以下属性由 `_resource(name)` 生成，方法签名一致：

| 属性 | 对应路径 | 方法 |
|---|---|---|
| `application` | `/application/*` | `list` / `create` / `save` / `remove` / `detail` |
| `endpoint` | `/endpoint/*` | 同上 |
| `message` | `/message/*` | 同上 |
| `attempt` | `/attempt/*` | 同上 |
| `eventType` | `/event-type/*` | 同上 |
| `inbox` | `/inbox/*` | 同上 |

##### 资源方法

| 方法名 | 参数 | 返回值 | 说明 |
|---|---|---|---|
| `list` | `(params?)` | `Promise<any>` | GET `列表路径`，参数拼为查询串 |
| `create` | `(data, options?)` | `Promise<any>` | POST 创建，`options.idempotencyKey` 可指定幂等键 |
| `save` | `(data)` | `Promise<any>` | POST 保存 |
| `remove` | `(data)` | `Promise<any>` | POST 删除 |
| `detail` | `(params)` | `Promise<any>` | GET 详情，参数拼为查询串 |

#### 租户上下文

SDK 不单独提供租户参数；租户 ID 由宿主鉴权后通过 `headers` 或 `token` 注入后端。不传时后端按全局作用域处理。

| 方式 | 说明 |
|---|---|
| `new WebhookClient({ headers: { 'x-tenant-id': 'tenant_1' } })` | 宿主自定义租户头，需与后端 `getTenantId` 约定一致 |
| `new WebhookClient({ token })` | 宿主鉴权令牌中携带租户信息，由后端解析 |

#### 签名工具

##### sign

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `id` | string | 是 | - | 消息 ID |
| `timestamp` | number | 否 | 当前 Unix 秒 | 时间戳 |
| `payload` | string \| object | 是 | - | 消息体，对象会被 JSON 序列化 |
| `secret` | string | 是 | - | 签名密钥，支持 `whsec_` 前缀 |

返回 `Promise<{ 'webhook-id', 'webhook-timestamp', 'webhook-signature' }>`。

##### verify

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `payload` | string \| object | 是 | - | 原始请求体；传对象会重新序列化 |
| `headers` | object | 是 | - | 请求头，键名大小写不敏感 |
| `secrets` | string \| string[] | 是 | - | 候选密钥，支持多个用于轮换期 |
| `tolerance` | number | 否 | `300000` | 时间戳容差（毫秒） |
| `ignoreTimestamp` | boolean | 否 | `false` | 跳过时间窗检查，签名仍绑定时间戳 |

返回 `Promise<{ id, timestamp }>`；校验失败时抛出错误。

##### 其他工具

| 导出 | 参数 | 返回值 | 说明 |
|---|---|---|---|
| `generateId` | `(prefix = 'msg')` | string | 生成 base64url 编码的安全随机 ID |
| `generateTypes` | `(eventTypes)` | string | 由事件 Schema 生成 TypeScript 接口定义 |
| `decodeSecret` | `(secret)` | Uint8Array / Buffer | 解码密钥，空密钥抛错 |
| `hmacSha256` | `(keyBytes, data)` | `Promise<string>` | 计算 HMAC-SHA256 并返回 base64 |

#### 类型声明

`VerifyOptions` 包含 `payload`、`headers`、`secrets`、`tolerance`、`ignoreTimestamp`；`SignOptions` 包含 `id`、`timestamp`、`payload`、`secret`。`VerifyResult` 包含 `id` 与 `timestamp`。
