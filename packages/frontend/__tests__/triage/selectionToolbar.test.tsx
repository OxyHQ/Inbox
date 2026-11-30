import { fireEvent, render, screen } from '@testing-library/react';
import { SelectAllBanner } from '@/components/SelectAllBanner';
import { SelectionToolbar } from '@/components/SelectionToolbar';

const mockBar = jest.fn();
jest.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
  View: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string, o?: { count?: number }) => `${key}${o?.count ?? ''}` }),
}));
jest.mock('@oxy.so/bloom/list', () => ({
  ListSelectionBar: (props: { actions: { key: string; label: string }[] }) => {
    mockBar(props);
    return null;
  },
}));
jest.mock('@oxy.so/bloom/button', () => ({
  Button: ({ children, onPress }: { children: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
}));
jest.mock('@oxy.so/bloom/typography', () => ({
  Text: ({ children }: { children: string }) => <span>{children}</span>,
}));

const noop = () => {};
function actionsOf(props: Partial<React.ComponentProps<typeof SelectionToolbar>> = {}) {
  mockBar.mockClear();
  render(
    <SelectionToolbar
      count={2}
      onClose={noop}
      onArchive={noop}
      onDelete={noop}
      onStar={noop}
      onMarkRead={noop}
      {...props}
    />,
  );
  return mockBar.mock.calls[0][0].actions as { key: string; label: string }[];
}

describe('SelectionToolbar by folder', () => {
  it('keeps the Inbox actions as they were', () => {
    expect(actionsOf().map((a) => [a.key, a.label])).toEqual([
      ['archive', 'selection.archive'],
      ['delete', 'selection.delete'],
      ['star', 'selection.star'],
      ['read', 'selection.markRead'],
    ]);
  });

  it('offers Restore and Delete forever in Trash', () => {
    const actions = actionsOf({ restore: 'trash' });
    expect(actions[0].label).toBe('message.actions.restore');
    expect(actions[1].label).toBe('selection.deleteForever');
  });

  it('offers Not spam and Delete forever in Spam', () => {
    const actions = actionsOf({ restore: 'spam' });
    expect(actions[0].label).toBe('message.actions.notSpam');
    expect(actions[1].label).toBe('selection.deleteForever');
  });

  it('drops Star when the whole folder is selected', () => {
    expect(actionsOf({ hideStar: true }).map((a) => a.key)).not.toContain('star');
  });
});

describe('SelectAllBanner', () => {
  it('offers the whole folder, then offers to clear it', () => {
    const onSelectFolder = jest.fn();
    const onClear = jest.fn();
    const props = { total: 1100, onSelectFolder, onClear };
    const { rerender } = render(<SelectAllBanner {...props} wholeFolder={false} />);
    fireEvent.click(screen.getByText('selection.selectFolder1100'));
    expect(onSelectFolder).toHaveBeenCalledTimes(1);
    rerender(<SelectAllBanner {...props} wholeFolder />);
    fireEvent.click(screen.getByText('selection.clearFolder1100'));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
