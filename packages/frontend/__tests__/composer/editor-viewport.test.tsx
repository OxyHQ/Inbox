import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { RichTextEditor } from '@/components/RichTextEditor';
import { defined } from '../fixtures/defined';

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
  StyleSheet: { create: (styles: unknown) => styles },
  View: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/constants/theme', () => ({ useColors: () => ({}) }));
jest.mock('@oxy.so/bloom/typography', () => ({ Text: () => null }));
jest.mock('@oxy.so/bloom/button', () => ({ Button: () => null }));
jest.mock('@oxy.so/bloom/text-field', () => ({ TextFieldInput: () => null }));
jest.mock('@oxy.so/bloom/dialog', () => ({ Dialog: () => null, useDialogControl: () => ({}) }));
jest.mock('@oxy.so/bloom/note-editor', () => ({
  NoteEditorToolbar: ({ actions }: { actions: { key: string; onPress: () => void }[] }) => (
    <button type="button" onClick={actions.find(({ key }) => key === 'clear')?.onPress}>
      Clear
    </button>
  ),
}));
const mockNative = jest.fn((_props: unknown) => null);
jest.mock('@oxy.so/bloom/textarea', () => ({ Textarea: (props: unknown) => mockNative(props) }));

it('labels the auto-growing native field and forwards edits to the same session', () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'android');
  const change = jest.fn();
  try {
    render(<RichTextEditor value="Draft" placeholder="Body" onChange={change} autoFocus />);
    expect(mockNative).toHaveBeenCalledWith(
      expect.objectContaining({
        accessibilityLabel: 'Body',
        autoResize: true,
        autoFocus: true,
        value: 'Draft',
        onChangeText: change,
      }),
    );
  } finally {
    platform.restore();
  }
});

it('reveals the focused caret when the keyboard shortens the outer scroller, without stealing focus', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  let resize: (() => void) | undefined;
  const observe = jest.fn();
  const disconnect = jest.fn();
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    value: class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe = observe;
      disconnect = disconnect;
    },
  });
  try {
    const view = render(
      <div data-testid="form" style={{ overflowY: 'auto' }}>
        <RichTextEditor value="Draft" placeholder="Body" onChange={jest.fn()} />
      </div>,
    );
    const outer = screen.getByTestId('form');
    const editor = screen.getByRole('textbox', { name: 'Body' });
    expect(editor.getAttribute('aria-multiline')).toBe('true');
    expect(observe).toHaveBeenCalledWith(outer);
    jest.spyOn(outer, 'getBoundingClientRect').mockReturnValue({ bottom: 240 } as DOMRect);
    editor.focus();
    const selection = defined(document.getSelection());
    selection.collapse(defined(editor.firstChild), 2);
    Object.assign(selection.getRangeAt(0), {
      getBoundingClientRect: () => ({ bottom: 340, height: 18 }),
    });
    resize?.();
    expect(outer.scrollTop).toBeGreaterThanOrEqual(100);
    expect(selection.anchorOffset).toBe(2);
    editor.blur();
    outer.scrollTop = 0;
    resize?.();
    expect(outer.scrollTop).toBe(0);
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  } finally {
    if (original) Object.defineProperty(globalThis, 'ResizeObserver', original);
    else Reflect.deleteProperty(globalThis, 'ResizeObserver');
  }
});

it('keeps a selection across both clear-format commands when the browser replaces the original node', () => {
  const selection = defined(document.getSelection());
  Object.defineProperty(document, 'queryCommandState', { configurable: true, value: () => false });
  try {
    render(<RichTextEditor value="<b>Draft</b>" placeholder="Body" onChange={jest.fn()} />);
    const editor = screen.getByRole('textbox', { name: 'Body' });
    const commands: string[] = [];
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: (command: string) => {
        commands.push(`${command}:${selection.toString()}`);
        if (command === 'removeFormat') {
          editor.textContent = 'Draft';
          selection.selectAllChildren(editor);
        }
      },
    });
    act(() => {
      editor.focus();
      selection.selectAllChildren(defined(editor.firstChild));
      fireEvent(document, new Event('selectionchange'));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(commands).toEqual(['removeFormat:Draft', 'unlink:Draft']);
    expect(document.activeElement).toBe(editor);
  } finally {
    Reflect.deleteProperty(document, 'queryCommandState');
    Reflect.deleteProperty(document, 'execCommand');
  }
});
