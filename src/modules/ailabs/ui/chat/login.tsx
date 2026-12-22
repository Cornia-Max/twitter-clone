import { ArrowLeft } from 'lucide-react';
import { openUrl } from '@/os/api';
import { LoginForm } from '../login-form';
import { useApp } from './app';
import { RING, TextLink } from './kit';

const LEGAL = {
  claude: ['https://www.anthropic.com/legal/consumer-terms', 'https://www.anthropic.com/legal/privacy'],
  chatgpt: ['https://openai.com/policies/terms-of-use', 'https://openai.com/policies/privacy-policy'],
  gemini: ['https://policies.google.com/terms', 'https://policies.google.com/privacy'],
  grok: ['https://x.ai/legal/terms-of-service', 'https://x.ai/legal/privacy-policy']
};
const WORDS = {
  claude: { title: 'Think fast, build faster', text: 'Problem solved with Claude' },
  chatgpt: {
    title: 'Log in or sign up',
    text: 'You’ll get smarter responses and can upload files, images, and more.'
  },
  gemini: { title: 'Sign in', text: 'Use your Google Account to keep your chats in Gemini.' },
  grok: { title: 'Sign in to Grok', text: 'Keep your chats and get higher limits.' }
};
const button = `flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-(--round) text-[15px] font-medium disabled:cursor-default disabled:opacity-50 ${RING}`;

export function Login(): React.JSX.Element {
  const { product, skin, go, place } = useApp();
  const { title, text } = WORDS[product.id];
  const [terms, privacy] = LEGAL[product.id];
  const serif = product.id === 'claude';
  return (
    <div className='thin-scrollbar h-full flex-1 overflow-y-auto'>
      <div className='mx-auto grid min-h-full w-full max-w-[420px] content-center gap-7 px-5 py-12'>
        {skin.guests && (
          <TextLink
            className='absolute top-5 left-5 flex items-center gap-1.5 text-(--soft)!'
            onClick={() => go('home')}
          >
            <ArrowLeft size={16} /> Back
          </TextLink>
        )}
        <div className='grid justify-items-center gap-4 text-center'>
          <skin.Mark size={40} />
          <div>
            <h1
              className={
                serif
                  ? 'font-(family-name:--serif) text-[40px] leading-[46px] tracking-[-0.02em]'
                  : 'text-[28px] leading-9 font-semibold'
              }
            >
              {title}
            </h1>
            <p className='mt-2 text-[15px] leading-6 text-(--soft)'>{text}</p>
          </div>
        </div>
        <div
          className={
            serif
              ? 'rounded-[28px] border border-(--line) bg-(--box) p-6 [--round:12px]'
              : 'px-1 [--round:999px]'
          }
        >
          <LoginForm
            service={product.id}
            appName={product.name}
            googleOnly={product.id === 'gemini'}
            onDone={() => place.page === 'login' && go('home', '', { replace: true })}
            look={{
              google: `${button} border border-(--box-line,var(--line)) bg-(--box) text-(--ink) hover:bg-(--hover) ${product.id === 'gemini' ? 'border-(--line)!' : ''}`,
              button: `${button} bg-(--button) text-(--button-ink) hover:opacity-90`,
              input: `h-11 w-full rounded-(--round) border border-(--line) bg-(--page) px-4 text-[15px] text-(--ink) outline-none placeholder:text-(--faint) focus:border-(--link)`,
              quiet: 'text-(--soft)'
            }}
          />
        </div>
        <p className='text-center text-xs leading-5 text-(--faint)'>
          By continuing, you agree to the <TextLink onClick={() => openUrl(terms)}>Terms</TextLink> and{' '}
          <TextLink onClick={() => openUrl(privacy)}>Privacy Policy</TextLink>.
          {product.simulated && <span className='mt-1 block'>{product.simulated}</span>}
        </p>
      </div>
    </div>
  );
}
