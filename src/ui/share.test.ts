import { describe, it, expect, vi, beforeEach } from 'vitest';

const { check, safeReply } = vi.hoisted(() => ({ check: vi.fn(), safeReply: vi.fn() }));

vi.mock('../utils/RateLimiter.js', () => ({ rateLimiter: { check } }));
vi.mock('./reply.js', () => ({ safeReply }));

import { postToChannel } from './share.js';

/** A guild channel the bot may post in, with the member's own permissions injected. */
function interactionWith(memberCanSend: boolean): {
  interaction: {
    user: { id: string };
    client: { user: { id: string } };
    memberPermissions: { has(flag: bigint): boolean };
    channel: Record<string, unknown>;
    deferReply: ReturnType<typeof vi.fn>;
    editReply: ReturnType<typeof vi.fn>;
  };
  send: ReturnType<typeof vi.fn>;
} {
  const send = vi.fn().mockResolvedValue(undefined);
  const channel = {
    id: 'channel-1',
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    send,
  };
  return {
    interaction: {
      user: { id: 'user-1' },
      client: { user: { id: 'bot' } },
      memberPermissions: { has: () => memberCanSend },
      channel,
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
    },
    send,
  };
}

const surface = { command: '/price', bucket: 'share' as const };
const render = (): Promise<{ embeds: never[] }> => Promise.resolve({ embeds: [] });

beforeEach(() => {
  vi.clearAllMocks();
  check.mockResolvedValue(undefined);
});

describe('postToChannel', () => {
  it('refuses when the clicking member may not speak in the channel', async () => {
    const { interaction, send } = interactionWith(false);

    await postToChannel(interaction as never, surface, 'card-1', render);

    expect(send).not.toHaveBeenCalled();
    expect(safeReply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ content: expect.stringContaining('need Send Messages') }),
    );
  });

  it('posts when both the member and the bot may speak there', async () => {
    const { interaction, send } = interactionWith(true);

    await postToChannel(interaction as never, surface, 'card-1', render);

    expect(send).toHaveBeenCalledTimes(1);
    expect(interaction.editReply).toHaveBeenCalledWith({ content: 'Posted in <#channel-1>.' });
  });
});
