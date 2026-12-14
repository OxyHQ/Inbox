/** The entity graph the public home page declares, shared in shape across Oxy products. */

import { HOME_PAGE_TITLE } from '@/constants/home-landing';
import { HOME_STRUCTURED_DATA } from '@/constants/home-structured-data';

const graph = HOME_STRUCTURED_DATA['@graph'] as Record<string, unknown>[];
const node = (id: string) => graph.find((entry) => entry['@id'] === id);
const OXY = { '@id': 'https://oxy.so/#organization' };

test('Oxy is named once, and referenced only by @id', () => {
  expect(node(OXY['@id'])).toEqual({
    '@type': 'Organization',
    ...OXY,
    name: 'Oxy',
    legalName: 'Oxy Platforms, Inc.',
    url: 'https://oxy.so/',
  });
  expect(node('https://inbo.sh/#organization')).toMatchObject({
    name: 'Inbosh',
    alternateName: 'Inbosh by Oxy',
    parentOrganization: OXY,
    sameAs: ['https://github.com/OxyHQ/Inbox', 'https://oxy.so/apps/inbox/'],
  });
  expect(node('https://inbo.sh/#app')).toMatchObject({ publisher: OXY });
});

test('the app claims no price or rating', () => {
  const app = node('https://inbo.sh/#app');
  expect(app).not.toHaveProperty('offers');
  expect(app).not.toHaveProperty('aggregateRating');
});

test('the title says what the product is', () => {
  expect(HOME_PAGE_TITLE).toBe('Inbosh: email client for the web and Android | Oxy');
});
