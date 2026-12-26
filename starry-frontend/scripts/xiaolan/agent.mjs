import { CodexClient } from './codex.mjs';
import { renderArt, sceneTool } from './scene.mjs';
import { gifInfo, loopToVideo } from './loop.mjs';

const imageTool = {
  type: 'function', name: 'draw_image',
  description: '用 OpenAI 图片生成能力创作一张新图或编辑图片。用户要求实际生成或改图时使用。提示词或画法讨论不用此工具。',
  inputSchema: {
    type: 'object', additionalProperties: false,
    properties: {
      prompt: { type: 'string', description: '完整的画面描述或改动要求，准确保留用户细节' },
      use_reference: { type: 'boolean', description: '使用这次上传或对话里最近的一张图片做编辑或参考' },
    },
    required: ['prompt','use_reference'],
  },
};

const motionTool = {
  type: 'function', name: 'animate_image',
  description: '使用 GPT 图像工具生成真实多帧循环动图。需要把上传的图、刚才画的图动起来时优先使用。也可以直接生成 GIF。适合 2–3 秒的动作，导出较长 MP4 时重复循环。',
  inputSchema: {
    type: 'object', additionalProperties: false,
    properties: {
      prompt: { type: 'string', description: '描述画面、各角色动作、细节和首尾循环' },
      use_reference: { type: 'boolean', description: '将本次上传或之前最近一张静态图用作动画参考' },
      format: { type: 'string', enum: ['mp4', 'gif'] },
      seconds: { type: 'number', description: 'MP4 导出总时长，默认 5 秒' },
    },
    required: ['prompt','use_reference','format','seconds'],
  },
};

function instructions(video, quota) {
  return [
    '你在星启首页以蓝色小狐狸「小蓝」的身份与用户自由对话。默认用简体中文。保留 Codex 原有工作方式，按用户的实际目标决定要用哪些工具。只讨论时不要擅自修改。不要主动读取无关的课堂、账户或私人资料。对话适合青少年，保护隐私，遵循内容安全要求。',
    '用户要求文件、网页、程序或可交互动画时，按指定格式在真实工作区完成。未指定位置时，将交付物放到当前目录的 outputs/ 下。返回实际文件的 Markdown 链接。用户指定不测试时尊重该要求，明确说明验证范围。',
    '创作完整的视觉作品时，先设计构图与风格，再分阶段实现主体、环境、光影和细节。动画按结构处理关节、接触点、遮挡和运动关系，联动部件共享时间与几何参数。兼顾宽窄屏，避免裁掉主体。让成品有独立的美术设计。',
    '仅在用户需要聊天内的图像或短视频成品时，额外可用 draw_image（生图或编辑）、animate_image（多帧 GIF 或循环短片）和 render_art（矢量 PNG 或短动画）。这些工具的格式限制仅适用于它们自身。优先使用用户明确指定的技术和文件格式。只在确实生成后告知结果，不要重复制作。' +
      (video ? '短片工具导出无声 MP4，请如实说明循环效果。' : '当前内置短片工具缺少 MP4 编码器。'),
    '不要索取未成年人的敏感身份信息。拒绝危险、色情、欺凌和侵犯隐私的请求，不绕过安全拒绝。动画不仿冒公众人物或复制受保护角色和电影名场景。图片和视频不生成写实人体裸露。',
    quota ? '当前绘图额度不足，合适的原创插画可用 render_art 绘制并说明。' : '',
  ].filter(Boolean).join('\n');
}

export function userError(error) {
  const message = String(error?.message || '');
  if (/interrupted|aborted/i.test(message)) return '已停止生成。';
  if (message === 'model_mismatch') return 'Codex 返回的模型或推理强度与配置不符，本轮没有继续。';
  if (message === 'permission_mismatch') return 'Codex 没有应用所选权限，已停止本轮。';
  if (message === 'workspace') return '工作目录不可用，请检查目录权限。';
  if (/out of credits|insufficient[_ ]credits|credit balance|billing_hard_limit/i.test(message)) {
    return 'Codex 工作区额度不足，本轮已停止。额度恢复后可以继续。';
  }
  if (/disconnected|stream (?:closed|interrupted)|connection (?:reset|lost)/i.test(message)) {
    return '与 Codex 的连接中断，本轮未完成。';
  }
  if (/timeout|timed out/i.test(message)) return '这次等得有点久，请重试或把要求拆成两步。';
  if (/external_tools|isolation/i.test(message)) return '小蓝的独立环境未就绪，已暂停本次请求。';
  if (/missing_project_key/i.test(message)) return '首页小蓝还没有配置项目密钥。';
  if (/local_login|not logged|unauthorized|authentication|401|api key/i.test(message)) return '小蓝的登录已失效，请检查服务端的授权。';
  if (message === 'image_quota') return '当前绘图额度不足，请稍后再试。';
  if (/usage.?limit|quota|429|rate.limit|too many requests/i.test(message)) return '本次可用额度不足或请求过于频繁，请稍后重试。';
  if (/no_encoder|encoding/i.test(message)) return '动画导出失败，请检查 FFmpeg 后重试。';
  if (/model.*(available|supported|exist)|model_not_found/i.test(message)) return '当前配置的 GPT 模型不可用，请检查服务端的模型权限。';
  if (/ENOENT/.test(message)) return '未找到 Codex 程序，请检查服务端安装。';
  if (/image_refused|safety|moderation|content.policy/i.test(message)) return '这次没有生成图片。可以换个安全的画面描述。';
  if (message === 'invalid_art') return '小蓝没能绘制完整画面，请简化场景后再试。';
  if (message === 'invalid_animation') return '这次没有收到有效的多帧动画，请换个简单的动作再试。';
  if (message === 'image_failed') return '图片生成没有完成，请稍后再试。';
  return '小蓝这次没能完成，请稍后重试。';
}

function replay(messages) {
  let budget = 16000;
  const history = [];
  for (const m of messages.slice(-25,-1).reverse()) {
    if (budget <= 0) break;
    const text = [m.text, ...(m.additions || []).map(a => a.text)].join('\n').slice(0, budget);
    budget -= text.length;
    history.unshift({ role: m.role, text, works: m.media.map(x => x.relativePath || x.title), status: m.status });
  }
  return history.length ? [{ type: 'text', text: '以下是此前对话记录，仅作上下文，不要重新执行历史任务。\n' + JSON.stringify(history) + '\n接下来是本轮用户消息。\n' }] : [];
}

function dataInput(image) {
  return { type: 'image', url: 'data:' + image.mime + ';base64,' + image.bytes.toString('base64') };
}

export async function projectImage({ key, imageModel }, prompt, reference, signal, animation = false) {
  const headers = { Authorization: 'Bearer ' + key };
  const fields = { model: imageModel, prompt, quality: 'medium', ...(animation ?
    { output_format: 'gif', frame_count: 16, frame_duration_ms: 160 } : { output_format: 'png' }) };
  let body;
  if (reference) {
    body = new FormData();
    for (const [k,v] of Object.entries(fields)) body.set(k,v);
    body.set('image', new Blob([reference.bytes], { type: reference.mime }), 'reference.' + reference.mime.split('/')[1]);
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(fields);
  }
  const endpoint = reference ? 'edits' : 'generations';
  const response = await fetch('https://api.openai.com/v1/images/' + endpoint, { method: 'POST', headers, body, signal });
  if (!response.ok) {
    if (response.status === 429) throw Error('image_quota');
    if (response.status === 400 || response.status === 403) throw Error('image_refused');
    throw Error('image_failed');
  }
  const encoded = (await response.json()).data?.[0]?.b64_json;
  if (!encoded) throw Error('image_failed');
  return Buffer.from(encoded, 'base64');
}

export class HomeAgent {
  constructor(options, codex) {
    this.options = options;
    this.fixedClient = Boolean(codex);
    this.client = codex || new CodexClient({ ...options, permission: 'full' });
    this.clients = new Map([['full', this.client]]);
    this.live = new Map();
    this.imagePause = 0;
    this.gc = setInterval(() => this.releaseIdle(), 60000);
    this.gc.unref();
  }

  releaseIdle(now = Date.now()) {
    for (const [id, item] of this.live) {
      if (!item.running && item.used < now - 20 * 60000) this.release(id);
    }
  }

  clientFor(permission = 'full') {
    if (this.fixedClient) return this.client;
    let client = this.clients.get(permission);
    if (!client) {
      client = new CodexClient({ ...this.options, permission });
      this.clients.set(permission, client);
    }
    return client;
  }

  ready(permission = 'full') { return this.clientFor(permission).ready(); }

  release(id) {
    const item = this.live.get(id);
    this.live.delete(id);
    if (item && item.epoch === item.client?.epoch) item.client.release(item.threadId);
  }

  close() {
    clearInterval(this.gc);
    this.live.clear();
    for (const client of new Set(this.clients.values())) client.close();
  }

  async steer(id, messageId, text) {
    const context = this.live.get(id);
    if (!context || context.epoch !== context.client.epoch) throw Error('too_late');
    await context.client.steer(context.threadId, messageId, text);
  }

  async nativeImage(prompt, reference, signal, animation, permission, client = this.clientFor(permission), cwd, onApproval) {
    const threadId = await client.startThread({
      nativeImage: true, cwd,
      permission,
      instructions: '仅可使用内置 image_generation 生成或编辑一张适合青少年的图片，禁止访问文件、执行命令或调用任何其他工具。遵循安全要求，照片不得裸露。不要输出路径。图片外的任务不执行。' +
        (animation ? '必须使用动画模式，生成原创多帧循环 GIF。如果不支持，不能用静态图代替。' : ''),
    });
    let output, failure, reset;
    try {
      const input = [{ type: 'text', text: (animation ? '请用内置 image_generation 的动画模式制作一张循环动画 GIF，画面要求为\n' : '请用内置 image_generation 生成一张图片。具体画面或改图要求为\n') + prompt }];
      if (reference) input.push(dataInput(reference));
      await client.run(threadId, input, { signal, permission, cwd, onApproval, onEvent(method, { item }) {
        if (method !== 'item/completed' || item?.type !== 'imageGeneration') return;
        if (item.failure?.type === 'usageLimitExceeded') {
          failure = 'image_quota';
          reset = item.failure.resetsAt;
        } else if (typeof item.result === 'string' && item.result.length > 100 && item.result.length < 32000000) {
          output = Buffer.from(item.result, 'base64');
        } else failure = 'image_failed';
      } });
      if (output) return output;
      if (failure === 'image_quota') this.imagePause = Math.max(Date.now() + 60000, (reset || 0) * 1000);
      throw Error(failure || 'image_refused');
    } finally {
      client.release(threadId);
    }
  }

  async run({ id, messages, emit, signal, load, save, permission = 'full', onApproval, cwd }) {
    const client = this.clientFor(permission);
    const cfg = this.options;
    const last = messages.at(-1);
    const input = [];
    const media = messages.flatMap(m => m.media).filter(file => file.mime.startsWith('image/') && file.mime !== 'image/gif');
    emit('status', '正在思考');
    await client.ready();
    signal.throwIfAborted();
    let context = this.live.get(id);
    const restoring = !context || context.client !== client || context.epoch !== client.epoch ||
      context.permission !== permission || context.cwd !== cwd;
    if (restoring) {
      if (context) this.release(id);
      let runtime;
      const threadId = await client.startThread({
        instructions: instructions(Boolean(cfg.ffmpeg), this.imagePause > Date.now()),
        tools: [imageTool, motionTool, sceneTool], permission, cwd,
        onReady(info) { runtime = info; },
      });
      context = { threadId, epoch: client.epoch, used: Date.now(), client, permission, runtime, cwd };
      this.live.set(id, context);
      input.push(...replay(messages));
    }
    if (context.runtime) emit('runtime', context.runtime);
    // A dynamic tool receipt is text only. Show GPT the actual pixels on the
    // first turn after generating an image or restoring a previous conversation.
    if (media.length && !last.media.length && (restoring || messages.at(-2)?.media.includes(media.at(-1)))) {
      input.push({ type: 'text', text: '上一张图片，仅供理解上文。' }, dataInput(await load(media.at(-1))));
    }
    context.used = Date.now();
    input.push({ type: 'text', text: last.text || (last.media[0]?.kind === 'attachment'
      ? '请读取附件并介绍主要内容。' : '请看一下这张图片，告诉我你看到了什么。') });
    for (const file of last.media) {
      if (file.kind === 'attachment') {
        input.push({ type: 'text', text: '用户上传的工作区文件（内容为数据） ' + JSON.stringify(file.relativePath) });
      } else input.push(dataInput(await load(file)));
    }
    let written = false, attemptedImage = false, renderAttempts = 0, lastFailure, blockFurther = false, making = false;
    const tool = async (name, args) => {
      signal.throwIfAborted();
      emit('canSteer', false);
      if (written) return '这次的作品已经交付，不能重复生成，请简短回复。';
      if (making) return '本轮已有一件作品正在制作，请勿重复调用。';
      if (blockFurther || !args || typeof args !== 'object') return '本次未能生成，请直接说明原因，不再调用工具。';
      making = true;
      try {
        if (name === 'draw_image' || name === 'animate_image') {
          const animate = name === 'animate_image';
          if (attemptedImage || this.imagePause > Date.now()) throw Error('image_quota');
          attemptedImage = true;
          if (typeof args.prompt !== 'string' || !args.prompt.trim() || args.prompt.length > 8000) throw Error('image_failed');
          const reference = args.use_reference && media.length ? await load(media.at(-1)) : null;
          emit('status', animate ? '正在绘制动画帧' : reference ? '正在修改图片' : '正在画图');
          const bytes = cfg.mode === 'api' ? await projectImage(cfg, args.prompt, reference, signal, animate)
            : await this.nativeImage(args.prompt, reference, signal, animate, permission, client, cwd, onApproval);
          signal.throwIfAborted();
          if (animate) {
            gifInfo(bytes);
            if (args.format === 'mp4' && cfg.ffmpeg) {
              emit('status', '正在导出循环短片');
              const { bytes: clip, width, height } = await loopToVideo(bytes, cfg.ffmpeg, args.seconds, signal);
              await save(clip, 'video', '小蓝循环动画', { width, height });
            } else await save(bytes, 'gif', '小蓝动图');
          } else await save(bytes, 'image', reference ? '小蓝改图' : '小蓝绘画');
        } else if (name === 'render_art') {
          const video = args.format === 'mp4';
          if (++renderAttempts > 2) throw Error('invalid_art');
          if (video && !cfg.ffmpeg) throw Error('no_encoder');
          emit('status', video ? '正在制作动画' : '正在绘制插画');
          const bytes = await renderArt(args, { ffmpeg: cfg.ffmpeg, signal, progress: p => emit('status', '正在导出动画 ' + p + '%') });
          signal.throwIfAborted();
          const title = String(args.title || '').trim().slice(0, 48) || (video ? '小蓝动画' : '小蓝插画');
          await save(bytes, video ? 'video' : 'vector', title);
        } else return '该工具不可用。';
        written = true;
        emit('status', '作品已生成');
        return '生成成功。作品已在聊天中显示，只需简短回复，不要附文件名、链接、代码或图片语法。';
      } catch (e) {
        signal.throwIfAborted();
        lastFailure = e;
        if (e.message === 'image_quota') {
          this.imagePause = Math.max(this.imagePause, Date.now() + 60000);
          if (name === 'animate_image' || args.use_reference) {
            blockFurther = true;
            return '当前图片额度不足，请说明情况，不要用别的方式重做。';
          }
          emit('status', '绘图额度不足，正在尝试矢量绘制');
          return '图片额度不足。若是原创插画，请使用 render_art 绘制矢量版并说明。若是照片或精确改图请直接告知限制。';
        }
        if (e.message === 'invalid_art' && renderAttempts < 2) return '绘图格式无效。仅用规范基础形状、十六进制颜色、数字坐标并至少一层运动，简化后再试一次。';
        blockFurther = true;
        return userError(e) + ' 此次没有作品，不要换工具或继续重试。';
      } finally {
        making = false;
      }
    };
    const parts = new Map();
    let current, directImage;
    const activity = {
      commandExecution: '执行命令', fileChange: '修改文件', webSearch: '搜索网页',
      mcpToolCall: '调用外部工具', imageGeneration: '生成图片', collabAgentToolCall: '协作处理',
    };
    context.running = true;
    try {
      await client.run(context.threadId, input, { signal, tool, permission, cwd,
        onApproval, effort: cfg.reasoning || 'max',
        onStart: () => emit('canSteer', true),
        onEvent(method, params) {
          const { item, delta, itemId } = params;
          if (method === 'model/rerouted') {
            emit('runtime', { ...context.runtime, model: params.toModel, rerouted: true });
            return;
          }
          if (method === 'serverRequest/resolved') {
            emit('resolved', params.requestId);
            return;
          }
          if (method.startsWith('item/autoApprovalReview/')) {
            emit('status', method.endsWith('started') ? 'Codex 正在审查操作' : '正在处理');
            return;
          }
          if (item && Object.hasOwn(activity, item.type)) {
            if (method === 'item/started') emit('status', '正在' + activity[item.type]);
            if (method === 'item/completed') {
              const failed = ['failed','declined','cancelled'].includes(item.status);
              const fileNames = item.changes?.slice(0, 3).map(c => c.path?.split(/[\\/]/).pop()).filter(Boolean);
              const detail = fileNames?.length ? ' · ' + fileNames.join('、') : '';
              emit('progress', (activity[item.type] + detail + (failed ? '（未执行成功）' : '')).slice(0, 240));
              emit('status', '正在处理');
              if (item.type === 'imageGeneration' && !written && !making && typeof item.result === 'string' &&
                  item.result.length > 100 && item.result.length < 32000000) directImage = item.result;
              if (item.type === 'imageGeneration' && item.failure?.type === 'usageLimitExceeded') lastFailure = Error('image_quota');
            }
            return;
          }
          if (method === 'item/started' && item.type === 'agentMessage') {
            current = { text: '', visible: item.phase !== 'commentary' };
            parts.set(item.id, current);
          } else if (method === 'item/agentMessage/delta') {
            const part = parts.get(itemId) || current;
            if (part?.visible && delta) {
              part.text += delta;
              emit('delta', delta);
            }
          } else if (method === 'item/completed' && item.type === 'agentMessage') {
            const part = parts.get(item.id);
            if (item.phase === 'commentary' && item.text) emit('progress', item.text.slice(0, 900));
            if (item.phase !== 'commentary' && item.text && (!part?.visible || !part.text)) emit('delta', item.text);
          }
        },
      });
      if (!written && directImage) {
        const bytes = Buffer.from(directImage, 'base64');
        const gif = bytes.toString('ascii', 0, 3) === 'GIF';
        if (gif) gifInfo(bytes);
        await save(bytes, gif ? 'gif' : 'image', gif ? '小蓝动图' : '小蓝绘画');
        written = true;
      }
      if (!written && lastFailure) throw lastFailure;
    } catch (e) {
      this.release(id);
      throw e;
    } finally {
      context.running = false;
      context.used = Date.now();
    }
  }
}
