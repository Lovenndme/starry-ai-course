import test from 'node:test';
import assert from 'node:assert/strict';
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
});
