'use strict';

const { expect } = require('chai');
const { sign, verify, decodeSecret } = require('..');

const VECTOR = {
  secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
  id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
  timestamp: 1614265330,
  payload: '{"test": 2432232314}',
  signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE='
};

const nowSec = () => Math.floor(Date.now() / 1000);

const headersOf = ({ id, timestamp, signature }) => ({
  'webhook-id': id,
  'webhook-timestamp': String(timestamp),
  'webhook-signature': signature
});

describe('SDK 签名固定测试向量', () => {
  it('sign 产出与规范一致的签名', async () => {
    const headers = await sign({
      id: VECTOR.id,
      timestamp: VECTOR.timestamp,
      payload: VECTOR.payload,
      secret: VECTOR.secret
    });
    expect(headers['webhook-signature']).to.equal(VECTOR.signature);
  });

  it('带前缀与不带前缀的密钥产出相同签名', async () => {
    const bare = VECTOR.secret.slice('whsec_'.length);
    const headers = await sign({
      id: VECTOR.id,
      timestamp: VECTOR.timestamp,
      payload: VECTOR.payload,
      secret: bare
    });
    expect(headers['webhook-signature']).to.equal(VECTOR.signature);
  });

  it('固定向量签名可被验证', async () => {
    const result = await verify({
      payload: VECTOR.payload,
      headers: headersOf(VECTOR),
      secrets: [VECTOR.secret],
      ignoreTimestamp: true
    });
    expect(result).to.include({ id: VECTOR.id, timestamp: VECTOR.timestamp });
  });

  it('空密钥被拒绝', () => {
    expect(() => decodeSecret('')).to.throw('密钥不能为空');
  });

  it('仅前缀的密钥被拒绝', () => {
    expect(() => decodeSecret('whsec_')).to.throw('密钥不能为空');
  });
});

describe('SDK 签名验证边界用例', () => {
  const secret = 'whsec_' + Buffer.from('boundary-secret').toString('base64');
  const id = 'msg_boundary_test';
  const payload = '{"test": 2432232314}';

  const cases = [
    { name: '合法签名通过', fail: false, build: () => ({ timestamp: nowSec() }) },
    { name: '缺少 id 被拒绝', fail: true, build: () => ({ timestamp: nowSec(), drop: 'webhook-id' }) },
    { name: '缺少 timestamp 被拒绝', fail: true, build: () => ({ timestamp: nowSec(), drop: 'webhook-timestamp' }) },
    { name: '缺少 signature 被拒绝', fail: true, build: () => ({ timestamp: nowSec(), drop: 'webhook-signature' }) },
    { name: '无效签名被拒绝', fail: true, build: () => ({ timestamp: nowSec(), signature: 'v1,invalid_signature_value' }) },
    { name: '部分签名被拒绝', fail: true, build: () => ({ timestamp: nowSec(), signature: 'v1,' }) },
    { name: '过早时间戳被拒绝', fail: true, build: () => ({ timestamp: nowSec() - 360 }) },
    { name: '过晚时间戳被拒绝', fail: true, build: () => ({ timestamp: nowSec() + 360 }) },
    { name: '非法时间戳格式被拒绝', fail: true, build: () => ({ timestamp: nowSec(), overrideTimestamp: 'not-a-number' }) },
    {
      name: '多签名含有效签名通过',
      fail: false,
      build: async () => {
        const ts = nowSec();
        const headers = await sign({ id, timestamp: ts, payload, secret });
        return {
          timestamp: ts,
          signature: `v1,invalid_signature_value v2,invalid_signature_value ${headers['webhook-signature']}`
        };
      }
    },
    {
      name: '全部无效的多签名被拒绝',
      fail: true,
      build: () => ({ timestamp: nowSec(), signature: 'v1,invalid_signature_value v2,invalid_signature_value' })
    },
    {
      name: '未知 scheme 不影响有效签名',
      fail: false,
      build: async () => {
        const ts = nowSec();
        const headers = await sign({ id, timestamp: ts, payload, secret });
        return { timestamp: ts, signature: `v9,unknown ${headers['webhook-signature']}` };
      }
    }
  ];

  cases.forEach(({ name, fail, build }) => {
    it(name, async () => {
      const spec = await build();
      const headers = headersOf({
        id,
        timestamp: spec.overrideTimestamp == null ? spec.timestamp : spec.overrideTimestamp,
        signature: spec.signature || (await sign({ id, timestamp: spec.timestamp, payload, secret }))['webhook-signature']
      });
      if (spec.drop) {
        delete headers[spec.drop];
      }
      const action = () => verify({ payload, headers, secrets: [secret] });
      if (fail) {
        try {
          await action();
          expect.fail('应当校验失败');
        } catch (error) {
          expect(error.message).not.to.equal('应当校验失败');
        }
      } else {
        expect(await action()).to.include({ id });
      }
    });
  });

  describe('忽略时间戳容差', () => {
    it('过期时间戳在忽略容差时通过', async () => {
      const ts = nowSec() - 3600;
      const headers = await sign({ id, timestamp: ts, payload, secret });
      expect((await verify({ payload, headers, secrets: [secret], ignoreTimestamp: true })).id).to.equal(id);
    });

    it('未来时间戳在忽略容差时通过', async () => {
      const ts = nowSec() + 3600;
      const headers = await sign({ id, timestamp: ts, payload, secret });
      expect((await verify({ payload, headers, secrets: [secret], ignoreTimestamp: true })).id).to.equal(id);
    });

    it('篡改时间戳导致签名不匹配仍然失败', async () => {
      const ts = nowSec();
      const headers = await sign({ id, timestamp: ts, payload, secret });
      headers['webhook-timestamp'] = '946684800';
      try {
        await verify({ payload, headers, secrets: [secret], ignoreTimestamp: true });
        expect.fail('应当校验失败');
      } catch (error) {
        expect(error.message).to.include('签名校验失败');
      }
    });
  });
});
