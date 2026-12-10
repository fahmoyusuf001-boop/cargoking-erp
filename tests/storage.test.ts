import { afterEach, describe, expect, it } from "vitest";
import { storageMode } from "../src/lib/storage";

const keys = ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_ENDPOINT", "S3_REGION"] as const;

describe("storage", () => {
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

  afterEach(() => {
    for (const key of keys) {
      if (previous[key] == null) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  it("stays on local disk until an S3-compatible bucket is configured", () => {
    delete process.env.S3_BUCKET;
    delete process.env.S3_ACCESS_KEY_ID;
    delete process.env.S3_SECRET_ACCESS_KEY;
    expect(storageMode()).toBe("local");
    process.env.S3_BUCKET = "cargoking";
    process.env.S3_ACCESS_KEY_ID = "r2-key";
    process.env.S3_SECRET_ACCESS_KEY = "r2-secret";
    process.env.S3_ENDPOINT = "https://example.r2.cloudflarestorage.com";
    process.env.S3_REGION = "auto";
    expect(storageMode()).toBe("s3");
  });
});
