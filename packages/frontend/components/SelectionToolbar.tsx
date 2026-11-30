import { useTranslation } from '@/lib/i18n';
import { RiArrowGoBackLine } from '@oxy.so/bloom/icons/RiArrowGoBackLine';
import { RiArchiveLine } from '@oxy.so/bloom/icons/RiArchiveLine';
import { RiDeleteBinLine } from '@oxy.so/bloom/icons/RiDeleteBinLine';
import { RiInbox2Line } from '@oxy.so/bloom/icons/RiInbox2Line';
import { RiMailOpenLine } from '@oxy.so/bloom/icons/RiMailOpenLine';
import { RiStarLine } from '@oxy.so/bloom/icons/RiStarLine';
import { ListSelectionBar } from '@oxy.so/bloom/list';
interface SelectionToolbarProps {
  count: number;
  /** Rows the checkbox answers for; defaults to `count`. */
  total?: number;
  onSelectAll?: (checked: boolean) => void;
  /** Starring has no whole-folder form: hidden when the whole folder is selected. */
  hideStar?: boolean;
  onClose: () => void;
  onArchive: () => void;
  /** Everything selected is archived: the action moves it back to the Inbox. */
  archived?: boolean;
  /** In Trash or Spam the first action puts the mail back in the Inbox. */
  restore?: 'trash' | 'spam';
  onDelete: () => void;
  onStar: () => void;
  onMarkRead: () => void;
}
export function SelectionToolbar({
  count,
  total,
  onSelectAll,
  hideStar = false,
  onClose,
  onArchive,
  archived = false,
  restore,
  onDelete,
  onStar,
  onMarkRead,
}: SelectionToolbarProps) {
  const { t } = useTranslation();
  return (
    <ListSelectionBar
      selecting
      count={count}
      total={total ?? count}
      onSelectAll={onSelectAll}
      onClear={onClose}
      actions={[
        {
          key: 'archive',
          label: restore
            ? t(restore === 'trash' ? 'message.actions.restore' : 'message.actions.notSpam')
            : t(archived ? 'message.actions.moveToInbox' : 'selection.archive'),
          icon: restore ? RiArrowGoBackLine : archived ? RiInbox2Line : RiArchiveLine,
          onPress: onArchive,
        },
        {
          key: 'delete',
          label: t(restore ? 'selection.deleteForever' : 'selection.delete'),
          icon: RiDeleteBinLine,
          tone: 'negative',
          onPress: onDelete,
        },
        ...(hideStar
          ? []
          : [
              {
                key: 'star',
                label: t('selection.star'),
                icon: RiStarLine,
                onPress: onStar,
              },
            ]),
        {
          key: 'read',
          label: t('selection.markRead'),
          icon: RiMailOpenLine,
          onPress: onMarkRead,
        },
      ]}
      strings={{
        clearSelection: t('common.close'),
        selectedCount: (count) => t('selection.count', { count }),
      }}
    />
  );
}
