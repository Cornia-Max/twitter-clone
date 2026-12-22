import { to } from '../../../../ui';
import { LinkRow } from '../../parts';

export const MonetizationHome = (): React.JSX.Element => (
  <>
    <LinkRow
      icon='money'
      title='Creator Studio'
      text='What you earned, payouts and the bank account they go to.'
      path={to.monetization}
    />
    <LinkRow
      icon='views'
      title='Account analytics'
      text='Impressions, engagements and followers.'
      path={to.accountAnalytics}
    />
    <LinkRow
      icon='people'
      title='Paid partnerships'
      text='Brands that want to work with you.'
      path={`${to.monetization}/partnerships`}
    />
    <LinkRow
      icon='flag'
      title='Ads'
      text='Promote your posts and see how they do.'
      path={`${to.monetization}/ads`}
    />
  </>
);
