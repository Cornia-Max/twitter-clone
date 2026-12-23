import { useState } from 'react';
import cn from 'clsx';
import { Boxes } from 'lucide-react';
import { useHub } from '../../data/client';
import { domainOf } from '../../engine/me';
import { offersNow } from '../../engine/endpoints/router';
import { btn, Face, line, Waiting } from '../kit';
import { BrandLogo } from '@/ui/brand-logo';
import { getBrand } from '@/ui/brands';
import { Go, sheet, useGo } from './kit';

const LIST = 'https://endpoints.huggingface.co/api/catalog/repo-list';
/** When the real catalog cannot be reached. */
const KNOWN = [
  'Qwen/Qwen4-35B-A3B',
  'Qwen/Qwen3-32B',
  'Qwen/Qwen2.5-7B-Instruct',
  'openai/gpt-oss-20b',
  'HuggingFaceTB/SmolLM3-3B',
  'HuggingFaceTB/SmolLM2-1.7B-Instruct',
  'meta-llama/Llama-3.1-8B-Instruct',
  'google/gemma-3-12b-it',
  'mistralai/Mistral-7B-Instruct-v0.3',
  'BAAI/bge-base-en-v1.5'
];
/** Pictures, sound and vectors cannot be answered in words, so their models are left to the real site. */
const OTHER =
  /(embed|bge-|rerank|gte-|flux|animagine|stable-diffusion|ocr|whisper|tts|parakeet|laya|image|video|e5-|minilm)/i;

const Logo = ({ owner }: { owner: string }): React.JSX.Element => {
  const domain = domainOf(owner);
  return domain && getBrand(domain) ? (
    <BrandLogo brand={domain} size={20} />
  ) : (
    <Face name={owner} org size={20} />
  );
};

export function Catalog(): React.JSX.Element {
  const { data, loading } = useHub<{ models: string[] }>(LIST);
  const [query, setQuery] = useState('');
  const [most, setMost] = useState(30);
  const go = useGo();
  const words = query.trim().toLowerCase();
  const all = (data?.models ?? (loading ? [] : KNOWN)).filter((id) => !OTHER.test(id));
  const shown = all
    .filter((id) => id.toLowerCase().includes(words))
    // What providers offer as well is what people look for.
    .sort((a, b) => offersNow(b).length - offersNow(a).length);
  const own = /^[\w.-]+\/[\w.-]+$/.test(query.trim()) && !all.includes(query.trim());
  return (
    <main className='flex-1 pb-20'>
      <div className={cn('border-b bg-white px-4 py-6 dark:bg-[#0b0f19]', line)}>
        <div className='mx-auto max-w-5xl'>
          <h1 className='flex items-center gap-4 text-2xl font-bold'>
            <span className='grid size-8 place-items-center rounded-lg bg-blue-600 text-white'>
              <Boxes size={18} />
            </span>
            Model Catalog
          </h1>
          <p className='mt-3 max-w-xs text-[.95rem] text-gray-500 italic'>
            Our curated selection of ready-to-deploy recipes for popular open-source models.
          </p>
        </div>
      </div>
      <div className='mx-auto max-w-5xl px-4'>
        <form
          className='my-5 flex flex-wrap gap-2.5'
          onSubmit={(event) => {
            event.preventDefault();
            if (query.trim())
              go(`/new?repository=${encodeURIComponent(shown[0] && !own ? shown[0] : query.trim())}`);
          }}
        >
          <input
            type='search'
            aria-label='Search and filter all models'
            placeholder='Search and filter all models'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={cn(
              'h-10 min-w-0 flex-1 rounded-full border bg-white px-4 text-base outline-none focus:ring-3 focus:ring-blue-200 dark:bg-[#0b0f19] dark:focus:ring-blue-900',
              line
            )}
          />
          <Go
            to='/new'
            className={cn(
              'flex h-10 items-center rounded-full border bg-white px-4 hover:shadow-inner dark:bg-[#0b0f19]',
              line
            )}
          >
            Deploy from Hugging Face
          </Go>
        </form>
        {loading && !data && <Waiting rows={6} />}
        {own && (
          <Go to={`/new?repository=${encodeURIComponent(query.trim())}`} className={cn(btn, 'mb-4')}>
            {`Deploy ${query.trim()}`}
          </Go>
        )}
        <ul className='grid gap-4 @3xl:grid-cols-2 @5xl:grid-cols-3'>
          {shown.slice(0, most).map((id) => {
            const [owner, name] = id.split('/');
            const offers = offersNow(id).length;
            return (
              <li key={id}>
                <Go
                  to={`/new?repository=${encodeURIComponent(id)}`}
                  className={cn(sheet, 'block overflow-hidden shadow-xs hover:shadow-md')}
                >
                  <span className='flex h-12 items-center gap-3 px-4 font-semibold'>
                    <Logo owner={owner} />
                    <span className='truncate'>{name}</span>
                  </span>
                  <span className={cn('flex h-10 items-center border-t px-4 text-sm text-gray-400', line)}>
                    <span className='truncate'>{owner}</span>
                    {offers > 0 && (
                      <span className='ml-auto shrink-0'>{`${offers} provider${offers === 1 ? '' : 's'}`}</span>
                    )}
                  </span>
                </Go>
              </li>
            );
          })}
        </ul>
        {!shown.length && !loading && !own && (
          <p className='py-10 text-center text-gray-500'>
            Nothing in the catalog has this name. Type a full name such as Qwen/Qwen3-8B to deploy any model
            of the Hub.
          </p>
        )}
        {shown.length > most && (
          <button type='button' className={cn(btn, 'mx-auto mt-5 flex')} onClick={() => setMost(most + 60)}>
            {`Show ${Math.min(60, shown.length - most)} more`}
          </button>
        )}
      </div>
    </main>
  );
}
