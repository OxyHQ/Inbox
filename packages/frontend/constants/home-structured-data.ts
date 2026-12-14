/**
 * The public home page's JSON-LD. The Oxy node and the `@id` scheme are shared
 * by every Oxy product's home page; products reference Oxy by `@id` only.
 */

import { PRODUCT_DESCRIPTION, SOURCE_CODE_URL } from '@/constants/home-landing';

const OXY_ID = 'https://oxy.so/#organization';
const SITE_URL = 'https://inbo.sh/';
const BRAND_ID = `${SITE_URL}#organization`;

export const HOME_STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': OXY_ID,
      name: 'Oxy',
      legalName: 'Oxy Platforms, Inc.',
      url: 'https://oxy.so/',
    },
    {
      '@type': ['Organization', 'Brand'],
      '@id': BRAND_ID,
      name: 'Inbosh',
      alternateName: 'Inbosh by Oxy',
      url: SITE_URL,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE_URL}icon-512.png`,
        width: 512,
        height: 512,
      },
      description: PRODUCT_DESCRIPTION,
      parentOrganization: { '@id': OXY_ID },
      sameAs: [SOURCE_CODE_URL, 'https://oxy.so/apps/inbox/'],
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}#website`,
      name: 'Inbosh',
      url: SITE_URL,
      inLanguage: 'en',
      publisher: { '@id': BRAND_ID },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${SITE_URL}#app`,
      name: 'Inbosh',
      url: SITE_URL,
      applicationCategory: 'CommunicationApplication',
      operatingSystem: 'Web, Android',
      publisher: { '@id': OXY_ID },
      brand: { '@id': BRAND_ID },
    },
  ],
};
