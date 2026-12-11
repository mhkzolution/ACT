import { describe, expect, it } from "vitest";
import { userListOrder } from "./users.service";

describe("user list order", () => {
  it("sorts email ascending and breaks ties by id ascending", () => {
    expect(userListOrder("asc")).toEqual([{ email: "asc" }, { id: "asc" }]);
  });

  it("sorts email descending and still breaks ties by id ascending", () => {
    expect(userListOrder("desc")).toEqual([{ email: "desc" }, { id: "asc" }]);
  });
});
