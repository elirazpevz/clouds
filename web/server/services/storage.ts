import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export interface MediaStorage {
  readonly mode: "neon-s3" | "local-disk";
  putObject(key: string, data: Buffer, contentType: string): Promise<void>;
  getObject(key: string): Promise<Buffer | null>;
  deleteObjects(keys: string[]): Promise<void>;
}

function createS3Storage(): MediaStorage {
  const endpoint = (process.env.S3_ENDPOINT || process.env.NEON_S3_ENDPOINT || "").trim();
  const region = (process.env.S3_REGION || "us-east-1").trim();
  const bucket = (process.env.S3_BUCKET || "aurelia-skies").trim();
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || "").trim();

  const client = new S3Client({
    endpoint,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });

  return {
    mode: "neon-s3",
    async putObject(key, data, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: data,
          ContentType: contentType,
        })
      );
    },
    async getObject(key) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!res.Body) return null;
        const bytes = await res.Body.transformToByteArray();
        return Buffer.from(bytes);
      } catch {
        return null;
      }
    },
    async deleteObjects(keys) {
      await Promise.all(
        keys.map((key) =>
          client
            .send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
            .catch(() => undefined)
        )
      );
    },
  };
}

function createLocalDiskStorage(): MediaStorage {
  const baseDir = path.resolve(process.cwd(), ".local-storage", "media");

  function safePath(key: string): string {
    const resolved = path.resolve(baseDir, key);
    if (!resolved.startsWith(baseDir)) {
      throw new Error("Invalid storage key");
    }
    return resolved;
  }

  return {
    mode: "local-disk",
    async putObject(key, data) {
      const target = safePath(key);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, data);
    },
    async getObject(key) {
      try {
        return await readFile(safePath(key));
      } catch {
        return null;
      }
    },
    async deleteObjects(keys) {
      await Promise.all(
        keys.map((key) => rm(safePath(key), { force: true }).catch(() => undefined))
      );
    },
  };
}

let cachedStorage: MediaStorage | null = null;

export function getMediaStorage(): MediaStorage {
  if (cachedStorage) return cachedStorage;
  const endpoint = (process.env.S3_ENDPOINT || process.env.NEON_S3_ENDPOINT || "").trim();
  const key = process.env.S3_ACCESS_KEY_ID?.trim();
  const secret = process.env.S3_SECRET_ACCESS_KEY?.trim();
  if (endpoint && key && secret) {
    cachedStorage = createS3Storage();
  } else {
    cachedStorage = createLocalDiskStorage();
  }
  return cachedStorage;
}
