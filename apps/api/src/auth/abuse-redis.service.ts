import { Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { parseEnv } from "../config/env.schema";
import type { AbuseRedisState } from "./abuse-recovery";
import {
  AbuseRedisStore,
  type AbuseEmailKey,
  type EmailAdmission,
  type EmailWrite,
  type IpAdmission,
} from "./abuse-redis";

@Injectable()
export class AbuseRedisService implements OnModuleInit, OnModuleDestroy {
  private store?: AbuseRedisStore;

  async onModuleInit(): Promise<void> {
    try {
      const redis = parseEnv(process.env).redis;
      this.store = redis ? await AbuseRedisStore.connect(redis) : AbuseRedisStore.unconfigured();
    } catch {
      this.store = AbuseRedisStore.unconfigured();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.store?.close();
  }

  get state(): AbuseRedisState {
    return this.store?.state ?? "STARTING";
  }

  checkAndRecordIpRequest(clientIp: string, nowMs: number): Promise<IpAdmission> {
    if (!this.store) {
      return Promise.resolve({ status: "unavailable" });
    }
    return this.store.checkAndRecordIpRequest(clientIp, nowMs);
  }

  getEmailAdmissionSequence(input: {
    active: AbuseEmailKey;
    previous?: AbuseEmailKey;
    nowMs: number;
  }): Promise<EmailAdmission> {
    if (!this.store) {
      return Promise.resolve({ status: "unavailable" });
    }
    return this.store.getEmailAdmissionSequence(input);
  }

  recordEmailFailure(input: {
    active: AbuseEmailKey;
    previous?: AbuseEmailKey;
    nowMs: number;
  }): Promise<EmailWrite> {
    if (!this.store) {
      return Promise.resolve({ status: "unavailable" });
    }
    return this.store.recordEmailFailure(input);
  }

  resetEmailFailures(input: { active: AbuseEmailKey; previous?: AbuseEmailKey }): Promise<EmailWrite> {
    if (!this.store) {
      return Promise.resolve({ status: "unavailable" });
    }
    return this.store.resetEmailFailures(input);
  }
}
