import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { HomeAgent, projectImage, userError } from '../scripts/xiaolan/agent.mjs';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { hasEncoder, renderArt } from '../scripts/xiaolan/scene.mjs';
import { gifInfo, loopToVideo } from '../scripts/xiaolan/loop.mjs';

const art = {
  title: '测试', format: 'mp4', seconds: 2, background: '#f8a09a #195c85', effect: 'stars',
  layers: [{ motion: 'bounce', art: '<circle cx="480" cy="350" r="70" fill="#ffcb4b"/>' }],
};
const signal = () => AbortSignal.timeout(15000);
const encoder = process.env.XIAOLAN_FFMPEG || 'ffmpeg';
const videoSupported = hasEncoder(encoder);
const frame = '21f904000a0000002c0000000002000200000202845100';
const gif = n => Buffer.from('47494638396102000200800000ff0000ffffff' + frame.repeat(n) + '3b', 'hex');
const baseMessage = { id: 'original', role: 'user', text: '一颗星星', media: [] };

function fakeAgent(t, perform) {
  const emitted = [], saved = [], threads = [], calls = [];
  const backend = {
    epoch: 1,
    async ready() {},
    async startThread(opts) { threads.push(opts); return 'thread-' + threads.length; },
    async run(threadId, input, callbacks) {
      calls.push({ threadId, input });
      await perform({ threadId, input, ...callbacks });
    },
    release() {}, close() {},
  };
  const agent = new HomeAgent({ mode: 'chatgpt', ffmpeg: encoder }, backend);
  t.after(() => agent.close());
  const run = (messages = [baseMessage]) => agent.run({
    id: 'first', messages, signal: signal(),
    emit: (event, data) => emitted.push([event, data]),
    save: async (bytes, kind) => saved.push({ bytes, kind }),
    load: async () => ({ mime: 'image/png', bytes: Buffer.from('pixels') }),
  });
  return { agent, backend, emitted, threads, calls, saved, run };
}

test('重连恢复最近对话、图片和补充，保留三项创作工具，不把进度写入最终回复', async t => {
  const f = fakeAgent(t, async ({ onEvent }) => {
    onEvent('item/started', { item: { id: 'a', type: 'agentMessage', phase: 'commentary' } });
    onEvent('item/agentMessage/delta', { delta: '准备工作', itemId: 'a' });
    onEvent('item/completed', { item: { id: 'b', type: 'agentMessage', phase: 'final_answer', text: '完成' } });
  });
  const logs = [
    { ...baseMessage, additions: [{text:'淡绿色'}] },
    { role: 'assistant', text: '已画', media: [{title:'小船', mime:'image/png'}] },
    baseMessage,
  ];
  await f.run(logs);
  assert.deepEqual(f.threads[0].tools.map(x => x.name), ['draw_image', 'animate_image', 'render_art']);
  assert.ok(f.calls[0].input.some(m => m.type === 'image'));
  assert.match(f.calls[0].input[0].text, /淡绿色/);
  assert.deepEqual(f.emitted.filter(([type]) => type === 'delta'), [['delta', '完成']]);
  await f.run([baseMessage]);
  assert.equal(f.threads.length, 1);
  f.backend.epoch++;
  await f.run(logs);
  assert.equal(f.threads.length, 2);
  assert.match(f.calls[2].input[0].text, /小船/);
});

test('内置图片工具仅收到描述和选中的参考图，同轮重复调用只存一次', async t => {
  const f = fakeAgent(t, async ({ tool, onEvent, input }) => {
    if (tool) {
      const draw = () => tool('draw_image', { prompt: '把帆改成蓝色', use_reference: true });
      await Promise.all([draw(), draw()]);
      await draw();
    } else {
      assert.ok(input[1].url.startsWith('data:image/png;base64,'));
      onEvent('item/completed', { item: { type: 'imageGeneration', result: Buffer.alloc(128).toString('base64') } });
    }
  });
  await f.run([{...baseMessage, media: [{ mime: 'image/png' }] }]);
  assert.equal(f.calls.length, 2);
  assert.equal(f.saved.length, 1);
  assert.equal(f.saved[0].kind, 'image');
  assert.equal(f.threads[1].nativeImage, true);
});

test('额度不足准确告知，不用文字冒充改图，也不绕过拒绝调用别的工具', async t => {
  const f = fakeAgent(t, async ({ tool, onEvent }) => {
    if (tool) {
      const result = await tool('draw_image', { prompt: '改色', use_reference: true });
      assert.match(result, /额度不足/);
      await tool('render_art', { ...art, format:'png' });
    } else onEvent('item/completed', { item: { type:'imageGeneration', failure: { type:'usageLimitExceeded' } } });
  });
  await assert.rejects(f.run(), /image_quota/);
  assert.equal(f.saved.length, 0);
  assert.match(userError(Error('image_quota')), /绘图额度/);
  assert.doesNotMatch(userError(Error('private details from model')), /private/);
});

test('授权路径用项目密钥向固定 OpenAI 端点发图和改图，所需参数由请求体断言验证', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    return Response.json({ data: [{ b64_json: Buffer.from('generated').toString('base64') }] });
  });
  const config = { key: 'test-fake-key', imageModel:'gpt-image-2.6-sunburst' };
  assert.equal((await projectImage(config, '海洋', null, signal())).toString(), 'generated');
  await projectImage(config, '海浪', { bytes: Buffer.from('test'), mime:'image/webp' }, signal(), true);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/images/generations');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-fake-key');
  assert.equal(JSON.parse(calls[0].options.body).output_format, 'png');
  assert.equal(calls[1].url, 'https://api.openai.com/v1/images/edits');
  assert.equal(calls[1].options.body.get('image').type, 'image/webp');
  assert.equal(calls[1].options.body.get('output_format'), 'gif');
  assert.equal(calls[1].options.body.get('frame_count'), '16');
});

test('矢量画为真实 PNG，拒绝空白无动作影片、异常输入和已取消任务', async () => {
  const opts = { ffmpeg: encoder, signal:signal(), progress() {} };
  const png = await renderArt({ ...art, format: 'png' }, opts);
  assert.equal(png.subarray(1,4).toString('ascii'), 'PNG');
  assert.equal(png.readUInt32BE(16), 960);
  await assert.rejects(renderArt({ ...art, layers:[{...art.layers[0], motion:'still'}] }, opts), /invalid_art/);
  await assert.rejects(renderArt({ ...art, layers:[{art:'<image/>',motion:'float'}] },opts), /invalid_art/);
  await assert.rejects(renderArt(art, { ...opts, signal:AbortSignal.abort(Error('cancel')) }),/cancel/);
  await assert.rejects(renderArt(art, { ...opts, ffmpeg:null }),/no_encoder/);
});

test('多帧 GIF 校验拒绝单帧、空值及截断内容', () => {
  assert.deepEqual(gifInfo(gif(2)), { width:2,height:2,seconds:0.2,frames:2 });
  assert.throws(() => gifInfo(gif(1)), /invalid_animation/);
  assert.throws(() => gifInfo(gif(2).subarray(0,-1)), /invalid_animation/);
  assert.throws(() => gifInfo(Buffer.alloc(0)), /invalid_animation/);
});

test('实际编码 H.264 短片并解码首尾图像，运动画面持续变化', { skip: !videoSupported }, async () => {
  const output = await renderArt(art, { signal:signal(), progress() {}, ffmpeg:encoder });
  assert.equal(output.subarray(4,8).toString(), 'ftyp');
  const probe = spawnSync(encoder, ['-v','error','-i','pipe:0','-vf','fps=6,scale=48:27','-f','framemd5','pipe:1'],
    { input:output, encoding:'utf8', windowsHide:true });
  assert.equal(probe.status, 0);
  const unique = new Set(probe.stdout.split('\n').filter(line=>line.startsWith('0,')).map(line=>line.split(',').at(-1)));
  assert.ok(unique.size >= 5);
  const loop = await loopToVideo(gif(4), encoder, 2, signal());
  assert.equal(loop.bytes.subarray(4,8).toString(),'ftyp');
});

test('Codex 暂时断线允许上游恢复，终止错误不必等到五分钟超时', async () => {
  const bridge = new CodexClient({});
  bridge.rpc = async () => ({ turn: { id: 'test' } });
  const job = bridge.run('thread', [], { signal: signal(), onEvent() {} });
  bridge.receive({ method:'error', params:{threadId:'thread',willRetry:true,error:{message:'recovering'}} });
  assert.equal(bridge.threads.size, 1);
  bridge.receive({ method:'error', params:{threadId:'thread',willRetry:false,error:{message:'quota'}} });
  await assert.rejects(job, /quota/);
  assert.equal(bridge.threads.size, 0);
  bridge.close();
});

test('工具回复早于 turn/start 响应仍能完成，进程断开时所有等待方均可退出', async () => {
  const bridge = new CodexClient({});
  const gate = Promise.withResolvers();
  bridge.rpc = () => gate.promise;
  const job = bridge.run('thread', [], { signal: signal(), onEvent() {} });
  bridge.receive({ method:'turn/started', params: { threadId:'thread',turn:{id:'turn_1'} } });
  bridge.receive({ method:'turn/completed', params:{ threadId:'thread',turn:{ id:'turn_1',status:'completed' } } });
  await job;
  gate.resolve({ turn:{id:'turn_1'} });
  const pending = bridge.run('thread',[],{ signal:signal(), onEvent() {} });
  bridge.close();
  await assert.rejects(pending,/disconnected/);
  assert.equal(bridge.threads.size, 0);
});

test('三档权限落实到线程和本轮，继承原生指令并附加动态工具', async () => {
  for (const [permission, sandbox, type, approvalPolicy, approvalsReviewer] of [
    ['ask','workspace-write','workspaceWrite','on-request','user'],
    ['approve','workspace-write','workspaceWrite','on-request','auto_review'],
    ['full','danger-full-access','dangerFullAccess','never','user'],
  ]) {
    const calls = [];
    const cli = new CodexClient({permission,model:'gpt-6.3-astra',reasoning:'max'});
    cli.ready = async () => {};
    cli.rpc = async (method, params) => {
      calls.push(params);
      if (method === 'thread/start') return { thread:{id:'thread',ephemeral:true}, model:'gpt-6.3-astra',
        sandbox:{type}, approvalPolicy, approvalsReviewer, reasoningEffort:'max' };
      return {turn:{id:'turn'}};
    };
    const dynamicTools = [{type:'function',name:'render_art'}];
    const threadId = await cli.startThread({instructions:'小蓝',tools:dynamicTools,cwd:process.cwd()});
    const job = cli.run(threadId, [], {signal:signal(),cwd:process.cwd(),onEvent() {}});
    cli.receive({method:'turn/completed',params:{threadId,turn:{id:'turn',status:'completed'}}});
    await job;
    const [thread,turn] = calls;
    assert.equal(thread.sandbox,sandbox);
    assert.equal(thread.baseInstructions,undefined);
    assert.equal(thread.isolatedDynamicTools,undefined);
    assert.equal(thread.environments,undefined);
    assert.deepEqual(thread.dynamicTools,dynamicTools);
    assert.equal(turn.sandboxPolicy.type,type);
    assert.equal(turn.effort,'max');
    for (const req of calls) {
      assert.equal(req.approvalsReviewer,approvalsReviewer);
      assert.equal(req.approvalPolicy,approvalPolicy);
    }
    if (permission !== 'full') {
      assert.equal(turn.sandboxPolicy.networkAccess,false);
      assert.deepEqual(turn.sandboxPolicy.writableRoots,[process.cwd()]);
    }
  }
});

test('绘图、文件、日常、混合任务在同一线程处理，切权限释放旧线程', async t => {
  const f = fakeAgent(t, async ({onApproval,onEvent}) => {
    assert.equal(await onApproval?.({kind:'item/commandExecution/requestApproval',params:{}}), 'decline');
    onEvent('item/completed',{item:{type:'agentMessage',phase:'commentary',text:'正在设计'}});
    onEvent('item/completed',{item:{type:'fileChange',status:'completed',changes:[{path:'outputs/a.html'}]}});
  });
  const released = [];
  f.backend.release = id => released.push(id);
  for (const [text,permission] of [['帮我画一张插画','approve'],['你好','approve'],['做一段 GIF 再写入 HTML 网页','approve'],['看文件','ask']]) {
    await f.agent.run({id:'A',messages:[{...baseMessage,text}],signal:signal(),emit:(k,v) => f.emitted.push([k,v]),
      permission,onApproval:()=>'decline'});
  }
  assert.deepEqual(f.calls.map(c=>c.threadId),['thread-1','thread-1','thread-1','thread-2']);
  assert.deepEqual(released,['thread-1']);
  assert.equal(f.emitted.filter(([k]) => k === 'progress').length,8);
  assert.equal(f.emitted.filter(([k]) => k === 'delta').length,0);
  assert.ok(f.threads.every(x=>x.tools.some(t=>t.name==='render_art')));
  assert.doesNotMatch(f.threads[0].instructions,/960×540|最精简|6–12 层/);
});

test('协议字段不符时显式报错，不能把降级模型或错误权限显示成已就绪', async () => {
  const cli = new CodexClient({model:'gpt-6.3-astra',reasoning:'max',permission:'ask'});
  cli.ready = async () => {};
  const result = { thread:{id:'thread'}, model:'gpt-6.3-astra', reasoningEffort:'max',
    sandbox:{type:'dangerFullAccess'}, approvalPolicy:'never', approvalsReviewer:'user' };
  cli.rpc = async () => result;
  await assert.rejects(cli.startThread({}),/permission_mismatch/);
  result.reasoningEffort = 'low';
  await assert.rejects(cli.startThread({}),/model_mismatch/);
  await assert.rejects(cli.startThread({permission:'unknown'}),/invalid_permission/);
});

test('命令、文件、附加权限、表单和问题按协议回复，过期请求不能批准', async () => {
  const cli = new CodexClient({});
  cli.child = { stdin:{end(){}}, exitCode:0 };
  const sent = [];
  cli.send = v => sent.push(v);
  cli.rpc = async () => ({turn:{id:'now'}});
  const job = cli.run('T',[],{signal:signal(),onEvent(){},
    onApproval:()=>({decision:'accept',answers:['青蓝']})});
  await Promise.resolve();
  const request = (method,id,params={}) => cli.receive({method,id,params:{threadId:'T',turnId:'now',...params}});
  request('item/commandExecution/requestApproval',1);
  request('item/fileChange/requestApproval',2);
  request('item/permissions/requestApproval',3,{permissions:{network:{enabled:true}}});
  request('item/tool/requestUserInput',4,{questions:[{id:'color'}]});
  request('item/commandExecution/requestApproval',5,{turnId:'old'});
  request('mcpServer/elicitation/request',6,{mode:'form',requestedSchema:{properties:{color:{type:'string'}}}});
  await new Promise(resolve => setImmediate(resolve));
  const get = id => sent.find(x=>x.id===id).result;
  assert.equal(get(1).decision,'accept');
  assert.equal(get(2).decision,'accept');
  assert.deepEqual(get(3),{permissions:{network:{enabled:true}},scope:'turn'});
  assert.deepEqual(get(4).answers.color.answers,['青蓝']);
  assert.equal(get(5).decision,'decline');
  assert.deepEqual(get(6),{action:'accept',content:{color:'青蓝'}});
  cli.receive({method:'turn/completed',params:{threadId:'T',turn:{id:'now',status:'completed'}}});
  await job;
  cli.close();
});

test('空闲回收不能终止长任务，结束后才开始计算闲置时长', async t => {
  const f = fakeAgent(t, async () => {
    f.agent.releaseIdle(Date.now() + 25 * 60 * 1000);
    assert.equal(f.agent.live.size,1);
  });
  await f.run();
  f.agent.releaseIdle(Date.now() + 19 * 60 * 1000);
  assert.equal(f.agent.live.size,1);
  f.agent.releaseIdle(Date.now() + 21 * 60 * 1000);
  assert.equal(f.agent.live.size,0);
});

test('区分 Codex 工作区余额、模型限流、连接中断，隐藏上游原始错误', () => {
  assert.match(userError(Error('Your workspace is out of credits. Add credits to continue.')),/工作区额度不足/);
  assert.match(userError(Error('429 Too many requests')),/过于频繁/);
  assert.match(userError(Error('disconnected')),/连接中断/);
  assert.doesNotMatch(userError(Error('out of credits. personal-id-123')),/personal-id/);
});
