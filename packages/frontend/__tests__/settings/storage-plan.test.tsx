/**
 * The storage screen labels a Plus account, and only labels it: the plan comes
 * from the server's quota answer (resolved there from Oxy's product-access
 * ledger) and gates nothing on the client.
 */

const mockQuota = jest.fn();
let sections: { key: string; rows: { key: string }[] }[] = [];

jest.mock('@oxy.so/bloom/loading', () => ({ Loading: () => null }));
jest.mock('@oxy.so/bloom/settings-modal', () => ({
  SettingsGeneralPage: (props: { sections: typeof sections }) => {
    sections = props.sections;
    return null;
  },
  SettingsValueField: () => null,
}));
jest.mock('@/hooks/queries/useQuota', () => ({ useQuota: () => ({ data: mockQuota() }) }));
jest.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en-US' }),
}));

import { render } from '@testing-library/react';
import { StorageSection } from '@/components/settings/sections/StorageSection';
import { QuotaUsageSchema } from '@/schemas/emailSchemas';

const rowKeys = () => sections.flatMap((section) => section.rows.map((row) => row.key));
const quota = { used: 1, limit: 100, percentage: 1 };

describe('storage plan label', () => {
  it('shows the plan row for a plus account', () => {
    mockQuota.mockReturnValue({ ...quota, plan: 'plus' });
    render(<StorageSection />);
    expect(rowKeys()).toContain('plan');
  });

  it.each(['free', 'pro', 'business', undefined])('shows no plan row for %s', (plan) => {
    mockQuota.mockReturnValue({ ...quota, plan });
    render(<StorageSection />);
    expect(rowKeys()).not.toContain('plan');
  });
});

describe('QuotaUsageSchema', () => {
  it('parses a server that does not send a plan, and one that sends a plan we do not know', () => {
    expect(QuotaUsageSchema.parse(quota).plan).toBeUndefined();
    expect(QuotaUsageSchema.parse({ ...quota, plan: 'ultra' }).plan).toBeUndefined();
    expect(QuotaUsageSchema.parse({ ...quota, plan: 'plus' }).plan).toBe('plus');
  });
});
