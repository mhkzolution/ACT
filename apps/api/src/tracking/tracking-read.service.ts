import { Injectable, NotFoundException, OnModuleDestroy } from "@nestjs/common";
import pg from "pg";
import { parseEnv } from "../config/env.schema";
import { deriveBookingEta, type BookingEta } from "./booking-eta";

const BOOKING_NOT_FOUND = { statusCode: 404, message: "Freight Booking not found" };
const CONTAINER_NOT_FOUND = { statusCode: 404, message: "Container not found" };

type BookingRow = {
  id: string;
  bookingNumber: string | null;
  status: "draft" | "cancelled";
  customerCode: string;
  customerCompanyName: string;
  voyageNumber: string;
  updatedAt: Date;
};

type ContainerRow = {
  id: string;
  freightBookingId: string;
  containerNumberOriginal: string;
  containerNumberNormalized: string;
  eta: Date | null;
  trackingStatus: string | null;
  version: number;
  delayed: boolean;
  updatedAt: Date;
  stateUpdatedAt: Date | null;
};

type EventRow = {
  id: string;
  containerId: string;
  source: string;
  occurredAt: Date;
  receivedAt: Date;
  payload: unknown;
  processingStatus: string;
  createdAt: Date;
  actorUserId: string;
};

export type TrackingContainer = {
  id: string;
  containerNumberOriginal: string;
  containerNumberNormalized: string;
  trackingStatus: string | null;
  eta: string | null;
  delayed: boolean;
  version: number;
  events?: TrackingEventItem[];
};

export type TrackingEventItem = {
  id: string;
  source: string;
  occurredAt: string;
  receivedAt: string;
  payload: unknown;
  processingStatus: string;
  createdAt: string;
  actorUserId: string;
  proposals: TrackingProposalItem[];
  reviewHistory: TrackingReviewItem[];
};

export type TrackingProposalItem = {
  id: string;
  proposalStatus: string;
  versions: Array<{
    id: string;
    eta: string | null;
    trackingStatus: string | null;
    locationText: string | null;
    vesselId: string | null;
    voyageId: string | null;
  }>;
  decisions: Array<{
    id: string;
    applied: boolean;
    historicalOnly: boolean;
    retroactive: boolean;
    reason: string;
  }>;
};

export type TrackingReviewItem = {
  id: string;
  reasonCode: string;
  reason: string;
};

export type TrackingBooking = {
  id: string;
  bookingNumber: string | null;
  status: "draft" | "cancelled";
  customerCode: string;
  customerCompanyName: string;
  voyageNumber: string;
  bookingEta: BookingEta;
  containers: TrackingContainer[];
};

@Injectable()
export class TrackingReadService implements OnModuleDestroy {
  private readonly pool = new pg.Pool({ connectionString: parseEnv(process.env).DATABASE_URL, max: 4 });

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async list(query: { q?: string; page: number; limit: number }): Promise<{
    items: TrackingBooking[];
    page: number;
    limit: number;
    total: number;
  }> {
    const pattern = query.q ? likePattern(query.q.trim()) : null;
    const where = `WHERE ($1::text IS NULL OR b.booking_number ILIKE $1 ESCAPE '\\')`;
    const total = await this.pool.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM freight_bookings b ${where}`,
      [pattern],
    );
    const bookings = await this.pool.query<BookingRow>(
      `${BOOKING_SELECT} ${where} ORDER BY b.created_at DESC, b.id ASC LIMIT $2 OFFSET $3`,
      [pattern, query.limit, (query.page - 1) * query.limit],
    );
    const items = await this.withContainers(bookings.rows, false);
    return {
      items,
      page: query.page,
      limit: query.limit,
      total: Number(total.rows[0]?.total ?? 0),
    };
  }

  async booking(id: string): Promise<TrackingBooking> {
    const bookings = await this.pool.query<BookingRow>(`${BOOKING_SELECT} WHERE b.id = $1`, [id]);
    const booking = bookings.rows[0];
    if (!booking) {
      throw new NotFoundException(BOOKING_NOT_FOUND);
    }
    const [item] = await this.withContainers([booking], true);
    if (!item) {
      throw new NotFoundException(BOOKING_NOT_FOUND);
    }
    return item;
  }

  async timeline(containerId: string): Promise<{ containerId: string; version: number; events: TrackingEventItem[] }> {
    const found = await this.pool.query<{ id: string; version: number }>(
      `SELECT id, version FROM containers WHERE id = $1`,
      [containerId],
    );
    const container = found.rows[0];
    if (!container) {
      throw new NotFoundException(CONTAINER_NOT_FOUND);
    }
    const events = await this.eventsFor([containerId]);
    return { containerId, version: container.version, events: events.get(containerId) ?? [] };
  }

  private async withContainers(bookings: BookingRow[], includeEvents: boolean): Promise<TrackingBooking[]> {
    if (bookings.length === 0) {
      return [];
    }
    const ids = bookings.map((booking) => booking.id);
    const containers = await this.pool.query<ContainerRow>(
      `SELECT c.id,
              c.freight_booking_id AS "freightBookingId",
              c.container_number_original AS "containerNumberOriginal",
              c.container_number_normalized AS "containerNumberNormalized",
              c.version,
              s.eta,
              s.tracking_status AS "trackingStatus",
              c.updated_at AS "updatedAt",
              s.updated_at AS "stateUpdatedAt",
              CASE
                WHEN s.eta IS NOT NULL
                 AND now() >= s.eta + interval '24 hours'
                 AND s.tracking_status IS DISTINCT FROM 'Arrived'
                 AND s.tracking_status IS DISTINCT FROM 'Completed'
                THEN true
                ELSE false
              END AS delayed
       FROM containers c
       LEFT JOIN container_tracking_states s ON s.container_id = c.id
       WHERE c.freight_booking_id = ANY($1::uuid[])
       ORDER BY c.created_at ASC, c.id ASC`,
      [ids],
    );
    const events = includeEvents ? await this.eventsFor(containers.rows.map((row) => row.id)) : new Map();
    const byBooking = new Map<string, TrackingContainer[]>();
    for (const row of containers.rows) {
      const list = byBooking.get(row.freightBookingId) ?? [];
      list.push({
        id: row.id,
        containerNumberOriginal: row.containerNumberOriginal,
        containerNumberNormalized: row.containerNumberNormalized,
        trackingStatus: row.trackingStatus,
        eta: row.eta ? row.eta.toISOString() : null,
        delayed: row.delayed,
        version: row.version,
        ...(includeEvents ? { events: events.get(row.id) ?? [] } : {}),
      });
      byBooking.set(row.freightBookingId, list);
    }
    return bookings.map((booking) => {
      const bookingContainers = byBooking.get(booking.id) ?? [];
      return {
        id: booking.id,
        bookingNumber: booking.bookingNumber,
        status: booking.status,
        customerCode: booking.customerCode,
        customerCompanyName: booking.customerCompanyName,
        voyageNumber: booking.voyageNumber,
        bookingEta: deriveBookingEta(bookingContainers.map((container) => (container.eta ? new Date(container.eta) : null))),
        containers: bookingContainers,
      };
    });
  }

  private async eventsFor(containerIds: string[]): Promise<Map<string, TrackingEventItem[]>> {
    const grouped = new Map<string, TrackingEventItem[]>();
    if (containerIds.length === 0) {
      return grouped;
    }
    const rows = await this.pool.query<EventRow>(
      `SELECT id,
              container_id AS "containerId",
              source,
              occurred_at AS "occurredAt",
              received_at AS "receivedAt",
              payload,
              processing_status AS "processingStatus",
              created_at AS "createdAt",
              actor_user_id AS "actorUserId"
       FROM tracking_events
       WHERE container_id = ANY($1::uuid[])
       ORDER BY occurred_at ASC, received_at ASC, id ASC`,
      [containerIds],
    );
    const eventIds = rows.rows.map((row) => row.id);
    const proposals = await this.proposalsFor(eventIds);
    const reviews = await this.reviewsFor(eventIds);
    for (const row of rows.rows) {
      const list = grouped.get(row.containerId) ?? [];
      list.push({
        id: row.id,
        source: row.source,
        occurredAt: row.occurredAt.toISOString(),
        receivedAt: row.receivedAt.toISOString(),
        payload: row.payload,
        processingStatus: row.processingStatus,
        createdAt: row.createdAt.toISOString(),
        actorUserId: row.actorUserId,
        proposals: proposals.get(row.id) ?? [],
        reviewHistory: reviews.get(row.id) ?? [],
      });
      grouped.set(row.containerId, list);
    }
    return grouped;
  }

  private async proposalsFor(eventIds: string[]): Promise<Map<string, TrackingProposalItem[]>> {
    const grouped = new Map<string, TrackingProposalItem[]>();
    if (eventIds.length === 0) {
      return grouped;
    }
    const versions = await this.pool.query<{
      proposalId: string;
      eventId: string;
      proposalStatus: string;
      versionId: string;
      eta: Date | null;
      trackingStatus: string | null;
      locationText: string | null;
      vesselId: string | null;
      voyageId: string | null;
    }>(
      `SELECT proposal.id AS "proposalId",
              proposal.original_event_id AS "eventId",
              proposal.proposal_status AS "proposalStatus",
              version.id AS "versionId",
              version.eta,
              version.tracking_status AS "trackingStatus",
              version.location_text AS "locationText",
              version.vessel_id AS "vesselId",
              version.voyage_id AS "voyageId"
       FROM tracking_proposals AS proposal
       JOIN proposal_versions AS version ON version.tracking_proposal_id = proposal.id
       WHERE proposal.original_event_id = ANY($1::uuid[])
       ORDER BY proposal.created_at, version.created_at`,
      [eventIds],
    );
    const decisions = await this.pool.query<{
      proposalId: string;
      id: string;
      applied: boolean;
      historicalOnly: boolean;
      retroactive: boolean;
      reason: string;
    }>(
      `SELECT proposal.id AS "proposalId",
              decision.id,
              decision.applied,
              decision.historical_only AS "historicalOnly",
              decision.retroactive,
              decision.reason
       FROM approval_decisions AS decision
       JOIN proposal_versions AS version ON version.id = decision.proposal_version_id
       JOIN tracking_proposals AS proposal ON proposal.id = version.tracking_proposal_id
       WHERE proposal.original_event_id = ANY($1::uuid[])
       ORDER BY decision.created_at`,
      [eventIds],
    );
    for (const row of versions.rows) {
      const list = grouped.get(row.eventId) ?? [];
      let proposal = list.find((item) => item.id === row.proposalId);
      if (!proposal) {
        proposal = {
          id: row.proposalId,
          proposalStatus: row.proposalStatus,
          versions: [],
          decisions: decisions.rows
            .filter((decision) => decision.proposalId === row.proposalId)
            .map((decision) => ({
              id: decision.id,
              applied: decision.applied,
              historicalOnly: decision.historicalOnly,
              retroactive: decision.retroactive,
              reason: decision.reason,
            })),
        };
        list.push(proposal);
        grouped.set(row.eventId, list);
      }
      proposal.versions.push({
        id: row.versionId,
        eta: row.eta ? row.eta.toISOString() : null,
        trackingStatus: row.trackingStatus,
        locationText: row.locationText,
        vesselId: row.vesselId,
        voyageId: row.voyageId,
      });
    }
    return grouped;
  }

  private async reviewsFor(eventIds: string[]): Promise<Map<string, TrackingReviewItem[]>> {
    const grouped = new Map<string, TrackingReviewItem[]>();
    if (eventIds.length === 0) {
      return grouped;
    }
    const rows = await this.pool.query<{ id: string; eventId: string; reasonCode: string; reason: string }>(
      `SELECT id, tracking_event_id AS "eventId", reason_code AS "reasonCode", reason
       FROM tracking_event_review_history
       WHERE tracking_event_id = ANY($1::uuid[])
       ORDER BY created_at, id`,
      [eventIds],
    );
    for (const row of rows.rows) {
      const list = grouped.get(row.eventId) ?? [];
      list.push({ id: row.id, reasonCode: row.reasonCode, reason: row.reason });
      grouped.set(row.eventId, list);
    }
    return grouped;
  }
}

const BOOKING_SELECT = `
  SELECT b.id,
         b.booking_number AS "bookingNumber",
         b.status,
         b.updated_at AS "updatedAt",
         c.code AS "customerCode",
         c.company_name AS "customerCompanyName",
         v.voyage_number AS "voyageNumber"
  FROM freight_bookings b
  JOIN customers c ON c.id = b.customer_id
  JOIN voyages v ON v.id = b.voyage_id
`;

function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}
