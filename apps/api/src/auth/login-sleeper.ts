export const LOGIN_SLEEPER = Symbol("LOGIN_SLEEPER");

export type LoginSleeper = (delayMs: number) => Promise<void>;

export const realLoginSleeper: LoginSleeper = (delayMs) => {
  if (delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
};
