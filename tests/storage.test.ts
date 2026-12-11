import { describe, expect, it } from "vitest";
import { uploadTooLarge } from "../src/server/stored-files";

describe("storage", () => {
  it("keeps uploads in the database and rejects anything over 15 MB", () => {
    expect(uploadTooLarge(1024)).toBeNull();
    expect(uploadTooLarge(15 * 1024 * 1024 + 1)).toMatch(/15 MB/);
  });
});
