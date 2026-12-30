import { decodeDocument, placeUpload, undoUpload, validName } from './workspace.mjs';
import { normalizeUpload, Problem } from './storage.mjs';

const limit = 8 * 1024 * 1024;
const invalid = () => new Problem(400, '请上传受支持的文件或选择当前对话中的附件。');
const imageExt = /\.(?:jpe?g|png|webp)$/i;
function imageCopyName(title, mime) {
  const suffix = mime === 'image/png' ? '.png' : mime === 'image/jpeg' ? '.jpg' : '.webp';
  const name = title.replace(imageExt, '') + suffix;
  return validName(name) ? name : 'image' + suffix;
}

// Validate the whole batch before creating anything. Each reused document is
// placed from the saved immutable version, never from a browser-supplied path.
export async function prepareAttachments(chats, chat, cwd, attachments) {
  const staged = [], reused = new Set();
  let total = 0, previous;
  for (const input of attachments) {
    if (!input || typeof input !== 'object' || input.imageName !== undefined &&
        (input.filename !== undefined || input.mediaName !== undefined || typeof input.imageName !== 'string')) throw invalid();
    let bytes, original, title, image = false;
    if (input.mediaName !== undefined) {
      // Most turns don't reuse a file. For a batch, index the saved versions
      // once and keep the original entry even if a file was reused earlier.
      if (!previous) {
        previous = new Map();
        for (const message of chat.messages) for (const file of message.media) {
          if (!previous.has(file.name)) previous.set(file.name, file);
        }
      }
      original = previous.get(input.mediaName);
      if (!original || reused.has(original.name) || original.draft || input.dataUrl !== undefined || input.filename !== undefined ||
          !['upload','image','vector','attachment','file'].includes(original.kind)) throw invalid();
      reused.add(original.name);
      image = !['file','attachment'].includes(original.kind);
      title = original.title;
      if (original.size > limit - total) throw new Problem(400, '文件总大小不能超过 8 MB。');
      bytes = (await chats.load(chat.id, original)).bytes;
      total += bytes.length;
    } else if (input.filename !== undefined) {
      title = input.filename;
      try { bytes = decodeDocument(title, input.dataUrl); }
      catch { throw invalid(); }
      total += bytes.length;
    } else {
      image = true;
      title = validName(input.imageName) && imageExt.test(input.imageName) ? input.imageName : '上传的图片';
      bytes = await normalizeUpload(input.dataUrl);
      total += Buffer.byteLength(input.dataUrl.slice(input.dataUrl.indexOf(',') + 1), 'base64');
    }
    if (total > limit) throw new Problem(400, '文件总大小不能超过 8 MB。');
    staged.push({ bytes, image, original, title });
  }
  const files = [], created = [], paths = [];
  const rollback = () => Promise.allSettled([
    ...created.map(file => chats.discard(chat.id, file)), ...paths.map(name => undoUpload(cwd, name)),
  ]);
  try {
    for (const { bytes, image, original, title } of staged) {
      const kind = image ? 'upload' : 'attachment';
      // The model sees the same pixels as workspace tools. Never copy the
      // original browser payload or trust a stale, editable input directory.
      const filename = image ? imageCopyName(title, original?.mime) : title;
      const relativePath = await placeUpload(cwd, filename, bytes);
      paths.push(relativePath);
      if (original) files.push({ ...original, kind, relativePath, size: bytes.length });
      else {
        const file = await chats.save(chat.id, bytes, kind, title, { relativePath });
        created.push(file);
        files.push(file);
      }
    }
    return { files, rollback };
  } catch (error) {
    await rollback();
    throw error;
  }
}
