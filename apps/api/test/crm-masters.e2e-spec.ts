import { Test } from "@nestjs/testing";
import { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password-hasher";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure-app";
import { PrismaService } from "../src/prisma/prisma.service";
import { clearPartyCodeReservations, deleteMasterFixtures, deleteUserByEmail, setPartySequence } from "./test-owner";

const FORBIDDEN = { statusCode: 403, message: "Forbidden" };

describe("crm masters", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const password = "crm-master-password-value";
  const emails: string[] = [];
  const created = { customers: [] as string[], shippers: [] as string[], consignees: [] as string[], contacts: [] as string[] };
  let adminToken = "";
  let csToken = "";
  let docToken = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const admin = await createUser(prisma, "admin", "ADMIN", password);
    const cs = await createUser(prisma, "cs", "CS", password);
    const doc = await createUser(prisma, "doc", "DOC", password);
    emails.push(admin.email, cs.email, doc.email);
    adminToken = await login(app, admin.email, password);
    csToken = await login(app, cs.email, password);
    docToken = await login(app, doc.email, password);
  });

  afterAll(async () => {
    await deleteMasterFixtures(created);
    for (const email of emails) await deleteUserByEmail(email);
    await app.close();
  });

  it("issues customer codes, blocks exact duplicates, and warns on the other two cases", async () => {
    if ((await prisma.customer.count()) === 0) {
      await clearPartyCodeReservations("customer");
      await setPartySequence("customer", 1, false);
    }
    const first = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${adminToken}`).send(party("Acme", { taxId: "123-456" }));
    expect(first.status).toBe(200);
    created.customers.push(first.body.id);
    expect(first.body.code).toMatch(/^CUS-\d{6}$/);
    if ((await prisma.customer.count()) === 1) {
      expect(first.body.code).toBe("CUS-000001");
    }
    const blocked = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(party("acme", { taxId: "123-456" }));
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toBe("Customer already exists for this Tax ID and Company Name");
    const named = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${adminToken}`).send(party("Acme"));
    expect(named.status).toBe(409);
    expect(named.body.message).toBe("Company Name matches an existing Customer");
    const namedContinue = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(party("Acme", { acknowledgeNameMatch: true }));
    expect(namedContinue.status).toBe(200);
    created.customers.push(namedContinue.body.id);
    const reviewed = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(party("Other Co", { taxId: "123456", acknowledgeTaxReview: true }));
    expect(reviewed.status).toBe(200);
    created.customers.push(reviewed.body.id);
    expect(reviewed.body.duplicateWarnings).toContain("Tax ID matches a Customer with a different Company Name");
    const letters = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(party("Letters", { taxId: "AB123" }));
    expect(letters.status).toBe(400);
  });

  it("lets CS edit a customer code and refuses a shipper code edit", async () => {
    const customer = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${csToken}`).send(party("Code Customer"));
    expect(customer.status).toBe(200);
    created.customers.push(customer.body.id);
    const manual = String(800000 + Math.floor(Math.random() * 100000)).padStart(6, "0");
    const edited = await request(app.getHttpServer())
      .post(`/api/v1/customers/${customer.body.id}/code`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ code: `CUS-${manual}`, reason: "Correct the code", version: customer.body.version });
    expect(edited.status).toBe(200);
    expect(edited.body.code).toBe(`CUS-${manual}`);
    const shipper = await request(app.getHttpServer()).post("/api/v1/shippers").set("Authorization", `Bearer ${csToken}`).send(party("Code Shipper"));
    expect(shipper.status).toBe(200);
    created.shippers.push(shipper.body.id);
    expect(shipper.body.code).toMatch(/^SHP-\d{6}$/);
    const refused = await request(app.getHttpServer())
      .post(`/api/v1/shippers/${shipper.body.id}/code`)
      .set("Authorization", `Bearer ${csToken}`)
      .send({ code: "SHP-000088", reason: "Correct the code", version: shipper.body.version });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual(FORBIDDEN);
  });

  it("requires two confirmations and does not invent reference counts", async () => {
    const customer = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${adminToken}`).send(party("Inactive Customer"));
    created.customers.push(customer.body.id);
    const preview = await request(app.getHttpServer())
      .get(`/api/v1/customers/${customer.body.id}/inactivation-preview`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(preview.body).toEqual({ categoriesDecided: false, categories: [] });
    const once = await request(app.getHttpServer())
      .post(`/api/v1/customers/${customer.body.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop use", version: customer.body.version, confirm: true });
    expect(once.status).toBe(400);
    const twice = await request(app.getHttpServer())
      .post(`/api/v1/customers/${customer.body.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Stop use", version: customer.body.version, confirm: true, confirmAgain: true });
    expect(twice.status).toBe(200);
    expect(twice.body.status).toBe("inactive");
  });

  it("lets DOC view customers and contacts and blocks edits and history", async () => {
    const customer = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${adminToken}`).send(party("Visible Customer"));
    created.customers.push(customer.body.id);
    const viewed = await request(app.getHttpServer()).get(`/api/v1/customers/${customer.body.id}`).set("Authorization", `Bearer ${docToken}`);
    expect(viewed.status).toBe(200);
    const edit = await request(app.getHttpServer())
      .patch(`/api/v1/customers/${customer.body.id}`)
      .set("Authorization", `Bearer ${docToken}`)
      .send({ ...party("Visible Customer"), companyName: "Changed", reason: "No", version: customer.body.version });
    expect(edit.status).toBe(403);
    const history = await request(app.getHttpServer()).get(`/api/v1/customers/${customer.body.id}/history`).set("Authorization", `Bearer ${docToken}`);
    expect(history.status).toBe(403);
    const contact = await request(app.getHttpServer())
      .post("/api/v1/contacts")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ parentType: "customer", parentId: customer.body.id, contactName: "Ada" });
    expect(contact.status).toBe(200);
    created.contacts.push(contact.body.id);
    const docContact = await request(app.getHttpServer()).get(`/api/v1/contacts/${contact.body.id}`).set("Authorization", `Bearer ${docToken}`);
    expect(docContact.status).toBe(200);
    const docCreate = await request(app.getHttpServer())
      .post("/api/v1/contacts")
      .set("Authorization", `Bearer ${docToken}`)
      .send({ parentType: "customer", parentId: customer.body.id, contactName: "No" });
    expect(docCreate.status).toBe(403);
    const docHistory = await request(app.getHttpServer()).get(`/api/v1/contacts/${contact.body.id}/history`).set("Authorization", `Bearer ${docToken}`);
    expect(docHistory.status).toBe(403);
  });

  it("keeps contact email unique inside one master and reactivates an inactive duplicate", async () => {
    const customer = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${adminToken}`).send(party("Parent Customer"));
    const shipper = await request(app.getHttpServer()).post("/api/v1/shippers").set("Authorization", `Bearer ${adminToken}`).send(party("Parent Shipper"));
    created.customers.push(customer.body.id);
    created.shippers.push(shipper.body.id);
    const first = await request(app.getHttpServer())
      .post("/api/v1/contacts")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ parentType: "customer", parentId: customer.body.id, contactName: "Ada", email: "Ada@Example.com" });
    created.contacts.push(first.body.id);
    const duplicate = await request(app.getHttpServer())
      .post("/api/v1/contacts")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ parentType: "customer", parentId: customer.body.id, contactName: "Ada again", email: "ada@example.com" });
    expect(duplicate.status).toBe(409);
    const otherMaster = await request(app.getHttpServer())
      .post("/api/v1/contacts")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ parentType: "shipper", parentId: shipper.body.id, contactName: "Ada", email: "ada@example.com" });
    expect(otherMaster.status).toBe(200);
    created.contacts.push(otherMaster.body.id);
    const inactive = await request(app.getHttpServer())
      .post(`/api/v1/contacts/${first.body.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Left", version: first.body.version, confirm: true, confirmAgain: true });
    expect(inactive.status).toBe(200);
    const revived = await request(app.getHttpServer())
      .post("/api/v1/contacts")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ parentType: "customer", parentId: customer.body.id, contactName: "Ada returned", email: "ada@example.com" });
    expect(revived.status).toBe(200);
    expect(revived.body.id).toBe(first.body.id);
    expect(revived.body.reactivated).toBe(true);
    expect(revived.body.status).toBe("active");
    const hidden = await request(app.getHttpServer()).get("/api/v1/contacts").set("Authorization", `Bearer ${adminToken}`);
    const shown = await request(app.getHttpServer()).get("/api/v1/contacts?includeInactive=true").set("Authorization", `Bearer ${adminToken}`);
    expect(hidden.body.items.every((item: { status: string }) => item.status === "active")).toBe(true);
    expect(shown.body.total).toBeGreaterThanOrEqual(hidden.body.total);
  });

  it("does not change contact status when the parent is inactivated and blocks reactivation", async () => {
    const customer = await request(app.getHttpServer()).post("/api/v1/customers").set("Authorization", `Bearer ${adminToken}`).send(party("Lifecycle Customer"));
    created.customers.push(customer.body.id);
    const contact = await request(app.getHttpServer())
      .post("/api/v1/contacts")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ parentType: "customer", parentId: customer.body.id, contactName: "Still here" });
    created.contacts.push(contact.body.id);
    await request(app.getHttpServer())
      .post(`/api/v1/contacts/${contact.body.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Pause", version: contact.body.version, confirm: true, confirmAgain: true });
    const paused = await request(app.getHttpServer()).get(`/api/v1/contacts/${contact.body.id}`).set("Authorization", `Bearer ${adminToken}`);
    const parentOff = await request(app.getHttpServer())
      .post(`/api/v1/customers/${customer.body.id}/inactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Close", version: customer.body.version, confirm: true, confirmAgain: true });
    expect(parentOff.status).toBe(200);
    const after = await request(app.getHttpServer()).get(`/api/v1/contacts/${contact.body.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(after.body.status).toBe(paused.body.status);
    const revive = await request(app.getHttpServer())
      .post(`/api/v1/contacts/${contact.body.id}/reactivate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Return", version: after.body.version });
    expect(revive.status).toBe(409);
    expect(revive.body.message).toBe("Contact parent is inactive");
  });
});

function party(companyName: string, extra: Record<string, unknown> = {}) {
  return {
    companyName,
    address: "1 Road",
    subDistrict: "Sub",
    district: "District",
    province: "Bangkok",
    postalCode: "10110",
    country: "th",
    ...extra,
  };
}

async function login(app: NestExpressApplication, email: string, password: string): Promise<string> {
  const response = await request(app.getHttpServer()).post("/api/v1/auth/login").send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createUser(prisma: PrismaService, label: string, roleCode: string, password: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const email = `crm-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@act.local`;
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), roleId: role.id, status: "active" },
  });
  return { id: user.id, email };
}
