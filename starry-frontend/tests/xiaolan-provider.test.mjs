import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { configuration } from '../scripts/xiaolan-codex-server.mjs';
import { launchOptions } from '../scripts/xiaolan/codex.mjs';

test('本机配置保留 GPT 默认并公开已配置的 DeepSeek 选项', () => {
  const cfg = configuration({
    STARRY_API_KEY: 'fixture-deepseek-key',
    XIAOLAN_DATA_DIR: 'C:/temp/starry-provider-test',
  }, true);
  assert.equal(cfg.model, 'gpt-6.3-astra');
  assert.equal(cfg.deepseek.model, 'deepseek-v4.1-flash-1214');
  assert.match(cfg.deepseek.baseUrl, /wincode\.winning\.com\.cn\/ai\/v1$/);
  assert.notEqual(cfg.deepseek.key, '');
});

test('本机配置优先使用 .env.local 的 DeepSeek 网关，避免旧环境令牌串线', () => {
  const cfg = configuration({
    DEEPSEEK_API_KEY: 'stale-token-from-another-process',
    XIAOLAN_DATA_DIR: 'C:/temp/starry-provider-test',
  }, true, {
    DEEPSEEK_API_KEY: 'file-token',
    DEEPSEEK_BASE_URL: 'https://wincode.winning.com.cn/ai/v1',
    DEEPSEEK_MODEL: 'deepseek-v4.1-flash-1214',
  });
  assert.equal(cfg.deepseek.key, 'file-token');
  assert.match(cfg.deepseek.baseUrl, /wincode\.winning\.com\.cn\/ai\/v1$/);
});

test('DeepSeek provider 使用独立 CODEX_HOME 和密钥环境变量', async () => {
  const opts = await launchOptions({
    cli: 'codex', dir: 'C:/temp/starry-provider-test', mode: 'deepseek',
    key: 'fixture-deepseek-key', baseUrl: 'https://example.test/ai/v1',
    model: 'deepseek-v4.1-flash-1214', reasoning: 'low', workspace: 'C:/temp/work',
    permission: 'ask',
  });
  assert.equal(opts.env.STARRY_API_KEY, 'fixture-deepseek-key');
  assert.match(opts.args.join(' '), /model_provider="starry_deepseek"/);
  assert.match(opts.args.join(' '), /base_url="https:\/\/example\.test\/ai\/v1"/);
  assert.match(opts.args.join(' '), /env_key="STARRY_API_KEY"/);
  assert.equal(opts.env.OPENAI_API_KEY, undefined);
});

test('本机 ChatGPT provider 使用独立 CODEX_HOME，登录凭据来源仍是桌面账号目录', async () => {
  const opts = await launchOptions({
    cli: 'codex', dir: 'C:/temp/starry-provider-test', mode: 'chatgpt',
    sourceCodexHome: 'C:/Users/tester/.codex', syncAuth: false,
    model: 'gpt-6.3-astra', reasoning: 'low', workspace: 'C:/temp/work', permission: 'ask',
  });
  assert.match(opts.env.CODEX_HOME, /openai-codex-home$/);
  assert.doesNotMatch(opts.env.CODEX_HOME, /Users[\\/]tester[\\/]\.codex$/);
  assert.match(opts.args.join(' '), /--forced-login-method chatgpt/);
  assert.match(opts.args.join(' '), /features\.default_mode_request_user_input=true/);
  assert.ok(opts.args.includes('tools.update_plan.enabled=true'));
});

test('桌面登录仅继承 CA 路径，命令子进程和独立 provider 不继承', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xl-provider-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const ca = path.join(dir, 'host CA.pem');
  const options = { dir, syncAuth: false, key: 'fixture' };
  const old = process.env;
  t.after(() => { process.env = old; });
  process.env = { ...old, CODEX_CA_CERTIFICATE: ca, CODEX_PRIVATE_TEST: 'secret' };
  for (const plan of [false, true]) {
    const { env, args } = await launchOptions({ ...options, mode: 'chatgpt', plan });
    assert.equal(env.CODEX_CA_CERTIFICATE, ca);
    assert.equal(env.CODEX_PRIVATE_TEST, undefined);
    assert.ok(args.includes('shell_environment_policy.exclude=["CODEX_CA_CERTIFICATE"]'));
    assert.ok(!args.join(' ').includes(ca));
  }
  for (const mode of ['deepseek', 'api']) {
    const { env } = await launchOptions({ ...options, mode });
    assert.equal(env.CODEX_CA_CERTIFICATE, undefined);
  }
  process.env.CODEX_CA_CERTIFICATE = '-----BEGIN CERTIFICATE-----\ntext';
  assert.equal((await launchOptions({ ...options, mode: 'chatgpt' })).env.CODEX_CA_CERTIFICATE, undefined);
});
