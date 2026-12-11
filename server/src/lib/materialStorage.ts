import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { prisma } from './prisma.js';
import { AppError } from '../middleware/error.middleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MATERIALS_STORAGE_DIR = path.resolve(
  process.env.LMS_MATERIALS_STORAGE_DIR || path.resolve(__dirname, '../../storage/materials')
);

const ALLOWED_EXTENSION_MIMES: Record<string, string[]> = {
  '.pdf': ['application/pdf'],
  '.pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.zip': ['application/zip', 'application/x-zip-compressed'],
  '.txt': ['text/plain'],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
};

export const ALLOWED_EXTENSIONS = Object.keys(ALLOWED_EXTENSION_MIMES);

export function ensureMaterialsStorageDir(): void {
  fs.mkdirSync(MATERIALS_STORAGE_DIR, { recursive: true });
}

export async function getMaxMaterialUploadMb(): Promise<number> {
  const setting = await prisma.lmsSetting.findUnique({
    where: { key: 'max_material_upload_mb' },
    select: { value: true },
  });
  const parsed = Number(setting?.value);
  if (Number.isFinite(parsed) && parsed > 0 && parsed <= 500) {
    return parsed;
  }
  return 25;
}

export function validateUploadedFileMeta(originalName: string, mimeType: string): {
  ext: string;
  sanitizedName: string;
  normalizedMime: string;
} {
  const baseName = path.basename(originalName || 'file').replace(/[\r\n"]/g, '_').trim();
  const ext = path.extname(baseName).toLowerCase();
  const normalizedMime = (mimeType || '').split(';')[0].trim().toLowerCase();

  const allowedMimes = ALLOWED_EXTENSION_MIMES[ext];
  if (!allowedMimes || !allowedMimes.includes(normalizedMime)) {
    throw new AppError(
      400,
      'INVALID_FILE_TYPE',
      `Unsupported file type (${ext || 'unknown'} / ${normalizedMime || 'unknown'}). Allowed: pdf, pptx, docx, xlsx, zip, txt, png, jpg, jpeg.`
    );
  }

  return {
    ext,
    sanitizedName: baseName || `material${ext}`,
    normalizedMime,
  };
}

export function uploadMaterialMiddleware(authorizeFile: (req: Request) => Promise<void>, fieldName = 'file') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const maxMb = await getMaxMaterialUploadMb();
      const maxBytes = Math.floor(maxMb * 1024 * 1024);

      ensureMaterialsStorageDir();
      const upload = multer({
        storage: multer.diskStorage({ destination: MATERIALS_STORAGE_DIR }),
        limits: {
          fileSize: maxBytes,
          files: 1,
        },
        fileFilter: (_req, file, cb) => {
          try {
            validateUploadedFileMeta(file.originalname, file.mimetype);
            void authorizeFile(_req).then(() => cb(null, true), error => cb(error));
          } catch (err) {
            cb(err as Error);
          }
        },
      }).single(fieldName);

      upload(req, res, (err: unknown) => {
        if (!err) {
          const staged = req.file?.path;
          if (staged) res.once('close', () => void fs.promises.rm(staged, { force: true }).catch(() => {}));
          next();
          return;
        }
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            next(
              new AppError(
                413,
                'FILE_TOO_LARGE',
                `Uploaded file exceeds the maximum allowed size of ${maxMb} MB.`
              )
            );
            return;
          }
          next(new AppError(400, 'UPLOAD_ERROR', err.message));
          return;
        }
        next(err);
      });
    } catch (err) {
      next(err);
    }
  };
}

export async function storeUploadedMaterial(stagedPath: string, ext: string) {
  const signatures: Record<string, string> = {
    '.pdf': '255044462d', '.png': '89504e470d0a1a0a',
    '.jpg': 'ffd8ff', '.jpeg': 'ffd8ff',
    '.zip': '504b0304', '.docx': '504b0304', '.pptx': '504b0304', '.xlsx': '504b0304',
  };
  const signature = signatures[ext];
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(stagedPath);
  let prefix = Buffer.alloc(0);
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    if (prefix.length < 8) prefix = Buffer.concat([prefix, bytes.subarray(0, 8 - prefix.length)]);
    hash.update(bytes);
  }
  if (signature && !prefix.toString('hex').startsWith(signature)) {
    throw new AppError(400, 'INVALID_FILE_TYPE', 'File contents do not match the declared format.');
  }
  const storageKey = `${crypto.randomUUID()}${ext}`;
  await fs.promises.rename(stagedPath, resolveStoredMaterialPath(storageKey));
  return { storageKey, checksumSha256: hash.digest('hex') };
}

export function resolveStoredMaterialPath(storageKey: string): string {
  const safeKey = path.basename(storageKey);
  const resolved = path.resolve(MATERIALS_STORAGE_DIR, safeKey);
  if (!resolved.startsWith(MATERIALS_STORAGE_DIR + path.sep)) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid material storage path.');
  }
  return resolved;
}

export function removeStoredMaterialQuietly(storageKey: string): void {
  try {
    const filePath = resolveStoredMaterialPath(storageKey);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore cleanup errors
  }
}
