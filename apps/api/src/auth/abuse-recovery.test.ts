import { describe, expect, it } from "vitest";
import { assessRedisRecovery } from "./abuse-recovery";

const readyInfo = `
# Persistence
loading:0
aof_enabled:1
aof_last_write_status:ok
rdb_last_bgsave_status:ok
`;

describe("assessRedisRecovery", () => {
  it("is ready only after ping and a healthy persistence report", () => {
    expect(assessRedisRecovery(readyInfo, true)).toBe("READY");
  });

  it("stays unready when the TCP connection can ping but persistence is missing", () => {
    expect(assessRedisRecovery("# Persistence\nloading:0\n", true)).toBe("FAILED");
    expect(assessRedisRecovery(readyInfo, false)).toBe("FAILED");
  });

  it("stays recovering while Redis is loading", () => {
    expect(assessRedisRecovery(readyInfo.replace("loading:0", "loading:1"), true)).toBe(
      "RECOVERING",
    );
  });

  it("fails when AOF is disabled or the last write failed", () => {
    expect(assessRedisRecovery(readyInfo.replace("aof_enabled:1", "aof_enabled:0"), true)).toBe(
      "FAILED",
    );
    expect(
      assessRedisRecovery(readyInfo.replace("aof_last_write_status:ok", "aof_last_write_status:err"), true),
    ).toBe("FAILED");
  });

  it("fails when the last RDB save failed", () => {
    expect(
      assessRedisRecovery(readyInfo.replace("rdb_last_bgsave_status:ok", "rdb_last_bgsave_status:err"), true),
    ).toBe("FAILED");
  });
});
