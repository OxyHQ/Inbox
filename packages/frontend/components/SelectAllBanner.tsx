import { Button } from '@oxy.so/bloom/button';
import { Text } from '@oxy.so/bloom/typography';
import { StyleSheet, View } from 'react-native';
import { SPACING } from '@/constants/layout';
import { useTranslation } from '@/lib/i18n';

interface SelectAllBannerProps {
  /** Messages in the whole folder. */
  total: number;
  /** Every message of the folder is selected, not just the loaded ones. */
  wholeFolder: boolean;
  onSelectFolder: () => void;
  onClear: () => void;
}

/**
 * Shown under the selection bar once every loaded row is selected and the
 * folder holds more: the way to act on all of it, which the client never has
 * to load (the server moves, empties and marks it).
 */
export function SelectAllBanner({
  total,
  wholeFolder,
  onSelectFolder,
  onClear,
}: SelectAllBannerProps) {
  const { t } = useTranslation();
  return (
    <View style={styles.row} testID="select-all-banner">
      <Text variant="body-regular" numberOfLines={2} style={styles.text}>
        {t(wholeFolder ? 'selection.allInFolderSelected' : 'selection.loadedSelected', {
          count: total,
        })}
      </Text>
      <Button
        appearance="subtle"
        size="sm"
        onPress={wholeFolder ? onClear : onSelectFolder}
        accessibilityLabel={t(wholeFolder ? 'selection.clearFolder' : 'selection.selectFolder', {
          count: total,
        })}
      >
        {t(wholeFolder ? 'selection.clearFolder' : 'selection.selectFolder', { count: total })}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.md,
  },
  text: { flexShrink: 1 },
});
