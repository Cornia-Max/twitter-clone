import { useState } from 'react';
import { Camera, X } from 'lucide-react';
import { Media } from '@/ui/media';
import { toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { pickPictures } from '../../shared/media';
import { useProduct } from '../engine/products';
import { writeReview } from '../engine/reviews';
import { amazon } from '../engine/state';
import { Button, Field, Note, Page, PageTitle, Picture, Rule } from './kit';
import { NeedsSignIn } from './orders';
import { productPath, useShop } from './shop';

const WORDS = ['', 'I hate it', 'I don’t like it', 'It’s OK', 'I like it', 'I love it'];

export function ReviewForm({ id }: { id: string }): React.JSX.Element {
  const product = useProduct(id);
  const me = useAccount('amazon');
  const { go } = useShop();
  const before = amazon.get().reviews[id];
  const [stars, setStars] = useState(before?.stars ?? 0);
  const [over, setOver] = useState(0);
  const [title, setTitle] = useState(before?.title ?? '');
  const [text, setText] = useState(before?.text ?? '');
  const [media, setMedia] = useState(before?.media ?? []);
  const [tried, setTried] = useState(false);
  if (!product || !me) return <NeedsSignIn>{null}</NeedsSignIn>;
  return (
    <Page width='max-w-[640px]'>
      <PageTitle className='mb-3'>How was the item?</PageTitle>
      <div className='flex items-center gap-3'>
        <Picture product={product} className='size-[72px] shrink-0' />
        <p className='line-clamp-2'>{product.title}</p>
      </div>
      <Rule className='my-4' />
      {before?.held === 'refused' && (
        <Note tone='warn' title='We couldn’t post your review' className='mb-4'>
          {before.why}
        </Note>
      )}
      <form
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (!stars || !text.trim()) return;
          writeReview(id, { stars, title: title || WORDS[stars], text, media });
          toast('Thanks! We’ll email you when your review is live');
          go(productPath(id), { replace: true });
        }}
      >
        <div>
          <div
            className='flex items-center gap-1'
            role='radiogroup'
            aria-label='Overall rating'
            onMouseLeave={() => setOver(0)}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type='button'
                role='radio'
                aria-checked={stars === n}
                aria-label={`${n} star${n > 1 ? 's' : ''}`}
                onMouseEnter={() => setOver(n)}
                onClick={() => setStars(n)}
                className='p-0.5'
              >
                <svg width='38' height='38' viewBox='0 0 16 16'>
                  <path
                    d='M8 1.2l2.1 4.5 4.9.6-3.6 3.4.95 4.9L8 12.2l-4.35 2.4.95-4.9L1 6.3l4.9-.6z'
                    fill={n <= (over || stars) ? '#ff6200' : '#fff'}
                    stroke='#e25600'
                    strokeWidth='.7'
                  />
                </svg>
              </button>
            ))}
            <span className='ml-2 text-[#565959]'>{WORDS[over || stars]}</span>
          </div>
          {tried && !stars && <p className='text-[13px] text-[#c40000]'>Please select a star rating</p>}
        </div>
        <Field label='Write a review' error={tried && !text.trim() ? 'Please add a written review' : null}>
          <textarea
            rows={6}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='What should other customers know?'
            className='w-full rounded border border-[#888c8c] p-2.5 text-[15px] outline-none focus:shadow-[0_0_0_3px_#c8f3fa]'
          />
        </Field>
        <Field
          label='Title your review'
          value={title}
          placeholder='What’s most important to know?'
          onChange={(event) => setTitle(event.target.value)}
        />
        <div className='flex flex-wrap gap-2'>
          {media.map((item) => (
            <span key={item.id} className='relative'>
              <Media item={item} className='size-20 rounded object-cover' />
              <button
                type='button'
                aria-label='Remove photo'
                onClick={() => setMedia(media.filter((m) => m.id !== item.id))}
                className='absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-[#0f1111] text-white'
              >
                <X size={12} />
              </button>
            </span>
          ))}
          {media.length < 4 && (
            <button
              type='button'
              onClick={() =>
                void pickPictures('Share a photo', 4 - media.length).then((more) =>
                  setMedia((now) => [...now, ...more].slice(0, 4))
                )
              }
              className='grid h-20 w-28 place-items-center rounded border border-dashed border-[#888c8c] text-[13px] text-[#565959]'
            >
              <Camera size={22} /> Share a photo
            </button>
          )}
        </div>
        <Button type='submit' className='w-full @lg:w-auto @lg:px-10'>
          Submit
        </Button>
      </form>
    </Page>
  );
}
