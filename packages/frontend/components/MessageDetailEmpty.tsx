import { useTranslation } from '@/lib/i18n';
import { EmptyState } from '@oxy.so/bloom/empty-state';
import { EmptyStateIllustration } from '@/components/EmptyStateIllustration';
import { View } from 'react-native';
export function MessageDetailEmpty() {
  const { t } = useTranslation();
  return (
    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: '0%', justifyContent: 'center' }}>
      <EmptyState
        illustration={<EmptyStateIllustration name="conversation" />}
        title={t('empty.selectConversation')}
        description={t('empty.selectConversationDescription')}
      />
    </View>
  );
}
