import { describe, expect, it } from "vitest";
import {
  companyNamesMatch,
  contactEmailKey,
  formatPartyCode,
  normalizeTaxId,
  parsePartyCode,
} from "./party.rules";

describe("party rules", () => {
  it("formats and parses independent prefixes", () => {
    expect(formatPartyCode("customer", 1)).toBe("CUS-000001");
    expect(formatPartyCode("shipper", 12)).toBe("SHP-000012");
    expect(formatPartyCode("consignee", 999999)).toBe("CNE-999999");
    expect(parsePartyCode("customer", "CUS-000001")).toBe(1);
    expect(parsePartyCode("shipper", "CUS-000001")).toBeNull();
    expect(parsePartyCode("customer", "CUS-000000")).toBeNull();
  });

  it("keeps digits and rejects letters in a tax id", () => {
    expect(normalizeTaxId(" 12-345.678 ")).toEqual({ taxId: "12345678" });
    expect(normalizeTaxId("")).toEqual({ taxId: null });
    expect(normalizeTaxId("AB123")).toEqual({ error: "alphanumeric" });
  });

  it("compares company names without case and contact emails inside one value", () => {
    expect(companyNamesMatch(" Acme ", "acme")).toBe(true);
    expect(contactEmailKey(" A@B.COM ")).toBe("a@b.com");
    expect(contactEmailKey("  ")).toBeNull();
  });
});
