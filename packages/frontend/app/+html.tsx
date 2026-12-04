/**
 * Root HTML template for the web build.
 *
 * Owns the `<head>` of every statically-generated page. Per-route metadata
 * (title overrides, dynamic descriptions) is layered on top via
 * `<Head>` from `expo-router/head` inside each screen.
 *
 * Reference: https://docs.expo.dev/router/reference/static-rendering/#root-html
 */

import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';
import { BloomFontHead } from '@oxy.so/bloom/fonts';
import { BloomThemeHead } from '@oxy.so/bloom/theme';
import { INBOX_THEME_BOOTSTRAP } from '@/constants/theme-bootstrap';
import { HOME_LANDING_PREPAINT_CSS, HOME_LANDING_PREPAINT_SCRIPT } from '@/constants/home-landing';

const DEFAULT_TITLE = 'Inbosh by Oxy';
const DEFAULT_DESCRIPTION =
  'Inbosh by Oxy is an email client for the web and Android, with AI help for your inbox.';
const SITE_NAME = 'Inbosh by Oxy';
// Absolute, and a file the export actually contains: `/assets/images/icon.png`
// is not in dist/, so the SPA fallback answered with index.html and link
// previews showed no image.
const OG_IMAGE = 'https://inbo.sh/og-image-editorial.jpg?v=632c5c4b5c';
const OG_IMAGE_ALT = 'Two people exchange letters around a large blue Inbox emblem.';

export default function Root({ children }: PropsWithChildren) {
  // expo-router 58 renders static pages by streaming through React, and the
  // entry <script>s, the global stylesheet <link> and react-native-web's style
  // element arrive as `headNodes` / `bodyNodes`. A root that does not render
  // them exports an HTML page that never loads its JavaScript.
  const { htmlAttributes, bodyAttributes, headNodes, bodyNodes } = useServerDocumentContext();
  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />

        <title>{DEFAULT_TITLE}</title>
        <meta name="description" content={DEFAULT_DESCRIPTION} />
        <meta name="application-name" content={SITE_NAME} />
        <meta name="apple-mobile-web-app-title" content="Inbosh" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="format-detection" content="telephone=no" />

        {/* Theme color (light + dark) */}
        <meta name="theme-color" content="#f3f3f7" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0c0e11" media="(prefers-color-scheme: dark)" />

        {/* Open Graph */}
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:title" content={DEFAULT_TITLE} />
        <meta property="og:description" content={DEFAULT_DESCRIPTION} />
        <meta property="og:image" content={OG_IMAGE} />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={OG_IMAGE_ALT} />

        {/* Twitter */}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={DEFAULT_TITLE} />
        <meta name="twitter:description" content={DEFAULT_DESCRIPTION} />
        <meta name="twitter:image" content={OG_IMAGE} />
        <meta name="twitter:image:alt" content={OG_IMAGE_ALT} />

        {/* PWA manifest */}
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />

        {/* Hides the prerendered landing from a signed-in browser until the app starts. */}
        <style>{HOME_LANDING_PREPAINT_CSS}</style>
        <script>{HOME_LANDING_PREPAINT_SCRIPT}</script>

        <BloomFontHead />
        <BloomThemeHead config={INBOX_THEME_BOOTSTRAP} />
        <ScrollViewStyleReset />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
