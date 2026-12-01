import { hash, parseOptions, verify } from "@node-rs/argon2";

export const ARGON2_MEMORY_KIB = 19 * 1024;
export const ARGON2_ITERATIONS = 2;
export const ARGON2_PARALLELISM = 1;

const ARGON2ID = 2;
const ARGON2_VERSION_19 = 1;
const OUTPUT_BYTES = 32;

const options = {
  // 2 is Argon2id. The library exposes it as a const enum, which isolatedModules cannot import.
  algorithm: ARGON2ID,
  version: ARGON2_VERSION_19,
  memoryCost: ARGON2_MEMORY_KIB,
  timeCost: ARGON2_ITERATIONS,
  parallelism: ARGON2_PARALLELISM,
  outputLen: OUTPUT_BYTES,
};

export async function hashPassword(password: string): Promise<string> {
  return hash(password, options);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  if (!approvedParameters(passwordHash)) {
    return false;
  }
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

function approvedParameters(passwordHash: string): boolean {
  try {
    const parsed = parseOptions(passwordHash);
    return (
      parsed.algorithm === ARGON2ID &&
      parsed.version === ARGON2_VERSION_19 &&
      parsed.memoryCost === ARGON2_MEMORY_KIB &&
      parsed.timeCost === ARGON2_ITERATIONS &&
      parsed.parallelism === ARGON2_PARALLELISM &&
      parsed.outputLen === OUTPUT_BYTES
    );
  } catch {
    return false;
  }
}
