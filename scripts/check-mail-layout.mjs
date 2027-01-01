// Run against a disposable, signed-in test shell on loopback. The caller owns
// the browser and the viewport. No account data, cookies or addresses are read.
import assert from 'node:assert/strict';

const id = (n) => n.toString(16).padStart(24, '0');
const inbox = id(1);
const total = 90;
const folders = Array.from({ length: 32 }, (_, i) => {
  const name = i ? `Folder ${i}` : 'Inbox';
  return {
    id: id(i + 1),
    name,
    path: name,
    specialUse: i ? null : '\\Inbox',
    totalMessages: i ? 0 : total,
    unseenMessages: 0,
    size: 0,
  };
});

const paragraphs = Array.from(
  { length: 30 },
  (_, n) =>
    `Section ${n + 1}. A long walk through the valley takes us to the old bridge and the river.`,
);
paragraphs.push(`Tracking ID ${'1234567890'.repeat(35)}`);

function message(i) {
  const date = new Date(Date.UTC(2026, 11, 24, 10, -i)).toISOString();
  const key = id(1000 + i);
  const text = i < 2 ? paragraphs.join('\n\n') : 'See you on Friday.';
  return {
    id: key,
    mailboxId: inbox,
    messageId: `<${key}@example.test>`,
    threadId: key,
    from: { name: 'Alice', address: 'alice@example.test' },
    to: [],
    cc: [],
    bcc: [],
    subject: `Trip ${i + 1}`,
    attachments: [],
    labels: [],
    highlights: [],
    references: [],
    size: text.length,
    date,
    createdAt: date,
    receivedAt: date,
    updatedAt: date,
    draftRevision: 1,
    flags: {
      seen: true,
      starred: false,
      answered: false,
      forwarded: false,
      draft: false,
      pinned: false,
    },
    text,
    html:
      i === 0
        ? '<table width="980"><tr><td>Distance</td><td>Weather</td></tr></table><p>' +
          paragraphs.join('</p><p>') +
          '</p>'
        : null,
  };
}

// Minimal responses for the real Mailbox, Conversation and Thread queries.
export function mailLayoutFixture(url) {
  const { pathname, searchParams } = new URL(url);
  if (pathname === '/email/mailboxes') return { data: folders };
  if (pathname === '/email/ai/daily-brief')
    return { data: { requestId: 'test', summary: 'Two long messages.', items: [] } };
  if (['/email/messages', '/email/search', '/email/reminders'].includes(pathname)) {
    const count = pathname === '/email/reminders' ? 0 : total;
    const limit = Number(searchParams.get('limit') ?? 50);
    const offset = Number(searchParams.get('cursor') ?? searchParams.get('offset') ?? 0);
    const data = Array.from({ length: Math.min(count - offset, limit) }, (_, n) =>
      message(n + offset),
    );
    return {
      data,
      pagination: {
        total: count,
        limit,
        offset,
        hasMore: offset + limit < count,
        nextCursor: offset + limit < count ? String(offset + limit) : null,
      },
    };
  }
  const route = pathname.match(/^\/email\/messages\/([a-f0-9]+)(\/thread)?$/);
  if (!route) return { data: [] };
  const item = message(Number.parseInt(route[1], 16) - 1000);
  return { data: route[2] ? [item] : item };
}

// Measure the real scrolling ancestor. Assigning scrollTop on overflow:hidden
// works in browsers even though a user cannot scroll that element.
async function measure(surface) {
  let scroller = surface;
  while (
    scroller &&
    !(
      scroller.scrollHeight > scroller.clientHeight + 100 &&
      /^(auto|scroll)$/.test(getComputedStyle(scroller).overflowY)
    )
  ) {
    scroller = scroller.parentElement;
  }
  if (!scroller) throw new Error(`No user-scrollable ancestor for ${surface.className}`);
  const toolbar = surface.closest('.bl-top-toolbar-screen')?.querySelector('.bl-top-toolbar');
  const tab = document.querySelector('.bl-bottom-bar[data-mode=tabs] [role=tab]');
  const y = (element) => element?.getBoundingClientRect().top ?? 0;
  const before = y(toolbar);
  const tabBefore = y(tab);
  const start = scroller.scrollTop;
  const next = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  scroller.scrollTo({ top: start > 200 ? 0 : 200, behavior: 'instant' });
  await next();
  const moved = Math.abs(start - scroller.scrollTop);
  const drift = Math.max(Math.abs(before - y(toolbar)), Math.abs(tabBefore - y(tab)));
  scroller.scrollTo({ top: start, behavior: 'instant' });
  await next();
  return { moved, drift, header: !!toolbar };
}

async function checkScroll(element, name) {
  const result = await element.evaluate(measure);
  assert(result.moved > 90, `${name} must scroll`);
  if (name !== 'sidebar') assert(result.header, `${name} must have a toolbar`);
  assert(result.drift <= 1, `${name} toolbar moved ${result.drift}px`);
  return result.moved;
}

export async function assertMailLayout(page, { baseURL, split }) {
  const base = new URL(baseURL);
  assert.equal(base.hostname, '127.0.0.1');
  assert.equal(base.protocol, 'http:');
  assert.equal(typeof split, 'boolean');
  const metrics = {};
  const local = async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base.origin) return route.abort();
    if (url.pathname.startsWith('/email/')) return route.fulfill({ json: mailLayoutFixture(url) });
    return route.continue();
  };
  await page.route('**/*', local);
  try {
    await page.goto(base.origin);
    const list = page.getByTestId('inbox-screen');
    await list.getByText('Trip 1', { exact: true }).first().waitFor();
    metrics.list = await checkScroll(list, 'inbox');
    const tabs = page.locator('.bl-bottom-bar[data-mode=tabs]:visible');
    assert.equal(await tabs.count(), split ? 0 : 1);
    if (!split) await page.locator('.bl-top-toolbar-leading button:visible').click();
    const sidebar = page.locator('[data-bl-id=sidebar] .bl-scroll:visible').first();
    await sidebar.getByText('Folder 31', { exact: true }).waitFor();
    metrics.sidebar = await checkScroll(sidebar, 'sidebar');
    for (const [index, type] of ['html', 'text'].entries()) {
      const subject = `Trip ${index + 1}`;
      if (split) {
        // A second click replaces the reader in place. Its disclosure and
        // reply state belong to the newly selected message.
        await list.getByText(subject, { exact: true }).first().click();
      } else {
        await page.goto(`${base.origin}/conversation/${id(1000 + index)}`);
      }
      const reader = page.getByTestId('message-scroll');
      await reader.getByText(subject, { exact: true }).first().waitFor();
      const body = reader.getByTestId('message-body').first();
      await body.getByText('Section 30.', { exact: false }).first().waitFor();
      assert.equal(await body.getByRole('document').count(), index === 0 ? 1 : 0);
      assert.equal(await tabs.count(), 0);
      assert.equal(await list.count(), split ? 1 : 0);
      const content = index === 0 ? body.getByRole('document') : body.getByText('Section 30.');
      const widths = await content.evaluate((element) => {
        const pane = element.closest('[data-testid=message-scroll]');
        const box = element.getBoundingClientRect();
        const left = box.left - pane.getBoundingClientRect().left;
        return {
          width: box.width,
          left,
          right: pane.clientWidth - left - box.width,
          overflow: pane.scrollWidth - pane.clientWidth,
        };
      });
      assert(Math.abs(widths.left - widths.right) <= 1, `${type} has asymmetric margins`);
      assert(widths.left > 0 && widths.left <= 20, `${type} must fill the reader`);
      assert(widths.overflow <= 1, `${type} must not widen the page`);
      metrics[type] = { ...widths, moved: await checkScroll(reader, type) };
      const disclosure = reader.getByRole('button', { name: /Alice/ });
      await disclosure.click();
      await body.waitFor({ state: 'hidden' });
      await disclosure.click();
      await body.waitFor();
      if (split) {
        const editor = reader.locator('[contenteditable=true]');
        assert.equal(await editor.count(), 0, 'An editor followed the previous message');
        if (index === 0) {
          await page.locator('button[data-bl-id=reply]:visible').click();
          await editor.first().waitFor();
        }
      }
    }
    return metrics;
  } finally {
    await page.unroute('**/*', local);
  }
}
