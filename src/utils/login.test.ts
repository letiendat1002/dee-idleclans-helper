import { describe, expect, it, vi } from 'vitest';
import { loginWithRetry } from './login.js';

describe('loginWithRetry', () => {
  it('retries a DNS failure and succeeds on the next attempt', async () => {
    const login = vi
      .fn()
      .mockRejectedValueOnce(new Error('getaddrinfo EAI_AGAIN discord.com'))
      .mockResolvedValueOnce({ tag: 'bot' });
    const sleep = vi.fn(async () => undefined);

    await loginWithRetry(login, 5, sleep);

    expect(login).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(5_000);
  });

  it('gives up after the last attempt and rethrows, so the caller can exit', async () => {
    const login = vi.fn(async () => {
      throw new Error('getaddrinfo EAI_AGAIN discord.com');
    });
    const sleep = vi.fn(async () => undefined);

    await expect(loginWithRetry(login, 3, sleep)).rejects.toThrow('EAI_AGAIN');

    expect(login).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('does not sleep when the first login works', async () => {
    const sleep = vi.fn(async () => undefined);

    await loginWithRetry(async () => ({ tag: 'bot' }), 5, sleep);

    expect(sleep).not.toHaveBeenCalled();
  });
});
