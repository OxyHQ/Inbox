import { act, fireEvent, render } from '@testing-library/react';
import { Platform } from 'react-native';
import { HtmlBody } from '@/components/HtmlBody';
import { defined } from '../fixtures/defined';

const mockWebView = jest.fn((_props: unknown) => null);
jest.mock('react-native-webview', () => ({ WebView: (props: unknown) => mockWebView(props) }));
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  StyleSheet: { create: (styles: unknown) => styles },
}));
jest.mock('@oxy.so/bloom/theme', () => ({
  useTheme: () => ({ mode: 'light', colors: {} }),
}));
jest.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const newsletter =
  '<table width="640" style="min-width:640px"><tr><td nowrap><div style="width:640px">Newsletter</div></td></tr></table><script>throw 1</script>';

function checkDocument(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  expect(doc.querySelector('table')?.textContent).toBe('Newsletter');
  expect(doc.querySelector('script')).toBeNull();
  // JSDOM does not compute layout, but it does parse the cascade. A normal
  // max-width alone cannot override an inline min-width from a newsletter.
  const style = document.createElement('style');
  style.textContent = defined(doc.querySelector('style')).textContent;
  document.head.append(style);
  try {
    const rules = Array.from(defined(style.sheet).cssRules) as CSSStyleRule[];
    const wrapper = rules.find((rule) => rule.selectorText?.split(/,\s*/).includes('table'));
    expect(wrapper?.style.getPropertyValue('min-width')).toBe('0');
    expect(wrapper?.style.getPropertyPriority('min-width')).toBe('important');
    expect(wrapper?.style.getPropertyValue('max-width')).toBe('100%');
    expect(wrapper?.style.getPropertyPriority('max-width')).toBe('important');
  } finally {
    style.remove();
  }
}

it('lets fixed-width emails shrink inside the native reader without enabling scripts', () => {
  render(<HtmlBody html={newsletter} />);
  expect(mockWebView).toHaveBeenCalledWith(
    expect.objectContaining({
      javaScriptEnabled: false,
      scalesPageToFit: false,
      nestedScrollEnabled: true,
      scrollEnabled: true,
    }),
  );
  const props = mockWebView.mock.calls[0]?.[0] as { source: { html: string } };
  checkDocument(props.source.html);
});

it('grows the sandbox with the wrapped email so the outer reader owns vertical scrolling', () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'web');
  const resizeObserver = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  let notify: (() => void) | undefined;
  const disconnect = jest.fn();
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    value: class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  });
  try {
    const view = render(<HtmlBody html={newsletter} />);
    const frame = defined(view.container.querySelector('iframe'));
    expect(frame.sandbox?.value ?? frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.getAttribute('scrolling')).toBe('no');
    checkDocument(frame.srcdoc);
    const body = defined(frame.contentDocument?.body);
    let height = 820.25;
    jest.spyOn(body, 'getBoundingClientRect').mockImplementation(() => ({ height }) as DOMRect);
    fireEvent.load(frame);
    expect(frame.style.height).toBe('821px');
    height = 403;
    act(() => notify?.());
    expect(frame.style.height).toBe('403px');
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  } finally {
    platform.restore();
    if (resizeObserver) Object.defineProperty(globalThis, 'ResizeObserver', resizeObserver);
    else Reflect.deleteProperty(globalThis, 'ResizeObserver');
  }
});
