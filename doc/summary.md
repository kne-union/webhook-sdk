### 项目概述

`@kne/webhook-sdk` 是 Webhook 服务的 JavaScript / TypeScript 客户端，同时支持 Node.js 与浏览器环境。SDK 仅依赖 `fetch` 与 Web Crypto，不引入 Node 专有模块，可在前端页面、Edge Runtime 与服务端通用。

### 主要特性

- 单一 JS/TS 包：同时提供管理 API 客户端、消息发送接口与签名验签工具
- 双环境运行：浏览器使用 Web Crypto，Node.js 自动回退到 `node:crypto`
- 标准签名：HMAC-SHA256，支持 `whsec_` 前缀密钥、密钥轮换期多签名、时间戳容差与忽略容差模式
- 资源客户端：`application`、`endpoint`、`message`、`attempt`、`eventType`、`inbox` 统一 CRUD 风格
- 幂等支持：`sendMessage` 通过 `options.idempotencyKey` 传入稳定业务键；默认不自动生成，避免网络重试换 key
- 类型生成：由事件 Schema 生成 TypeScript 接口定义
- 类型声明：随包提供 `.d.ts`
- 租户上下文：通过 `headers` 或宿主鉴权透传，非租户项目无需额外配置

### 安装

```bash
npm install @kne/webhook-sdk
```

### 基础配置

```javascript
const { WebhookClient } = require('@kne/webhook-sdk');

const client = new WebhookClient({
  baseUrl: 'https://example.com/api/v1/webhook',
  token: 'your-auth-token'
});

// 无需鉴权的公共场景
const publicClient = new WebhookClient({ baseUrl: 'https://example.com/api/v1/webhook' });
```

### 主要导出

| 导出 | 类型 | 说明 |
|---|---|---|
| `WebhookClient` | class | 管理 API 与发送 API 客户端 |
| `sign` | function | 生成签名请求头 |
| `verify` | function | 校验入站签名 |
| `generateId` | function | 生成安全随机 ID |
| `generateTypes` | function | 由事件 Schema 生成 TypeScript 定义 |
| `decodeSecret` | function | 解码 `whsec_` 密钥 |

### 典型用法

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

### 安全提示

- 验签时传入的 `payload` 必须是原始请求体字符串；传入对象会重新序列化，可能破坏签名
- 密钥轮换期把新旧密钥一起传入 `secrets`，SDK 会逐个尝试
- `ignoreTimestamp` 仅跳过时间窗检查，签名仍绑定 header 中的时间戳
- 租户身份由宿主鉴权后注入后端，SDK 不在请求体中伪造 tenantId
