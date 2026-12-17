import { test } from "node:test";
import assert from "node:assert/strict";
import { managedStoreIds, staffCan } from "../src/lib/permissions";

test("quyền nhân viên: cơ sở quản lý = cơ sở gốc + cơ sở thêm (bỏ trùng)", () => {
  assert.deepEqual(managedStoreIds({ storeId: "a", managerStoreIds: ["b", "a"] }), ["a", "b"]);
  assert.deepEqual(managedStoreIds({ storeId: "a" }), ["a"]);
  assert.equal(staffCan({ managerPerms: ["schedule"] }, "schedule"), true);
  assert.equal(staffCan({ managerPerms: ["schedule"] }, "bonus"), false);
  assert.equal(staffCan(null, "cover"), false);
});
