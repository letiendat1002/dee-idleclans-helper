import { describe, it, expect } from 'vitest';

import type { Claim, Finding } from './patterns.js';
import { renderBody, renderDm, renderPublic, type InsightSubject } from './render.js';

/** The moment the pinned range_low card was found. */
const FOUND_AT = new Date('2026-11-08T12:00:00Z');

/** Every claim kind the renderer must carry. */
const KINDS: Claim['kind'][] = [
  'range_low',
  'range_high',
  'percentile',
  'isolated',
  'volume',
  'new_low',
  'new_high',
  'streak',
];

/** A subject for Iron ore, the item every pinned string names. */
function subject(overrides: Partial<InsightSubject> = {}): InsightSubject {
  return {
    name: 'Iron ore',
    period: '30d',
    buckets: 37,
    windowDays: 37,
    price: 48,
    ret: -0.05,
    multiple: null,
    unitsPerHour: 100,
    rangePos: 0.04,
    pctRank: 0.04,
    ...overrides,
  };
}

/** The pattern each claim kind belongs to, so a fixture never lies about it. */
const PATTERNS: Record<Claim['kind'], Finding['pattern']> = {
  range_low: 'history_position',
  range_high: 'history_position',
  percentile: 'history_position',
  isolated: 'isolated_move',
  volume: 'volume_regime',
  new_low: 'timeline_event',
  new_high: 'timeline_event',
  streak: 'timeline_event',
};

/** A finding of one claim kind about Iron ore. */
function finding(kind: Claim['kind'], overrides: Partial<Finding> = {}): Finding {
  const value = kind === 'volume' ? 130 : kind === 'streak' ? 4 : 48;
  const claim: Claim = { kind, value, windowBuckets: 37, windowDays: 37 };
  return {
    itemId: 1,
    pattern: PATTERNS[kind],
    significance: 0.5,
    claim,
    foundAt: FOUND_AT,
    score: 0.5,
    ...overrides,
  };
}

describe('renderBody', () => {
  it('renders the pinned range_low card character for character', () => {
    expect(renderBody(finding('range_low'), subject())).toBe(
      'Lowest in 37 days · Iron ore\n' +
        '48g · 8 Nov · 4% of its 37-day range\n' +
        '37d window · 37 buckets · method v2',
    );
  });

  it('renders the pinned volume card character for character', () => {
    const volume = finding('volume', {
      claim: { kind: 'volume', value: 130, windowBuckets: 6, windowDays: 6 },
    });

    expect(
      renderBody(volume, subject({ buckets: 6, windowDays: 6, ret: -0.2, unitsPerHour: 130 })),
    ).toBe(
      'Trade average fell to 48g · Iron ore\n' +
        '3,120 a day over the previous six days\n' +
        '6d window · 6 buckets · method v2',
    );
  });

  it('renders exactly three non-empty lines for every claim kind', () => {
    for (const kind of KINDS) {
      const lines = renderBody(finding(kind), subject()).split('\n');

      expect(lines).toHaveLength(3);
      expect(lines.every((line) => line.length > 0)).toBe(true);
      expect(lines[2]).toMatch(/^\d+d window · \d+ buckets · method v2$/);
    }
  });

  it('renders state kinds with the duration first and event kinds in the past tense', () => {
    const STATE: Claim['kind'][] = ['range_low', 'range_high', 'percentile'];
    const EVENT: Claim['kind'][] = ['isolated', 'volume', 'new_low', 'new_high', 'streak'];

    for (const kind of STATE) {
      expect(renderBody(finding(kind), subject()).split('\n')[0]).toMatch(/ · Iron ore$/);
      expect(renderBody(finding(kind), subject()).split('\n')[0]).not.toMatch(/^Trade average/);
    }
    for (const kind of EVENT) {
      expect(renderBody(finding(kind), subject()).split('\n')[0]).toMatch(/^Trade average /);
      expect(renderBody(finding(kind), subject()).split('\n')[0]).toMatch(/ · Iron ore$/);
    }
  });

  it('says weekly, never daily, on a yearly window and never claims 90 days', () => {
    const text = renderBody(
      finding('range_low'),
      subject({ period: '1y', windowDays: 84, buckets: 13 }),
    );

    expect(text).toContain('weekly');
    expect(text).not.toContain('daily');
    expect(text).not.toContain('90');
  });

  it('keeps the date on line 2 when the price is unknown, without leaking a null', () => {
    const text = renderBody(finding('range_low'), subject({ price: null }));

    expect(text.split('\n')[1]).toContain('8 Nov');
    expect(text).not.toMatch(/null|NaN|undefined/);
  });

  it('leaves the percentile share out when the rank is unknown instead of inventing one', () => {
    const text = renderBody(finding('percentile'), subject({ pctRank: undefined }));
    const [, evidence] = text.split('\n');

    expect(text.split('\n')).toHaveLength(3);
    expect(evidence).not.toContain('%');
    expect(text).not.toMatch(/null|undefined/);
  });

  it('writes a fractional price with its separator and a zero without a space', () => {
    expect(renderBody(finding('range_low'), subject({ price: 1234.5 }))).toContain('1,234.5g');

    const zero = renderBody(finding('range_low'), subject({ price: 0 }));
    expect(zero).toContain('0g');
    expect(zero).not.toContain('0 g');
  });
});

describe('renderPublic', () => {
  it('puts the fact and the evidence in the description and the footer in the footer', () => {
    const found = finding('range_low', { foundAt: new Date('2026-11-29T09:00:00Z') });
    const item = subject();
    const { embeds } = renderPublic(found, item);

    expect(embeds).toHaveLength(1);

    const data = embeds[0].toJSON();
    const lines = renderBody(found, item).split('\n');

    expect(data.title).toBe('Market Insights — 29 Nov');
    expect(data.description).toContain(lines[0]);
    expect(data.description).toContain(lines[1]);
    expect(data.description).not.toContain(lines[2]);
    expect(data.footer?.text).toBe(lines[2]);
  });
});

describe('renderDm', () => {
  it('carries the body with no embed chrome and no bold markers', () => {
    const found = finding('range_low');
    const item = subject();
    const { content } = renderDm(found, item);

    expect(content).toContain(renderBody(found, item));
    expect(content).not.toContain('**');
    expect(content).not.toContain('Market Insights');
    expect(content).not.toContain('Embed');
  });
});

describe('the copy contract', () => {
  const BANNED = [
    'ask',
    'bid',
    'score',
    'pct',
    'z-score',
    'bucket_at',
    'method_version',
    'significance',
    'null',
    'NaN',
    'undefined',
    'Infinity',
    'buy',
    'sell',
    'invest',
    'profit',
    'should',
  ];

  const VIETNAMESE = /[àáảãạăâđêôơưÀÁẢÃẠĂÂĐÊÔƠƯ]/;

  it('renders no banned word, database name or Vietnamese diacritic for any kind', () => {
    for (const kind of KINDS) {
      const found = finding(kind);
      const item = subject();
      const data = renderPublic(found, item).embeds[0].toJSON();
      const text = [
        renderBody(found, item),
        renderDm(found, item).content,
        data.title,
        data.description,
        data.footer?.text,
        data.author?.name,
      ]
        .join('\n')
        .toLowerCase();

      for (const word of BANNED) expect(text).not.toContain(word.toLowerCase());
      expect(text).not.toMatch(VIETNAMESE);
    }
  });

  it('never says traded about a number that is not a volume claim', () => {
    for (const kind of KINDS) {
      const body = renderBody(finding(kind), subject());

      if (kind === 'volume') expect(body).toContain('a day');
      else expect(body).not.toContain('traded');
    }
  });
});

describe('the copy a published card ships', () => {
  /** A Vietnamese letter, in either case: the card is written in English. */
  const VIETNAMESE = /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/;

  /** A word that turns a fact into advice. */
  const ADVICE = /\b(buy|sell now|should|recommend|advice|profit|guaranteed|best time)\b/i;

  /** A card the engine can publish: the claims it carries and the subject of each. */
  interface Card {
    name: string;
    claims: Array<[Finding, InsightSubject]>;
  }

  /** One card per pattern, plus the card that carries two claims. */
  const CARDS: Card[] = [
    { name: 'history_position, range_low', claims: [[finding('range_low'), subject()]] },
    {
      name: 'history_position, range_high',
      claims: [[finding('range_high'), subject({ rangePos: 0.96 })]],
    },
    {
      name: 'isolated_move',
      claims: [[finding('isolated'), subject({ multiple: 2.6 })]],
    },
    {
      name: 'volume_regime',
      claims: [[finding('volume'), subject({ ret: -0.2, unitsPerHour: 130 })]],
    },
    { name: 'timeline_event, new_low', claims: [[finding('new_low'), subject()]] },
    { name: 'timeline_event, streak', claims: [[finding('streak'), subject()]] },
    {
      name: 'two claims',
      claims: [
        [finding('range_low'), subject()],
        [finding('isolated'), subject({ multiple: 2.6 })],
      ],
    },
  ];

  /**
   * Every string a published card shows the reader.
   *
   * The title, the description, the footer and the author line are the whole
   * card, so a word that hides in any of them is caught. A card may carry more
   * than one claim -- the preview posts a day's claims in one message -- so the
   * strings of every claim are read together.
   */
  function cardText(card: Card): string {
    return card.claims
      .map(([found, item]) => {
        const data = renderPublic(found, item).embeds[0].toJSON();
        return [
          data.title ?? '',
          data.description ?? '',
          data.footer?.text ?? '',
          data.author?.name ?? '',
        ].join('\n');
      })
      .join('\n');
  }

  it.each(CARDS)('speaks no Vietnamese in the $name card', (card) => {
    expect(cardText(card)).not.toMatch(VIETNAMESE);
  });

  it.each(CARDS)('gives no advice in the $name card', (card) => {
    expect(cardText(card)).not.toMatch(ADVICE);
  });
});

describe('a price is said once', () => {
  it('does not repeat a price the headline already carries', () => {
    for (const kind of KINDS) {
      const body = renderBody(finding(kind), subject());

      expect(body.split('48g').length - 1, kind).toBe(1);
    }
  });
});
