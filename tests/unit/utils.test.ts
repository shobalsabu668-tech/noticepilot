import { describe, expect, it } from "vitest";
import {
  clamp,
  fileExtension,
  formatBytes,
  fuzzyNormalise,
  normaliseWhitespace,
  truncate,
} from "@/lib/utils";

describe("utils", () => {
  it("normalises whitespace", () => {
    expect(normaliseWhitespace("  hello   world\n")).toBe("hello world");
  });

  it("fuzzy normalises punctuation and case", () => {
    expect(fuzzyNormalise("Hello, World!")).toBe("hello world");
  });

  it("extracts file extensions case-insensitively", () => {
    expect(fileExtension("Report.PDF")).toBe("pdf");
    expect(fileExtension("noext")).toBe("");
  });

  it("formats bytes", () => {
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(20 * 1024 * 1024)).toBe("20.0 MB");
  });

  it("truncates long text to the requested length (including ellipsis)", () => {
    expect(truncate("hello world", 5)).toBe("hell…");
    expect(truncate("hi", 5)).toBe("hi");
  });

  it("clamps numbers", () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
  });
});
