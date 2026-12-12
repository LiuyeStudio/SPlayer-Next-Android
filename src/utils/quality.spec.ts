import { describe, expect, it } from "vitest";
import { DOWNLOAD_QUALITY_LEVELS, isQualityLevel, resolveDownloadQuality } from "./quality";

describe("下载音质判定", () => {
  it("具体档位可被识别为下载音质", () => {
    for (const level of DOWNLOAD_QUALITY_LEVELS) {
      expect(isQualityLevel(level)).toBe(true);
    }
  });

  it("空值与未知值不是合法下载音质", () => {
    for (const value of ["", null, undefined, "320k", "flac", "FLAC"]) {
      expect(isQualityLevel(value)).toBe(false);
    }
  });

  it("解析下载音质时未指定档位回落到兜底档位", () => {
    expect(resolveDownloadQuality("hq")).toBe("hq");
    expect(resolveDownloadQuality("")).toBe("lossless");
    expect(resolveDownloadQuality(undefined)).toBe("lossless");
    expect(resolveDownloadQuality("320k")).toBe("lossless");
  });
});
