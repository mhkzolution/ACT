import { ConflictException } from "@nestjs/common";

export const DEADLOCK_ATTEMPTS = 3;

const DEADLOCK = { statusCode: 409, message: "Database deadlock", code: "DATABASE_DEADLOCK" };

export function isDeadlock(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "40P01";
}

export async function withDeadlockRetries<T>(work: () => Promise<T>, attempts = DEADLOCK_ATTEMPTS): Promise<T> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (!isDeadlock(error) || attempt === attempts) {
        if (isDeadlock(error)) {
          throw new ConflictException(DEADLOCK);
        }
        throw error;
      }
    }
  }
  throw new ConflictException(DEADLOCK);
}
