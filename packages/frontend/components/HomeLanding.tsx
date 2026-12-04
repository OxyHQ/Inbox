/**
 * The public home page: what `/` shows on the web to anyone signed out, and what
 * its exported HTML holds. Every claim here describes something the app does.
 */

import { LogoIcon } from '@/assets/logo';
import { HOME_LANDING_TEST_ID } from '@/constants/home-landing';
import { LEGAL_LINKS } from '@/constants/legal-links';
import { useColors } from '@/constants/theme';
import { useTranslation } from '@/lib/i18n';
import { H1, H2, Text } from '@oxy.so/bloom/typography';
import { OxySignInButton } from '@oxy.so/services/ui/client';
import Head from 'expo-router/head';
import { useEffect } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';

const SITE_URL = 'https://inbo.sh/';

export function HomeLanding() {
  const { t } = useTranslation();
  const colors = useColors();
  const title = t('app.title');

  // The exported document already has this title; a mailbox that rendered
  // before the session turned out to be signed out has replaced it.
  useEffect(() => {
    if (Platform.OS === 'web') document.title = title;
  }, [title]);
  const sections = [
    { title: t('landing.organizeTitle'), body: [t('landing.organize')] },
    { title: t('landing.aiTitle'), body: [t('landing.ai')] },
    {
      title: t('ui.settings.privacy.images'),
      body: [
        t('ui.settings.privacy.proxyDescription'),
        t('ui.settings.privacy.trackersDescription'),
        t('ui.settings.privacy.whyDescription'),
      ],
    },
  ];
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': 'https://oxy.so/#organization',
        name: 'Oxy',
        url: 'https://oxy.so/',
      },
      {
        '@type': 'SoftwareApplication',
        name: title,
        url: SITE_URL,
        description: t('landing.intro'),
        applicationCategory: 'CommunicationApplication',
        operatingSystem: 'Web, Android',
        publisher: { '@id': 'https://oxy.so/#organization' },
      },
    ],
  };

  return (
    <>
      {/* No title or description here: app/+html.tsx writes them for every page. */}
      <Head>
        <link rel="canonical" href={SITE_URL} />
        <meta property="og:url" content={SITE_URL} />
        <script type="application/ld+json">{JSON.stringify(structuredData)}</script>
      </Head>
      <ScrollView
        testID={HOME_LANDING_TEST_ID}
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.page}
      >
        <View style={styles.column}>
          <View style={styles.hero}>
            <LogoIcon height={56} color={colors.primary} />
            <H1>{title}</H1>
            <Text style={[styles.tagline, { color: colors.text }]}>{t('auth.gate.title')}</Text>
            <Text style={[styles.body, styles.centered, { color: colors.secondaryText }]}>
              {t('landing.intro')}
            </Text>
            <OxySignInButton variant="contained" />
          </View>
          {sections.map((section) => (
            <View key={section.title} style={styles.section}>
              <H2>{section.title}</H2>
              {section.body.map((paragraph) => (
                <Text key={paragraph} style={[styles.body, { color: colors.secondaryText }]}>
                  {paragraph}
                </Text>
              ))}
            </View>
          ))}
          <View style={styles.footer}>
            {(['terms', 'privacy', 'help'] as const).map((key) => (
              <Text
                key={key}
                role="link"
                // react-native-web renders `href` as a real anchor, which a crawler follows.
                {...{ href: LEGAL_LINKS[key] }}
                style={[styles.body, { color: colors.primary }]}
              >
                {t(`ui.settings.about.${key}`)}
              </Text>
            ))}
          </View>
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 24, paddingVertical: 48 },
  column: { width: '100%', maxWidth: 640, gap: 40 },
  hero: { alignItems: 'center', gap: 16 },
  tagline: { fontSize: 20, lineHeight: 28, textAlign: 'center' },
  body: { fontSize: 16, lineHeight: 24 },
  centered: { textAlign: 'center' },
  section: { gap: 12 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 24 },
});
