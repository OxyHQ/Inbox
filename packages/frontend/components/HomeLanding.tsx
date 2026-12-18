/**
 * The public home page: what `/` shows on the web to anyone signed out, and what
 * its exported HTML holds. Every claim here describes something the app does.
 */

import { LogoIcon } from '@/assets/logo';
import { HOME_LANDING_TEST_ID, HOME_PAGE_TITLE, SOURCE_CODE_URL } from '@/constants/home-landing';
import { HOME_STRUCTURED_DATA } from '@/constants/home-structured-data';
import { LEGAL_LINKS } from '@/constants/legal-links';
import { useColors } from '@/constants/theme';
import { useTranslation } from '@/lib/i18n';
import { H1, H2, Text } from '@oxy.so/bloom/typography';
import { OxySignInButton } from '@oxy.so/services/ui/client';
import Head from 'expo-router/head';
import { useEffect } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';

const SITE_URL = 'https://inbo.sh/';

const OXY_URL = 'https://oxy.so/';

const MENTION_URL = 'https://mention.org/';

// Splits the "made by" sentence where the link to Oxy goes, in any word order.
const LINK_SLOT = '\u0000';

export function HomeLanding() {
  const { t } = useTranslation();
  const colors = useColors();

  // The exported document already has this title; a mailbox that rendered
  // before the session turned out to be signed out has replaced it.
  useEffect(() => {
    if (Platform.OS === 'web') document.title = HOME_PAGE_TITLE;
  }, []);
  const sections = [
    { title: t('landing.whatTitle'), body: [t('landing.what')] },
    { title: t('landing.whoTitle'), body: [t('landing.who')] },
    { title: t('landing.organizeTitle'), body: [t('landing.organize'), t('landing.organizeMore')] },
    { title: t('landing.aiTitle'), body: [t('landing.ai'), t('landing.aiMore')] },
    {
      title: t('landing.trackersTitle'),
      body: [
        t('ui.settings.privacy.proxyDescription'),
        t('ui.settings.privacy.trackersDescription'),
        t('ui.settings.privacy.whyDescription'),
      ],
    },
    { title: t('landing.platformsTitle'), body: [t('landing.platforms')] },
    { title: t('landing.signInTitle'), body: [t('landing.signIn')] },
    { title: t('landing.codeTitle'), body: [t('landing.code')] },
  ];
  const footerLinks = [
    { label: 'Built by Oxy', href: OXY_URL },
    { label: 'Mention', href: MENTION_URL },
    { label: t('landing.privacy'), href: LEGAL_LINKS.privacy },
    { label: t('ui.settings.about.healthPrivacy'), href: LEGAL_LINKS.healthPrivacy },
    { label: t('landing.terms'), href: LEGAL_LINKS.terms },
    { label: t('landing.sourceCode'), href: SOURCE_CODE_URL },
    { label: t('ui.settings.about.help'), href: LEGAL_LINKS.help },
  ];
  const [madeByStart, madeByEnd] = t('landing.madeBy', { oxy: LINK_SLOT }).split(LINK_SLOT);

  return (
    <>
      {/* No title or description here: app/+html.tsx writes them for every page. */}
      <Head>
        <link rel="canonical" href={SITE_URL} />
        <meta property="og:url" content={SITE_URL} />
        <script type="application/ld+json">{JSON.stringify(HOME_STRUCTURED_DATA)}</script>
      </Head>
      <ScrollView
        testID={HOME_LANDING_TEST_ID}
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.page}
      >
        <View style={styles.column}>
          <View style={styles.hero}>
            <LogoIcon height={56} color={colors.primary} />
            <H1>{t('app.title')}</H1>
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
          {/* react-native-web renders `contentinfo` as a real `<footer>`. */}
          <View role="contentinfo" style={styles.footer}>
            <Text style={[styles.body, styles.centered, { color: colors.secondaryText }]}>
              {madeByStart}
              <Text role="link" {...{ href: OXY_URL }} style={{ color: colors.primary }}>
                Oxy
              </Text>
              {madeByEnd}
            </Text>
            <View style={styles.footerLinks}>
              {footerLinks.map((link) => (
                <Text
                  key={link.href}
                  role="link"
                  // react-native-web renders `href` as a real anchor, which a crawler follows.
                  {...{ href: link.href }}
                  style={[styles.body, { color: colors.primary }]}
                >
                  {link.label}
                </Text>
              ))}
            </View>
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
  footer: { alignItems: 'center', gap: 16 },
  footerLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 24 },
});
