import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const historyTriggers = [
  ["destination_field_changes", "destination_field_changes_append_only"],
  ["carrier_field_changes", "carrier_field_changes_append_only"],
  ["vessel_field_changes", "vessel_field_changes_append_only"],
  ["voyage_field_changes", "voyage_field_changes_append_only"],
  ["customer_field_changes", "customer_field_changes_append_only"],
  ["shipper_field_changes", "shipper_field_changes_append_only"],
  ["consignee_field_changes", "consignee_field_changes_append_only"],
  ["contact_field_changes", "contact_field_changes_append_only"],
  ["monthly_pool_quantity_changes", "monthly_pool_quantity_changes_append_only"],
  ["allocation_events", "allocation_events_append_only"],
  ["actual_booking_events", "actual_booking_events_append_only"],
  ["actual_booking_events", "actual_booking_events_no_truncate"],
  ["actual_booking_reductions", "actual_booking_reductions_append_only"],
  ["actual_booking_reductions", "actual_booking_reductions_no_truncate"],
  ["idempotency_records", "idempotency_records_append_only"],
  ["tracking_events", "tracking_events_immutable"],
  ["tracking_events", "tracking_events_no_truncate"],
  ["tracking_change_history", "tracking_change_history_append_only"],
  ["tracking_change_history", "tracking_change_history_no_truncate"],
  ["tracking_event_review_history", "tracking_event_review_history_append_only"],
  ["tracking_event_review_history", "tracking_event_review_history_no_truncate"],
  ["proposal_versions", "proposal_versions_append_only"],
  ["proposal_versions", "proposal_versions_no_truncate"],
  ["approval_rounds", "approval_rounds_append_only"],
  ["approval_rounds", "approval_rounds_no_truncate"],
  ["approval_decisions", "approval_decisions_append_only"],
  ["approval_decisions", "approval_decisions_no_truncate"],
  ["tracking_notifications", "tracking_notifications_no_delete"],
  ["tracking_notifications", "tracking_notifications_no_truncate"],
  ["tracking_email_deliveries", "tracking_email_deliveries_append_only"],
  ["tracking_email_deliveries", "tracking_email_deliveries_no_truncate"],
  ["allocation_voyage_replacements", "allocation_voyage_replacements_append_only"],
  ["allocation_voyage_replacements", "allocation_voyage_replacements_no_truncate"],
] as const;

type OwnerClient = PrismaClient;
type OwnerTransaction = Parameters<Parameters<OwnerClient["$transaction"]>[0]>[0];

let owner: OwnerClient | undefined;

export async function ownerDb(): Promise<OwnerClient> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error("TEST_DATABASE_URL is required");
  }
  if (!owner) {
    owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  }
  await assertOwner(owner);
  return owner;
}

async function assertOwner(db: OwnerClient | OwnerTransaction): Promise<void> {
  const rows = await db.$queryRaw<Array<{ database_name: string; role_name: string }>>`
    SELECT current_database() AS database_name, current_user AS role_name
  `;
  const row = rows[0];
  if (row?.database_name !== "act_test" || row.role_name !== "act_test_owner") {
    throw new Error("Refusing fixture cleanup because the connection is not act_test_owner on act_test");
  }
}

export async function withHistoryUnlocked<T>(
  work: (db: OwnerTransaction) => Promise<T>,
): Promise<T> {
  const db = await ownerDb();
  return await db.$transaction(async (tx) => {
      await assertOwner(tx);
      const presentTables = new Set<string>();
      for (const [table] of historyTriggers) {
        if (presentTables.has(table)) {
          continue;
        }
        const present = await tx.$queryRaw<Array<{ present: string | null }>>`
          SELECT to_regclass(${`public.${table}`})::text AS present
        `;
        if (present[0]?.present) {
          presentTables.add(table);
        }
      }
      for (const [table, trigger] of historyTriggers) {
        if (!presentTables.has(table)) {
          continue;
        }
        await tx.$executeRawUnsafe(`ALTER TABLE "${table}" DISABLE TRIGGER "${trigger}"`);
      }
      try {
        return await work(tx);
      } finally {
        for (const [table, trigger] of historyTriggers) {
          if (!presentTables.has(table)) {
            continue;
          }
          await tx.$executeRawUnsafe(`ALTER TABLE "${table}" ENABLE TRIGGER "${trigger}"`);
        }
      }
    }, { timeout: 30_000 });
}

export async function setDestinationSequence(lastValue: number, isCalled: boolean): Promise<void> {
  const db = await ownerDb();
  const value = Number(lastValue);
  if (!Number.isInteger(value)) {
    throw new Error("Destination sequence value must be an integer");
  }
  await db.$executeRawUnsafe(
    `SELECT setval('destination_code_seq', ${value}, ${isCalled ? "true" : "false"})`,
  );
}

export async function deleteDestinationCodeReservation(numericValue: number): Promise<void> {
  const db = await ownerDb();
  await db.destinationCodeReservation.delete({ where: { numericValue } });
}

export async function clearDestinationCodeReservations(): Promise<void> {
  const db = await ownerDb();
  await db.destinationCodeReservation.deleteMany();
}

export async function clearPartyCodeReservations(kind: "customer" | "shipper" | "consignee"): Promise<void> {
  const db = await ownerDb();
  if (kind === "customer") {
    await db.customerCodeReservation.deleteMany();
    return;
  }
  if (kind === "shipper") {
    await db.shipperCodeReservation.deleteMany();
    return;
  }
  await db.consigneeCodeReservation.deleteMany();
}

export async function setPartySequence(
  kind: "customer" | "shipper" | "consignee",
  lastValue: number,
  isCalled: boolean,
): Promise<void> {
  const sequence = kind === "customer" ? "customer_code_seq" : kind === "shipper" ? "shipper_code_seq" : "consignee_code_seq";
  const db = await ownerDb();
  const value = Number(lastValue);
  if (!Number.isInteger(value)) {
    throw new Error("Party sequence value must be an integer");
  }
  await db.$executeRawUnsafe(`SELECT setval('${sequence}', ${value}, ${isCalled ? "true" : "false"})`);
}

export async function deleteMasterFixtures(input: {
  destinations?: string[];
  carriers?: string[];
  vessels?: string[];
  voyages?: string[];
  customers?: string[];
  shippers?: string[];
  consignees?: string[];
  contacts?: string[];
  monthlyPools?: string[];
  spareBookings?: string[];
}): Promise<void> {
  await withHistoryUnlocked(async (tx) => {
    const contactIds = new Set(input.contacts ?? []);
    const parents: Array<["customer" | "shipper" | "consignee", string[] | undefined]> = [
      ["customer", input.customers],
      ["shipper", input.shippers],
      ["consignee", input.consignees],
    ];
    for (const [parentType, ids] of parents) {
      if (!ids || ids.length === 0) continue;
      const rows = await tx.contact.findMany({
        where: { parentType, parentId: { in: ids } },
        select: { id: true },
      });
      for (const row of rows) contactIds.add(row.id);
    }
    const spareBookingIds = new Set(input.spareBookings ?? []);
    if (input.monthlyPools && input.monthlyPools.length > 0) {
      const linked = await tx.spareBooking.findMany({
        where: { monthlyPoolId: { in: input.monthlyPools } },
        select: { id: true },
      });
      for (const row of linked) {
        spareBookingIds.add(row.id);
      }
    }
    const bookingIds = [...spareBookingIds];
    const voyageIds = new Set(input.voyages ?? []);
    if (input.vessels && input.vessels.length > 0) {
      const vesselVoyages = await tx.voyage.findMany({
        where: { vesselId: { in: input.vessels } },
        select: { id: true },
      });
      for (const row of vesselVoyages) {
        voyageIds.add(row.id);
      }
    }
    const allocationFilters = [
      bookingIds.length > 0 ? { spareBookingId: { in: bookingIds } } : undefined,
      input.monthlyPools && input.monthlyPools.length > 0 ? { monthlyPoolId: { in: input.monthlyPools } } : undefined,
      input.voyages && input.voyages.length > 0 ? { voyageId: { in: input.voyages } } : undefined,
    ].filter((filter) => filter !== undefined);
    if (allocationFilters.length > 0) {
      const allocations = await tx.allocation.findMany({
        where: { OR: allocationFilters },
        select: { id: true },
      });
      const allocationIds = allocations.map((row) => row.id);
      await deleteVoyageReplacements(tx, allocationIds, [...voyageIds]);
      if (allocationIds.length > 0) {
        await tx.actualBookingReduction.deleteMany({ where: { allocationId: { in: allocationIds } } });
        await tx.allocationEvent.deleteMany({ where: { allocationId: { in: allocationIds } } });
      }
      await tx.allocation.deleteMany({ where: { OR: allocationFilters } });
    } else {
      await deleteVoyageReplacements(tx, [], [...voyageIds]);
    }
    if (bookingIds.length > 0) {
      await tx.spareBooking.deleteMany({ where: { id: { in: bookingIds } } });
    }
    if (input.monthlyPools && input.monthlyPools.length > 0) {
      await tx.monthlyPoolQuantityChange.deleteMany({ where: { monthlyPoolId: { in: input.monthlyPools } } });
      await tx.monthlyPoolQuantity.deleteMany({ where: { monthlyPoolId: { in: input.monthlyPools } } });
      await tx.monthlyPool.deleteMany({ where: { id: { in: input.monthlyPools } } });
    }
    await deleteFreightBookings(tx, {
      customers: input.customers ?? [],
      shippers: input.shippers ?? [],
      consignees: input.consignees ?? [],
      voyages: [...voyageIds],
    });
    await deleteVoyageCutoffs(tx, { voyages: [...voyageIds] });
    const contacts = [...contactIds];
    if (contacts.length > 0) {
      await tx.contactFieldChange.deleteMany({ where: { contactId: { in: contacts } } });
      await tx.contact.deleteMany({ where: { id: { in: contacts } } });
    }
    if (input.customers && input.customers.length > 0) {
      await tx.customerFieldChange.deleteMany({ where: { customerId: { in: input.customers } } });
      await tx.customer.deleteMany({ where: { id: { in: input.customers } } });
    }
    if (input.shippers && input.shippers.length > 0) {
      await tx.shipperFieldChange.deleteMany({ where: { shipperId: { in: input.shippers } } });
      await tx.shipper.deleteMany({ where: { id: { in: input.shippers } } });
    }
    if (input.consignees && input.consignees.length > 0) {
      await tx.consigneeFieldChange.deleteMany({ where: { consigneeId: { in: input.consignees } } });
      await tx.consignee.deleteMany({ where: { id: { in: input.consignees } } });
    }
    if (input.voyages && input.voyages.length > 0) {
      await tx.voyageFieldChange.deleteMany({ where: { voyageId: { in: input.voyages } } });
      await tx.voyage.deleteMany({ where: { id: { in: input.voyages } } });
    }
    if (input.vessels && input.vessels.length > 0) {
      await tx.vesselFieldChange.deleteMany({ where: { vesselId: { in: input.vessels } } });
      await tx.vessel.deleteMany({ where: { id: { in: input.vessels } } });
    }
    if (input.carriers && input.carriers.length > 0) {
      await tx.carrierFieldChange.deleteMany({ where: { carrierId: { in: input.carriers } } });
      await tx.carrier.deleteMany({ where: { id: { in: input.carriers } } });
    }
    if (input.destinations && input.destinations.length > 0) {
      await tx.destinationFieldChange.deleteMany({ where: { destinationId: { in: input.destinations } } });
      await tx.monthlyPoolReference.deleteMany({ where: { destinationId: { in: input.destinations } } });
      await tx.destination.deleteMany({ where: { id: { in: input.destinations } } });
    }
  });
}

async function deleteVoyageCutoffs(
  tx: OwnerTransaction,
  input: { voyages: string[]; userId?: string },
): Promise<void> {
  if (input.voyages.length === 0 && !input.userId) {
    return;
  }
  const present = await tx.$queryRaw<Array<{ present: string | null }>>`
    SELECT to_regclass('public.voyage_cutoffs')::text AS present
  `;
  if (!present[0]?.present) {
    return;
  }
  const voyages = input.voyages.length > 0 ? input.voyages : ["00000000-0000-0000-0000-000000000000"];
  const userId = input.userId ?? "00000000-0000-0000-0000-000000000000";
  await tx.$executeRawUnsafe(`ALTER TABLE "voyage_cutoff_field_changes" DISABLE TRIGGER "voyage_cutoff_field_changes_append_only"`);
  try {
    await tx.$executeRaw`
      DELETE FROM voyage_cutoff_field_changes
      WHERE actor_user_id = ${userId}::uuid
         OR voyage_cutoff_id IN (
           SELECT id FROM voyage_cutoffs
           WHERE voyage_id = ANY(${voyages}::uuid[])
              OR created_by_user_id = ${userId}::uuid
         )`;
    await tx.$executeRaw`
      DELETE FROM voyage_cutoffs
      WHERE voyage_id = ANY(${voyages}::uuid[])
         OR created_by_user_id = ${userId}::uuid`;
  } finally {
    await tx.$executeRawUnsafe(`ALTER TABLE "voyage_cutoff_field_changes" ENABLE TRIGGER "voyage_cutoff_field_changes_append_only"`);
  }
}

async function deleteFreightBookings(
  tx: OwnerTransaction,
  input: { customers: string[]; shippers: string[]; consignees: string[]; voyages: string[]; userId?: string },
): Promise<void> {
  if (input.customers.length + input.shippers.length + input.consignees.length + input.voyages.length === 0 && !input.userId) {
    return;
  }
  const present = await tx.$queryRaw<Array<{ present: string | null }>>`
    SELECT to_regclass('public.freight_bookings')::text AS present
  `;
  if (!present[0]?.present) {
    return;
  }
  const customers = input.customers.length > 0 ? input.customers : ["00000000-0000-0000-0000-000000000000"];
  const shippers = input.shippers.length > 0 ? input.shippers : ["00000000-0000-0000-0000-000000000000"];
  const consignees = input.consignees.length > 0 ? input.consignees : ["00000000-0000-0000-0000-000000000000"];
  const voyages = input.voyages.length > 0 ? input.voyages : ["00000000-0000-0000-0000-000000000000"];
  const userId = input.userId ?? "00000000-0000-0000-0000-000000000000";
  await tx.$executeRawUnsafe(`ALTER TABLE "freight_booking_field_changes" DISABLE TRIGGER "freight_booking_field_changes_append_only"`);
  await tx.$executeRawUnsafe(`ALTER TABLE "doc_task_field_changes" DISABLE TRIGGER "doc_task_field_changes_append_only"`);
  try {
    await tx.$executeRaw`
      DELETE FROM doc_task_field_changes
      WHERE doc_task_id IN (
        SELECT t.id FROM doc_tasks t
        JOIN freight_bookings b ON b.id = t.freight_booking_id
        WHERE b.customer_id = ANY(${customers}::uuid[])
           OR b.shipper_id = ANY(${shippers}::uuid[])
           OR b.consignee_id = ANY(${consignees}::uuid[])
           OR b.voyage_id = ANY(${voyages}::uuid[])
           OR b.created_by_user_id = ${userId}::uuid
           OR b.cancelled_by_user_id = ${userId}::uuid
      )`;
    await tx.$executeRaw`
      DELETE FROM freight_booking_field_changes
      WHERE freight_booking_id IN (
        SELECT id FROM freight_bookings
        WHERE customer_id = ANY(${customers}::uuid[])
           OR shipper_id = ANY(${shippers}::uuid[])
           OR consignee_id = ANY(${consignees}::uuid[])
           OR voyage_id = ANY(${voyages}::uuid[])
           OR created_by_user_id = ${userId}::uuid
           OR cancelled_by_user_id = ${userId}::uuid
      )`;
    const trackingEvents = await tx.$queryRaw<Array<{ present: string | null }>>`
      SELECT to_regclass('public.tracking_events')::text AS present
    `;
    if (trackingEvents[0]?.present) {
      const proposals = await tx.$queryRaw<Array<{ present: string | null }>>`
        SELECT to_regclass('public.tracking_proposals')::text AS present
      `;
      if (proposals[0]?.present) {
        await tx.$executeRaw`
          DELETE FROM tracking_email_deliveries
          WHERE tracking_notification_id IN (
            SELECT n.id FROM tracking_notifications n
            WHERE n.container_id IN (
              SELECT c.id FROM containers c
              JOIN freight_bookings b ON b.id = c.freight_booking_id
              WHERE b.customer_id = ANY(${customers}::uuid[])
                 OR b.shipper_id = ANY(${shippers}::uuid[])
                 OR b.consignee_id = ANY(${consignees}::uuid[])
                 OR b.voyage_id = ANY(${voyages}::uuid[])
                 OR b.created_by_user_id = ${userId}::uuid
                 OR b.cancelled_by_user_id = ${userId}::uuid
            )
            OR n.recipient_user_id = ${userId}::uuid
          )`;
        await tx.$executeRaw`
          DELETE FROM tracking_notifications
          WHERE container_id IN (
            SELECT c.id FROM containers c
            JOIN freight_bookings b ON b.id = c.freight_booking_id
            WHERE b.customer_id = ANY(${customers}::uuid[])
               OR b.shipper_id = ANY(${shippers}::uuid[])
               OR b.consignee_id = ANY(${consignees}::uuid[])
               OR b.voyage_id = ANY(${voyages}::uuid[])
               OR b.created_by_user_id = ${userId}::uuid
               OR b.cancelled_by_user_id = ${userId}::uuid
          )
          OR recipient_user_id = ${userId}::uuid`;
        await tx.$executeRaw`
          UPDATE container_tracking_states
          SET current_decision_id = NULL
          WHERE current_decision_id IN (
            SELECT id FROM approval_decisions WHERE actor_user_id = ${userId}::uuid
          )`;
        await tx.$executeRaw`
          UPDATE container_tracking_states
          SET current_decision_id = NULL
          WHERE container_id IN (
            SELECT c.id FROM containers c
            JOIN freight_bookings b ON b.id = c.freight_booking_id
            WHERE b.customer_id = ANY(${customers}::uuid[])
               OR b.shipper_id = ANY(${shippers}::uuid[])
               OR b.consignee_id = ANY(${consignees}::uuid[])
               OR b.voyage_id = ANY(${voyages}::uuid[])
               OR b.created_by_user_id = ${userId}::uuid
               OR b.cancelled_by_user_id = ${userId}::uuid
          )`;
        await tx.$executeRaw`
          DELETE FROM bulk_approval_results
          WHERE actor_user_id = ${userId}::uuid
             OR proposal_id IN (
               SELECT p.id FROM tracking_proposals p
               JOIN tracking_events e ON e.id = p.original_event_id
               WHERE e.container_id IN (
                 SELECT c.id FROM containers c
                 JOIN freight_bookings b ON b.id = c.freight_booking_id
                 WHERE b.customer_id = ANY(${customers}::uuid[])
                    OR b.shipper_id = ANY(${shippers}::uuid[])
                    OR b.consignee_id = ANY(${consignees}::uuid[])
                    OR b.voyage_id = ANY(${voyages}::uuid[])
                    OR b.created_by_user_id = ${userId}::uuid
                    OR b.cancelled_by_user_id = ${userId}::uuid
               )
             )`;
        await tx.$executeRaw`
          DELETE FROM bulk_approval_receipts WHERE user_id = ${userId}::uuid`;
        await tx.$executeRaw`
          DELETE FROM approval_decisions
          WHERE actor_user_id = ${userId}::uuid
             OR proposal_version_id IN (
               SELECT v.id FROM proposal_versions v
               JOIN tracking_proposals p ON p.id = v.tracking_proposal_id
               JOIN tracking_events e ON e.id = p.original_event_id
               WHERE e.container_id IN (
                 SELECT c.id FROM containers c
                 JOIN freight_bookings b ON b.id = c.freight_booking_id
                 WHERE b.customer_id = ANY(${customers}::uuid[])
                    OR b.shipper_id = ANY(${shippers}::uuid[])
                    OR b.consignee_id = ANY(${consignees}::uuid[])
                    OR b.voyage_id = ANY(${voyages}::uuid[])
                    OR b.created_by_user_id = ${userId}::uuid
                    OR b.cancelled_by_user_id = ${userId}::uuid
               )
             )`;
        await tx.$executeRaw`
          DELETE FROM approval_rounds
          WHERE actor_user_id = ${userId}::uuid
             OR proposal_version_id IN (
               SELECT v.id FROM proposal_versions v
               JOIN tracking_proposals p ON p.id = v.tracking_proposal_id
               JOIN tracking_events e ON e.id = p.original_event_id
               WHERE e.container_id IN (
                 SELECT c.id FROM containers c
                 JOIN freight_bookings b ON b.id = c.freight_booking_id
                 WHERE b.customer_id = ANY(${customers}::uuid[])
                    OR b.shipper_id = ANY(${shippers}::uuid[])
                    OR b.consignee_id = ANY(${consignees}::uuid[])
                    OR b.voyage_id = ANY(${voyages}::uuid[])
                    OR b.created_by_user_id = ${userId}::uuid
                    OR b.cancelled_by_user_id = ${userId}::uuid
               )
             )`;
        await tx.$executeRaw`
          DELETE FROM proposal_versions
          WHERE actor_user_id = ${userId}::uuid
             OR tracking_proposal_id IN (
               SELECT p.id FROM tracking_proposals p
               JOIN tracking_events e ON e.id = p.original_event_id
               WHERE e.container_id IN (
                 SELECT c.id FROM containers c
                 JOIN freight_bookings b ON b.id = c.freight_booking_id
                 WHERE b.customer_id = ANY(${customers}::uuid[])
                    OR b.shipper_id = ANY(${shippers}::uuid[])
                    OR b.consignee_id = ANY(${consignees}::uuid[])
                    OR b.voyage_id = ANY(${voyages}::uuid[])
                    OR b.created_by_user_id = ${userId}::uuid
                    OR b.cancelled_by_user_id = ${userId}::uuid
               )
             )`;
        await tx.$executeRaw`
          DELETE FROM tracking_proposals
          WHERE actor_user_id = ${userId}::uuid
             OR original_event_id IN (
               SELECT e.id FROM tracking_events e
               WHERE e.container_id IN (
                 SELECT c.id FROM containers c
                 JOIN freight_bookings b ON b.id = c.freight_booking_id
                 WHERE b.customer_id = ANY(${customers}::uuid[])
                    OR b.shipper_id = ANY(${shippers}::uuid[])
                    OR b.consignee_id = ANY(${consignees}::uuid[])
                    OR b.voyage_id = ANY(${voyages}::uuid[])
                    OR b.created_by_user_id = ${userId}::uuid
                    OR b.cancelled_by_user_id = ${userId}::uuid
               )
             )`;
        await tx.$executeRaw`
          DELETE FROM tracking_event_review_history
          WHERE actor_user_id = ${userId}::uuid
             OR tracking_event_id IN (
               SELECT e.id FROM tracking_events e
               WHERE e.container_id IN (
                 SELECT c.id FROM containers c
                 JOIN freight_bookings b ON b.id = c.freight_booking_id
                 WHERE b.customer_id = ANY(${customers}::uuid[])
                    OR b.shipper_id = ANY(${shippers}::uuid[])
                    OR b.consignee_id = ANY(${consignees}::uuid[])
                    OR b.voyage_id = ANY(${voyages}::uuid[])
                    OR b.created_by_user_id = ${userId}::uuid
                    OR b.cancelled_by_user_id = ${userId}::uuid
               )
             )`;
        await tx.$executeRaw`
          DELETE FROM worker_jobs
          WHERE job_type IN (
            'tracking_event_validate', 'bulk_proposal_approval', 'tracking_email_send',
            'delay_reconciliation', 'bulk_receipt_cleanup', 'notification_retention'
          )`;
      }
      const trackingHistory = await tx.$queryRaw<Array<{ present: string | null }>>`
        SELECT to_regclass('public.tracking_change_history')::text AS present
      `;
      if (trackingHistory[0]?.present) {
        await tx.$executeRaw`
          DELETE FROM tracking_change_history
          WHERE container_id IN (
            SELECT c.id FROM containers c
            JOIN freight_bookings b ON b.id = c.freight_booking_id
            WHERE b.customer_id = ANY(${customers}::uuid[])
               OR b.shipper_id = ANY(${shippers}::uuid[])
               OR b.consignee_id = ANY(${consignees}::uuid[])
               OR b.voyage_id = ANY(${voyages}::uuid[])
               OR b.created_by_user_id = ${userId}::uuid
               OR b.cancelled_by_user_id = ${userId}::uuid
          )`;
      }
      await tx.$executeRaw`
        DELETE FROM tracking_events
        WHERE container_id IN (
          SELECT c.id FROM containers c
          JOIN freight_bookings b ON b.id = c.freight_booking_id
          WHERE b.customer_id = ANY(${customers}::uuid[])
             OR b.shipper_id = ANY(${shippers}::uuid[])
             OR b.consignee_id = ANY(${consignees}::uuid[])
             OR b.voyage_id = ANY(${voyages}::uuid[])
             OR b.created_by_user_id = ${userId}::uuid
             OR b.cancelled_by_user_id = ${userId}::uuid
        )`;
      await tx.$executeRaw`
        DELETE FROM container_tracking_states
        WHERE container_id IN (
          SELECT c.id FROM containers c
          JOIN freight_bookings b ON b.id = c.freight_booking_id
          WHERE b.customer_id = ANY(${customers}::uuid[])
             OR b.shipper_id = ANY(${shippers}::uuid[])
             OR b.consignee_id = ANY(${consignees}::uuid[])
             OR b.voyage_id = ANY(${voyages}::uuid[])
             OR b.created_by_user_id = ${userId}::uuid
             OR b.cancelled_by_user_id = ${userId}::uuid
        )`;
      await tx.$executeRaw`
        DELETE FROM containers
        WHERE freight_booking_id IN (
          SELECT id FROM freight_bookings
          WHERE customer_id = ANY(${customers}::uuid[])
             OR shipper_id = ANY(${shippers}::uuid[])
             OR consignee_id = ANY(${consignees}::uuid[])
             OR voyage_id = ANY(${voyages}::uuid[])
             OR created_by_user_id = ${userId}::uuid
             OR cancelled_by_user_id = ${userId}::uuid
        )`;
    }
    await tx.$executeRaw`
      DELETE FROM doc_tasks
      WHERE freight_booking_id IN (
        SELECT id FROM freight_bookings
        WHERE customer_id = ANY(${customers}::uuid[])
           OR shipper_id = ANY(${shippers}::uuid[])
           OR consignee_id = ANY(${consignees}::uuid[])
           OR voyage_id = ANY(${voyages}::uuid[])
           OR created_by_user_id = ${userId}::uuid
           OR cancelled_by_user_id = ${userId}::uuid
      )`;
    await tx.$executeRaw`
      DELETE FROM freight_bookings
      WHERE customer_id = ANY(${customers}::uuid[])
         OR shipper_id = ANY(${shippers}::uuid[])
         OR consignee_id = ANY(${consignees}::uuid[])
         OR voyage_id = ANY(${voyages}::uuid[])
         OR created_by_user_id = ${userId}::uuid
         OR cancelled_by_user_id = ${userId}::uuid`;
  } finally {
    await tx.$executeRawUnsafe(`ALTER TABLE "freight_booking_field_changes" ENABLE TRIGGER "freight_booking_field_changes_append_only"`);
    await tx.$executeRawUnsafe(`ALTER TABLE "doc_task_field_changes" ENABLE TRIGGER "doc_task_field_changes_append_only"`);
  }
}

async function deleteVoyageReplacements(
  tx: OwnerTransaction,
  allocationIds: string[],
  voyageIds: string[],
): Promise<void> {
  if (allocationIds.length === 0 && voyageIds.length === 0) {
    return;
  }
  const allocations = allocationIds.length > 0 ? allocationIds : ["00000000-0000-0000-0000-000000000000"];
  const voyages = voyageIds.length > 0 ? voyageIds : ["00000000-0000-0000-0000-000000000000"];
  await tx.$executeRaw`
    DELETE FROM allocation_voyage_replacements
    WHERE allocation_id = ANY(${allocations}::uuid[])
       OR previous_voyage_id = ANY(${voyages}::uuid[])
       OR new_voyage_id = ANY(${voyages}::uuid[])
  `;
}

export async function deleteUserByEmail(email: string): Promise<void> {
  await withHistoryUnlocked(async (tx) => {
    const user = await tx.user.findUnique({ where: { email } });
    if (!user) {
      return;
    }
    await tx.securityAuditEvent.deleteMany({
      where: { OR: [{ actorUserId: user.id }, { targetId: user.id }] },
    });
    await tx.refreshToken.updateMany({
      where: { userId: user.id },
      data: { replacedById: null },
    });
    await tx.refreshToken.deleteMany({ where: { userId: user.id } });
    await deleteFreightBookings(tx, { customers: [], shippers: [], consignees: [], voyages: [], userId: user.id });
    await deleteVoyageCutoffs(tx, { voyages: [], userId: user.id });
    await tx.idempotencyRecord.deleteMany({ where: { userId: user.id } });
    await tx.allocationEvent.deleteMany({ where: { actorUserId: user.id } });
    await tx.$executeRaw`DELETE FROM allocation_voyage_replacements WHERE actor_user_id = ${user.id}::uuid`;
    const bookings = await tx.actualBooking.findMany({
      where: { OR: [{ createdByUserId: user.id }, { cancelledByUserId: user.id }] },
      select: { id: true },
    });
    const bookingIds = bookings.map((booking) => booking.id);
    if (bookingIds.length > 0) {
      const linked = await tx.allocation.findMany({
        where: { actualBookingId: { in: bookingIds } },
        select: { id: true },
      });
      const allocationIds = linked.map((allocation) => allocation.id);
      await deleteVoyageReplacements(tx, allocationIds, []);
      if (allocationIds.length > 0) {
        await tx.actualBookingReduction.deleteMany({ where: { allocationId: { in: allocationIds } } });
        await tx.allocationEvent.deleteMany({ where: { allocationId: { in: allocationIds } } });
        await tx.allocation.deleteMany({ where: { id: { in: allocationIds } } });
      }
      await tx.actualBookingReduction.deleteMany({ where: { actualBookingId: { in: bookingIds } } });
      await tx.actualBookingEvent.deleteMany({ where: { actualBookingId: { in: bookingIds } } });
      await tx.actualBooking.deleteMany({ where: { initiatedByActualBookingId: { in: bookingIds } } });
      await tx.actualBooking.deleteMany({ where: { id: { in: bookingIds } } });
    }
    await tx.user.delete({ where: { id: user.id } });
  });
}

// Login admission stays 30 requests per IP per 15 minutes. E2E files share Redis DB 0
// and all log in from the loopback address, so each file clears only those counters
// before its own logins. Key strings match abuseIpKey(); this file does not import
// the Redis client module, because the client unit test mocks that module.
await clearLoopbackLoginCounters();

async function clearLoopbackLoginCounters(): Promise<void> {
  const { default: Redis } = await import("ioredis");
  const redis = new Redis({
    host: process.env.REDIS_HOST ?? "127.0.0.1",
    port: Number(process.env.REDIS_PORT ?? 6379),
    db: Number(process.env.REDIS_DB ?? 0),
    maxRetriesPerRequest: 1,
    lazyConnect: true,
    connectTimeout: 2000,
  });
  await redis.connect();
  try {
    await redis.del(
      "act:abuse:v1:ip:127.0.0.1",
      "act:abuse:v1:ip:::1",
      "act:abuse:v1:ip:::ffff:127.0.0.1",
    );
  } finally {
    await redis.quit();
  }
}
