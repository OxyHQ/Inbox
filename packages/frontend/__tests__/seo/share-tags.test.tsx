/** What a shared inbo.sh link and a search result call the site. */

import { renderToStaticMarkup } from 'react-dom/server';

import Root from '@/app/+html';

jest.mock('expo-router/html', () => ({
  ScrollViewStyleReset: () => null,
  useServerDocumentContext: () => ({}),
}));
jest.mock('@oxy.so/bloom/fonts', () => ({ BloomFontHead: () => null }));
jest.mock('@oxy.so/bloom/theme', () => ({ BloomThemeHead: () => null }));
jest.mock('@/constants/theme-bootstrap', () => ({ INBOX_THEME_BOOTSTRAP: {} }));

test('the share title is the page title, under the site name Inbosh', () => {
  const html = renderToStaticMarkup(<Root>{null}</Root>);
  const title = 'Inbosh: email client for the web and Android | Oxy';

  expect(html).toContain(`<title>${title}</title>`);
  expect(html).toContain(`<meta property="og:title" content="${title}"/>`);
  expect(html).toContain(`<meta name="twitter:title" content="${title}"/>`);
  expect(html).toContain('<meta property="og:site_name" content="Inbosh"/>');
});
