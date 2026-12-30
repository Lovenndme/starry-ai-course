import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { configuration } from '../scripts/xiaolan-codex-server.mjs';
import { launchOptions } from '../scripts/xiaolan/codex.mjs';

test('通过项目目录别名启动网关仍会进入主程序，导入模块时不启动监听', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xl-entry-'));
  const alias = path.join(dir, 'scripts');
  t.after(async () => {
    await unlink(alias).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(dir);
  });
  await symlink(path.resolve(import.meta.dirname, '../scripts'), alias, 'junction');
  // Deliberately stop at the production guard, before any listener or database.
  const result = spawnSync(process.execPath, [path.join(alias, 'xiaolan-codex-server.mjs'), '--local'], {
    env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8', windowsHide: true, timeout: 10000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /生产环境禁止桌面登录/);
});

test('本机配置保留 GPT 默认并公开已配置的 DeepSeek 选项', () => {
  const cfg = configuration({
    STARRY_API_KEY: 'fixture-deepseek-key',
    XIAOLAN_DATA_DIR: 'C:/temp/starry-provider-test',
  }, true);
  assert.equal(cfg.model, 'gpt-6.3-astra');
  assert.equal(cfg.preferUltra, true);
  assert.equal(cfg.deepseek.model, 'deepseek-v4.1-flash-1214');
  assert.ok(cfg.deepseek.efforts.includes('ultra'));
  assert.match(cfg.deepseek.baseUrl, /wincode\.winning\.com\.cn\/ai\/v1$/);
  assert.notEqual(cfg.deepseek.key, '');
});

test('自动选择 Ultra 只适用于没有指定默认强度的本机配置，不替换未知中转的能力', () => {
  const env = { STARRY_API_KEY: 'test', XIAOLAN_DEEPSEEK_MODEL: 'another-model' };
  const cfg = configuration({ ...env, XIAOLAN_CODEX_REASONING: 'max' }, true);
  assert.equal(cfg.preferUltra, false);
  assert.equal(cfg.deepseek.efforts.includes('ultra'), false);
  assert.equal(configuration({ XIAOLAN_API_KEY: 'test' }).preferUltra, false);
  assert.equal(configuration({ XIAOLAN_CODEX_REASONING: 'ultra' }, true).reasoning, 'ultra');
});

test('双模型每个会话最多两个原生子线程，计划进程关闭两代协作工具', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xl-parallel-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const mode of ['chatgpt', 'api', 'deepseek']) {
    const options = { dir, mode, syncAuth: false, reasoning: 'ultra', key: 'test' };
    const { args } = await launchOptions(options);
    assert.ok(args.includes('agents.max_concurrent_threads_per_session=2'));
    assert.ok(args.includes('agents.max_depth=1'));
    const plan = await launchOptions({ ...options, plan: true });
    for (const setting of ['agents.enabled=false', 'features.multi_agent=false', 'features.multi_agent_v2=false']) {
      assert.ok(plan.args.includes(setting));
    }
  }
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
  assert.doesNotMatch(opts.args.join(' '), /model_catalog_json=|model_context_window=|model_auto_compact_token_limit=/);
  assert.match(opts.args.join(' '), /features\.default_mode_request_user_input=true/);
  assert.ok(opts.args.includes('tools.update_plan.enabled=true'));
});

test('两个 GPT 进程一起启动，谁也不会把刚抄好的登录文件弄丢；桌面退出登录时才跟着没有', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xl-provider-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const desktop = path.join(dir, 'desktop'), home = path.join(dir, 'openai-codex-home');
  const start = plan => launchOptions({ dir, mode: 'chatgpt', sourceCodexHome: desktop, plan });
  await mkdir(desktop);
  for (let i = 0; i < 20; i++) {
    await writeFile(path.join(desktop, 'auth.json'), 'login ' + i);
    await Promise.all([start(false), start(true)]);
    assert.equal(await readFile(path.join(home, 'auth.json'), 'utf8'), 'login ' + i);
  }
  await rm(path.join(desktop, 'auth.json'));
  await Promise.all([start(false), start(true)]);
  assert.deepEqual(await readdir(home), []);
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

test('有沙盒的权限里，CLI 找不到应用商店的 pwsh，先用桌面版带的那个：商店的在沙盒里起不来，每条命令都会「拒绝访问」', { skip: process.platform !== 'win32' }, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xl-provider-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const old = process.env;
  t.after(() => { process.env = old; });
  const kept = ['C:\\Windows\\System32', 'C:\\Program Files\\PowerShell\\7', 'D:\\Git\\cmd'];
  const all = [kept[0], 'C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.1.0_x64__8wekyb3d8bbwe', kept[1], kept[2],
    'C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps'].join(';');
  const pathIn = async options => {
    process.env = { ...Object.fromEntries(Object.entries(old).filter(([k]) => !/^path$/i.test(k))), Path: all };
    return (await launchOptions({ dir, syncAuth: false, key: 'fixture', ...options })).env.Path;
  };
  for (const mode of ['chatgpt', 'deepseek']) {
    for (const options of [{ permission: 'ask' }, { permission: 'approve' }, { permission: 'full', plan: true }]) {
      const [first, ...rest] = (await pathIn({ mode, ...options })).split(';');
      assert.match(first, /codex-primary-runtime\\dependencies\\native\\powershell$/);
      assert.deepEqual(rest, kept, mode + ' ' + JSON.stringify(options));
    }
    assert.equal(await pathIn({ mode, permission: 'full' }), all, '完全访问没有沙盒，照旧用得到商店里的程序');
  }
});
