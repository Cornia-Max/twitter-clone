import { accountById, localAccount, me, playerAccounts } from './accounts';
import { postAs } from './ambient';
import { companyAccount, openCompanyAccount } from './companies';
import { canMessage, sendMessage } from './dms';
import { comeBy } from './famous';
import { mentionsOf, postsAbout, repliesTo, storedPost, viewPost } from './posts';
import * as publish from './publish';
import { buzz, sentiment } from './reputation';
import { lookup } from './sync';
import { postWorth } from './worth';
import type { SocialService, XPost } from '@/contracts/social';

/** What the rest of the world may ask of X. */
export const social: SocialService = {
  me,
  account: (idOrHandle) => {
    const found = localAccount(idOrHandle);
    return found && accountById(found.id);
  },
  lookup,
  mayMessage: canMessage,
  mine: playerAccounts,
  companyAccount,
  openCompanyAccount,
  posts: (ids) => ids.map((id) => social.post(id)).filter((p): p is XPost => !!p),
  post: (id) => {
    const post = storedPost(id);
    return post && viewPost(post);
  },
  repliesTo: (postId) => repliesTo(postId).map((post) => viewPost(post)),
  mentionsOf: (accountId) => mentionsOf(accountId).map((post) => viewPost(post)),
  postsAbout: (is, since, most) =>
    postsAbout(is, since)
      .slice(0, most)
      .map((post) => viewPost(post)),
  createPost: (input, accountId, at) => publish.createPost(input, accountId, at),
  deletePost: publish.deletePost,
  repost: publish.repost,
  like: publish.like,
  dislike: publish.dislike,
  bookmark: publish.bookmark,
  follow: publish.follow,
  block: publish.block,
  mute: publish.mute,
  report: publish.report,
  sendMessage,
  postWorth,
  comeBy,
  buzz,
  sentiment,
  boost: (postId, budgetCents, days, source) => publish.boost(postId, budgetCents, days, source),
  postAs: (input) => {
    const post = postAs(input);
    return post && viewPost(post);
  }
};
