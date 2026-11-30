import { IllustrationSlot, lazyIllustration } from '@/assets/illustrations/ThemedIllustration';

const mailbox = lazyIllustration(() => import('@/assets/illustrations/mailbox.svg.json'));
const organize = lazyIllustration(() => import('@/assets/illustrations/organize.svg.json'));
const search = lazyIllustration(() => import('@/assets/illustrations/search.svg.json'));

const artwork = {
  inbox: mailbox,
  conversation: mailbox,
  folders: organize,
  searchIdle: search,
  searchNoResults: search,
  subscriptions: organize,
  notFound: lazyIllustration(() => import('@/assets/illustrations/notFound.svg.json')),
  loadError: lazyIllustration(() => import('@/assets/illustrations/unavailable.svg.json')),
};

export function EmptyStateIllustration({
  name,
  size = 120,
}: {
  name: keyof typeof artwork;
  size?: number;
}) {
  return <IllustrationSlot art={artwork[name]} size={size} />;
}
