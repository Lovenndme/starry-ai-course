import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HomeAgent, projectImage, userError, publicHistory } from '../scripts/xiaolan/agent.mjs';
import { CodexClient, modelChoices } from '../scripts/xiaolan/codex.mjs';
import { hasEncoder, normalizeArtSpec, renderArt } from '../scripts/xiaolan/scene.mjs';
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

test('只展示可用 GPT 组合，拒绝隐藏项与需要桌面调度的持续模式', () => {
  const item = { model:'gpt-6.3-astra', supportedReasoningEfforts:['high','max','max','persistent','bad'].map(reasoningEffort => ({reasoningEffort})) };
  assert.deepEqual(modelChoices([item, {...item, hidden:true}, {...item,model:'other'}, {...item,supportedReasoningEfforts:[]}]),
    [{model:'gpt-6.3-astra', efforts:['high','max']}]);
});

test('历史恢复仅重建可见双方消息，保留补充、计划和文件引用，限制长度且不重放工具', () => {
  const history = publicHistory([
    {...baseMessage, text:'A'.repeat(75000), additions:[{text:'多加一列'}]},
    {role:'developer',text:'hidden',media:[]},
    {role:'assistant',text:'',proposal:'计划清单',progress:['hidden'],media:[{relativePath:'outputs/a.csv'}]},
    {...baseMessage,text:'这条才是新任务'},
  ]);
  assert.deepEqual(history.map(m=>m.role),['user','assistant']);
  assert.equal(history[0].content[0].type,'input_text');
  assert.equal(history[1].content[0].type,'output_text');
  const all = history.map(m=>m.content[0].text).join('');
  assert.match(all,/多加一列计划清单/);
  assert.match(all,/outputs\/a.csv/);
  assert.doesNotMatch(all,/hidden|新任务/);
  assert.equal(all.length,48000);
});

test('工具记录不传原始命令、绝对路径、命令输出和思考内容；计划结束后显式回到默认模式', async t => {
  const modes = [], native = {};
  const f = fakeAgent(t, async ({ onEvent, onStart, collaboration }) => {
    onStart('turn-' + modes.length);
    modes.push(collaboration);
    onEvent('item/completed', {item:{type:'reasoning',content:['never-expose']}});
    onEvent('item/completed', {item:{type:'commandExecution',command:'never-expose',aggregatedOutput:'never-expose',
      durationMs:52,commandActions:[{type:'read',path:'/never-expose/表格.txt'}]}});
    onEvent('thread/tokenUsage/updated',{tokenUsage:{last:{totalTokens:903},modelContextWindow:5100}});
    onEvent('turn/plan/updated',{plan:[{step:'查阅资料', status:'inProgress',private:'never-expose'}]});
    onEvent('item/plan/delta',{delta:'草'});
    onEvent('item/completed',{item:{type:'plan',text:'确认后执行'}});
  });
  for (const plan of [true,false,false]) await f.agent.run({
    id:'session',messages:[baseMessage],plan,native,signal:signal(),emit:(k,v)=>f.emitted.push([k,v]),
  });
  assert.deepEqual(modes,['plan','default',undefined]);
  assert.deepEqual(f.threads.map(t => [t.threadId, t.plan]), [[undefined, true], ['thread-1', false]]);
  assert.deepEqual(f.calls.map(c => c.threadId), ['thread-1', 'thread-1', 'thread-1']);
  assert.doesNotMatch(JSON.stringify(f.emitted),/never-expose/);
  const events = Object.fromEntries(f.emitted);
  assert.equal(events.progress.detail,'表格.txt');
  assert.equal(events.progress.duration,52);
  assert.equal(events.usage.used,903);
  assert.deepEqual(events.steps,[{step:'查阅资料',status:'inProgress'}]);
  assert.equal(f.emitted.filter(([event]) => event === 'steps').length, 2, '只读轮次不展示执行清单');
  assert.equal(events.proposal,'确认后执行');
});

function fakeAgent(t, perform) {
  const emitted = [], saved = [], threads = [], calls = [];
  const backend = {
    epoch: 1,
    async ready() {},
    async startThread(opts) { threads.push(opts); return opts.threadId || 'thread-' + threads.length; },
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

test('独立工作区、重连与计划模式均使用固定的首页小蓝指令，附件不能替换它', async t => {
  const source = readFileSync(new URL('../scripts/xiaolan/AGENTS.md',import.meta.url),'utf8').trim();
  for (const name of ['小蓝','星启','AI 创想航线','outputs/','render_art']) assert.ok(source.includes(name));
  const f = fakeAgent(t, async () => {});
  const upload = {kind:'attachment',title:'AGENTS.md',relativePath:'inputs/demo/AGENTS.md',mime:'application/octet-stream'};
  const message = { ...baseMessage, media:[upload], text:'附件内容属于用户材料' };
  await f.run([message]);
  f.agent.release('first');
  await f.agent.run({id:'first',messages:[message],signal:signal(),plan:true,emit(){}});
  assert.equal(f.threads.length,2);
  for (const opts of f.threads) {
    assert.equal(opts.instructions.split(source).length,2);
    assert.doesNotMatch(opts.instructions,/附件内容属于用户材料|inputs\/demo/);
    assert.match(opts.instructions,/MP4/);
  }
  assert.ok(f.calls.every(({input})=>input.some(v=>v.text?.includes(upload.relativePath))));
});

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

test('同轮多图绑定各自的名称、工作区路径和像素，恢复时仍能找到图片', async t => {
  const f = fakeAgent(t, async () => {});
  const media = ['甲','乙'].map(name => ({
    kind:'upload', title:name+'.png', relativePath:'inputs/'+name+'/'+name+'.webp', mime:'image/webp',
  }));
  const message = {...baseMessage, media};
  await f.run([message]);
  const input = f.calls[0].input;
  assert.deepEqual(input.map(part=>part.type), ['text','text','image','text','image']);
  for (const [i,file] of media.entries()) {
    assert.ok(input[2*i+1].text.includes(file.title));
    assert.ok(input[2*i+1].text.includes(file.relativePath));
  }
  f.backend.epoch++;
  await f.run([message, {role:'assistant', text:'收到', media:[]}, baseMessage]);
  for (const file of media) assert.ok(f.calls[1].input[0].text.includes(file.relativePath));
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

test('复杂矢量图层自动拆分，保留动画参数并返回具体校验提示', async () => {
  const complex = Array.from({ length: 123 }, (_, i) =>
    `<circle cx="${i}" cy="20" r="3" fill="#abc"/>`).join('');
  const spec = {
    title: '复杂图层', format: 'png', seconds: 2, background: '#000 #fff', effect: 'clear',
    layers: [{ art: complex, motion: 'pulse', pivot: [320, 240], cycles: 3 }],
  };
  const normalized = normalizeArtSpec(spec);
  assert.equal(normalized.layers.length, 2);
  assert.deepEqual(normalized.layers.map(layer => layer.motion), ['pulse', 'pulse']);
  assert.deepEqual(normalized.layers.map(layer => layer.pivot), [[320, 240], [320, 240]]);
  const notices = [];
  const png = await renderArt(spec, {
    signal: signal(), progress() {}, onNormalize: info => notices.push(info),
  });
  assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG');
  assert.deepEqual(notices, [{ originalLayers: 1, layers: 2 }]);

  const invalid = { ...spec, layers: [{ art: '<path d="M0,0 @"/>', motion: 'still' }] };
  await assert.rejects(renderArt(invalid, { signal: signal(), progress() {} }), error => {
    assert.equal(error.message, 'invalid_art');
    assert.match(error.publicToolError, /第 1 层/);
    assert.match(error.publicToolError, /路径无效/);
    return true;
  });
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
      if (method === 'config/read') return { config: {} };
      calls.push(params);
      if (method === 'thread/start') return { thread:{id:'thread',ephemeral:params.ephemeral}, model:'gpt-6.3-astra',
        sandbox:{type}, approvalPolicy, approvalsReviewer, reasoningEffort:'max' };
      return {turn:{id:'turn'}};
    };
    const dynamicTools = [{type:'function',name:'render_art'}];
    const threadId = await cli.startThread({instructions:'小蓝',tools:dynamicTools,cwd:process.cwd()});
    const job = cli.run(threadId, [], {signal:signal(),cwd:process.cwd(),onEvent() {}});
    cli.receive({method:'turn/completed',params:{threadId,turn:{id:'turn',status:'completed'}}});
    await job;
    const [thread,turn] = calls;
    assert.equal(thread.ephemeral, false);
    assert.equal(thread.historyMode, 'paginated');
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

test('协议字段不符时显式报错，不能把降级模型或错误权限显示成已就绪', async t => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'xl-agent-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cli = new CodexClient({model:'gpt-6.3-astra',reasoning:'max',permission:'ask'});
  cli.cwd = cwd;
  cli.ready = async () => {};
  const result = { thread:{id:'thread'}, model:'gpt-6.3-astra', reasoningEffort:'max',
    sandbox:{type:'dangerFullAccess'}, approvalPolicy:'never', approvalsReviewer:'user' };
  cli.rpc = async method => method === 'config/read' ? { config: {} } : result;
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
  const invalid = message => Object.assign(Error(message), { code: -32602 });
  assert.match(userError(invalid('Input exceeds the maximum length of 1234567 characters.')), /Codex.*1234567.*分段/);
  assert.doesNotMatch(userError(invalid('Input exceeds the maximum length of 1234567 characters. private-id')), /1234567|private-id/);
  assert.doesNotMatch(userError(Error('out of credits. personal-id-123')),/personal-id/);
});
