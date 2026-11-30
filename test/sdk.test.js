'use strict';

const { expect } = require('chai');
const { WebhookClient, sign, verify, generateId, generateTypes } = require('..');

describe('Webhook SDK', () => {
  const secret = 'whsec_' + Buffer.from('sdk-secret').toString('base64');

  it('签名与验签往返', async () => {
    const id = generateId('msg');
    const payload = { type: 'user.signup', id: 'u1' };
    const headers = await sign({ id, payload, secret });
    const result = await verify({ payload, headers, secrets: [secret] });
    expect(result.id).to.equal(id);
  });

  it('篡改 payload 验签失败', async () => {
    const id = generateId('msg');
    const headers = await sign({ id, payload: { a: 1 }, secret });
    try {
      await verify({ payload: { a: 2 }, headers, secrets: [secret] });
      expect.fail('应抛出错误');
    } catch (error) {
      expect(error.message).to.include('签名校验失败');
    }
  });

  it('支持多密钥轮换', async () => {
    const oldSecret = 'whsec_' + Buffer.from('old').toString('base64');
    const id = generateId('msg');
    const headers = await sign({ id, payload: { a: 1 }, secret: oldSecret });
    const result = await verify({ payload: { a: 1 }, headers, secrets: [secret, oldSecret] });
    expect(result.id).to.equal(id);
  });

  it('生成类型定义', () => {
    const code = generateTypes([{ name: 'user.signup', schema: { properties: { id: { type: 'string' }, age: { type: 'number' } } } }]);
    expect(code).to.include("'user.signup'");
    expect(code).to.include('id: string');
    expect(code).to.include('age: number');
  });

  it('客户端调用管理的资源接口', async () => {
    const calls = [];
    const mockFetch = async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ id: 'app_1', name: '测试' })
      };
    };
    const client = new WebhookClient({ baseUrl: 'https://api.example.com/api/v1/webhook', token: 'tok', fetch: mockFetch });
    const result = await client.application.create({ name: '测试' });
    expect(result.id).to.equal('app_1');
    expect(calls[0].url).to.include('/application/create');
    expect(calls[0].options.headers.authorization).to.equal('Bearer tok');
  });

  it('sendMessage 默认不生成幂等键；显式传入稳定键会复用', async () => {
    const captured = [];
    const mockFetch = async (url, options) => {
      captured.push(options.headers);
      return { ok: true, status: 200, text: async () => '{}' };
    };
    const client = new WebhookClient({ baseUrl: 'https://api.example.com', fetch: mockFetch });
    await client.sendMessage({ applicationId: '1', type: 'x', payload: {} });
    expect(captured[0]['idempotency-key']).to.equal(undefined);

    const stableKey = 'order-paid-inv_1';
    await client.sendMessage({ applicationId: '1', type: 'x', payload: {} }, { idempotencyKey: stableKey });
    await client.sendMessage({ applicationId: '1', type: 'x', payload: {} }, { idempotencyKey: stableKey });
    expect(captured[1]['idempotency-key']).to.equal(stableKey);
    expect(captured[2]['idempotency-key']).to.equal(stableKey);
  });

  it('esbuild 浏览器目标可打包（无静态 node:crypto 依赖）', () => {
    const esbuild = require('esbuild');
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const outfile = path.join(os.tmpdir(), `webhook-sdk-browser-${process.pid}.js`);
    const result = esbuild.buildSync({
      entryPoints: [path.join(__dirname, '../libs/index.js')],
      bundle: true,
      platform: 'browser',
      format: 'iife',
      outfile,
      write: true,
      logLevel: 'silent'
    });
    expect(result.errors).to.have.length(0);
    expect(fs.existsSync(outfile)).to.equal(true);
    fs.unlinkSync(outfile);
  });
});
