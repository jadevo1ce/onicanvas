import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const FEEDBACK_MESSAGE_MAX_LENGTH = 5_000;
export const FEEDBACK_IMAGE_MAX_COUNT = 3;
export const FEEDBACK_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const FEEDBACK_ARCHIVE_MAX_BYTES = 20 * 1024 * 1024;
export const FEEDBACK_BODY_MAX_BYTES = 40 * 1024 * 1024;

const IMAGE_TYPES = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
]);

export class FeedbackValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'FeedbackValidationError';
    this.status = status;
  }
}

const isRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

function limitedText(value, maxLength) {
  return typeof value === 'string' ? value.slice(0, maxLength) : undefined;
}

function hasExpectedImageSignature(buffer, mimeType) {
  if (mimeType === 'image/png') {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mimeType === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/gif') {
    const signature = buffer.subarray(0, 6).toString('ascii');
    return signature === 'GIF87a' || signature === 'GIF89a';
  }
  if (mimeType === 'image/webp') {
    return buffer.length >= 12
      && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
      && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function decodeImage(rawImage, index) {
  if (!isRecord(rawImage)) throw new FeedbackValidationError(`第 ${index + 1} 张图片数据无效`);
  const name = limitedText(rawImage.name, 160) || `image-${index + 1}`;
  const match = typeof rawImage.dataUrl === 'string'
    ? /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(rawImage.dataUrl)
    : null;
  if (!match) throw new FeedbackValidationError(`第 ${index + 1} 张图片格式不受支持`);

  const [, mimeType, encoded] = match;
  if (!IMAGE_TYPES.has(mimeType)) throw new FeedbackValidationError(`第 ${index + 1} 张图片格式不受支持`);
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length === 0 || bytes.length > FEEDBACK_IMAGE_MAX_BYTES) {
    throw new FeedbackValidationError(`每张图片不能超过 ${FEEDBACK_IMAGE_MAX_BYTES / 1024 / 1024} MB`);
  }
  if (!hasExpectedImageSignature(bytes, mimeType)) {
    throw new FeedbackValidationError(`第 ${index + 1} 张图片内容与格式不匹配`);
  }
  return { name, mimeType, extension: IMAGE_TYPES.get(mimeType), bytes };
}

function validateArchive(rawArchive) {
  if (rawArchive == null) return null;
  if (typeof rawArchive !== 'string') throw new FeedbackValidationError('画布存档格式无效');
  if (Buffer.byteLength(rawArchive, 'utf8') > FEEDBACK_ARCHIVE_MAX_BYTES) {
    throw new FeedbackValidationError(`画布存档不能超过 ${FEEDBACK_ARCHIVE_MAX_BYTES / 1024 / 1024} MB`);
  }
  let parsed;
  try {
    parsed = JSON.parse(rawArchive);
  } catch {
    throw new FeedbackValidationError('画布存档不是有效的 JSON');
  }
  if (!isRecord(parsed) || parsed.format !== 'oni-canvas' || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
    throw new FeedbackValidationError('画布存档不是有效的 ONI-Canvas 文件');
  }
  return rawArchive;
}

export function validateFeedbackPayload(payload) {
  if (!isRecord(payload)) throw new FeedbackValidationError('反馈内容无效');
  const message = typeof payload.message === 'string' ? payload.message.trim() : '';
  if (!message) throw new FeedbackValidationError('请填写问题描述');
  if (message.length > FEEDBACK_MESSAGE_MAX_LENGTH) {
    throw new FeedbackValidationError(`问题描述不能超过 ${FEEDBACK_MESSAGE_MAX_LENGTH} 个字符`);
  }

  const rawImages = payload.images == null ? [] : payload.images;
  if (!Array.isArray(rawImages)) throw new FeedbackValidationError('图片列表无效');
  if (rawImages.length > FEEDBACK_IMAGE_MAX_COUNT) {
    throw new FeedbackValidationError(`最多上传 ${FEEDBACK_IMAGE_MAX_COUNT} 张图片`);
  }

  const context = isRecord(payload.context) ? {
    page: limitedText(payload.context.page, 500),
    userAgent: limitedText(payload.context.userAgent, 500),
    viewport: limitedText(payload.context.viewport, 80),
    language: limitedText(payload.context.language, 40),
  } : {};

  return {
    message,
    images: rawImages.map(decodeImage),
    archive: validateArchive(payload.archive),
    context,
  };
}

function feedbackId(now) {
  const timestamp = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  return `${timestamp}-${randomUUID().slice(0, 8)}`;
}

export async function storeFeedback(rootDir, payload, now = new Date()) {
  const feedback = validateFeedbackPayload(payload);
  const id = feedbackId(now);
  const month = now.toISOString().slice(0, 7);
  const monthDir = path.resolve(rootDir, month);
  const finalDir = path.join(monthDir, id);
  const pendingDir = `${finalDir}.pending`;
  await mkdir(monthDir, { recursive: true });
  await mkdir(pendingDir);

  try {
    const imageFiles = [];
    for (let index = 0; index < feedback.images.length; index += 1) {
      const image = feedback.images[index];
      const filename = `image-${index + 1}.${image.extension}`;
      await writeFile(path.join(pendingDir, filename), image.bytes, { flag: 'wx' });
      imageFiles.push({ filename, originalName: image.name, mimeType: image.mimeType, bytes: image.bytes.length });
    }
    if (feedback.archive) {
      await writeFile(path.join(pendingDir, 'canvas.json'), feedback.archive, { encoding: 'utf8', flag: 'wx' });
    }

    const metadata = {
      id,
      submittedAt: now.toISOString(),
      message: feedback.message,
      images: imageFiles,
      canvasStored: Boolean(feedback.archive),
      context: feedback.context,
    };
    await writeFile(path.join(pendingDir, 'feedback.json'), `${JSON.stringify(metadata, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    await rename(pendingDir, finalDir);
    return metadata;
  } catch (error) {
    await rm(pendingDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}
