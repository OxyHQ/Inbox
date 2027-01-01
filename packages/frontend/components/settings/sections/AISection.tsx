import { useInboxPrefs } from '@/contexts/inbox-prefs-context';
import { useTranslation } from '@/lib/i18n';
import { Admonition } from '@oxy.so/bloom/admonition';
import { GroupedSection, GroupedSectionItem } from '@oxy.so/bloom/grouped-section';
import { Switch } from '@oxy.so/bloom/switch';
import { View } from 'react-native';

type AIPref = 'aiBrief' | 'aiSmartReply' | 'aiThreadSummary' | 'aiCategorization';

/** Each AI feature: its preference, the section's title and the row's title and description. */
const FEATURES: readonly { pref: AIPref; section: string; title: string; description: string }[] = [
  {
    pref: 'aiBrief',
    section: 'dailyBrief',
    title: 'recap',
    description: 'recapDescription',
  },
  {
    pref: 'aiSmartReply',
    section: 'smartReply',
    title: 'suggestions',
    description: 'suggestionsDescription',
  },
  {
    pref: 'aiThreadSummary',
    section: 'summary',
    title: 'summaryTitle',
    description: 'summaryDescription',
  },
  {
    pref: 'aiCategorization',
    section: 'priority',
    title: 'priorityTitle',
    description: 'priorityDescription',
  },
];

export function AISection() {
  const { prefs, setPref } = useInboxPrefs();
  const { t } = useTranslation();
  return (
    <View style={{ gap: 24 }}>
      {FEATURES.map(({ pref, section, title, description }) => {
        const label = t(`ui.settings.ai.${title}`);
        return (
          <GroupedSection key={pref} title={t(`ui.settings.ai.${section}`)}>
            <GroupedSectionItem
              title={label}
              titleNumberOfLines={0}
              description={t(`ui.settings.ai.${description}`)}
              descriptionLines={0}
              wrapControl
              rightElement={
                <Switch
                  accessibilityLabel={label}
                  checked={prefs[pref]}
                  onCheckedChange={(value) => setPref(pref, value)}
                />
              }
            />
          </GroupedSection>
        );
      })}
      <Admonition type="tip">{t('ui.settings.ai.tip')}</Admonition>
    </View>
  );
}
