export { handler as default } from '@/mirror/server/handler';

export const config = { api: { responseLimit: '12mb' }, maxDuration: 30 };
