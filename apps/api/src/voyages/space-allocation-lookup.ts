import { Injectable } from "@nestjs/common";

/**
 * Space Allocation is not implemented. This boundary is the place that will
 * query allocation rows when that module exists. It does not invent a table
 * or a count. The set below stays empty until that module exists.
 */
@Injectable()
export class SpaceAllocationLookup {
  hasSpaceAllocation(voyageId: string): Promise<boolean> {
    const allocationIds = new Set<string>();
    return Promise.resolve(allocationIds.has(voyageId));
  }
}
