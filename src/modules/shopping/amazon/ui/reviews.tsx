import { useState } from 'react';
import cn from 'clsx';
import { Check as Tick, UserRound } from 'lucide-react';
import { Media } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { localText } from '../../shared/zone';
import { spreadOf, useOpinion } from '../engine/products';
import { removeReview, toggleHelpful } from '../engine/reviews';
import { amazon } from '../engine/state';
import { Button, Go, Select, Stars, TextButton } from './kit';
import type { Details, Product, Review } from '../engine/types';

function ReviewCard({ review, productId }: { review: Review; productId: string }): React.JSX.Element {
  const helpful = amazon.use((s) => s.helpful.includes(review.id));
  const [open, setOpen] = useState(false);
  const count = review.helpful + (helpful ? 1 : 0);
  const long = review.text.length > 480;
  return (
    <article className='border-b border-[#e7e9e9] py-4 last:border-0'>
      <p className='flex items-center gap-2'>
        <span className='grid size-8 place-items-center rounded-full bg-[#e3e6e6] text-[#888c8c]'>
          <UserRound size={20} />
        </span>
        {review.name}
      </p>
      <p className='mt-1 flex flex-wrap items-center gap-x-2'>
        <Stars value={review.stars} size={16} />
        <b>{review.title}</b>
      </p>
      <p className='text-[13px] text-[#565959]'>
        Reviewed in {review.country} on{' '}
        {localText(review.at, { month: 'long', day: 'numeric', year: 'numeric' })}
      </p>
      {review.verified && <p className='text-[12px] leading-4 font-bold text-[#c45500]'>Verified Purchase</p>}
      <p className={cn('mt-1.5 break-words whitespace-pre-line', long && !open && 'line-clamp-6')}>
        {review.text}
      </p>
      {long && <TextButton onClick={() => setOpen(!open)}>{open ? 'Read less' : 'Read more'}</TextButton>}
      {review.media && (
        <span className='mt-2 flex gap-2'>
          {review.media.map((item) => (
            <Media key={item.id} item={item} className='size-[88px] rounded object-cover' />
          ))}
        </span>
      )}
      {count > 0 && (
        <p className='mt-2 text-[13px] text-[#565959]'>
          {count === 1 ? 'One person' : `${count.toLocaleString('en-US')} people`} found this helpful
        </p>
      )}
      {review.held && (
        <p className='mt-2 text-[13px] text-[#c45500]'>
          {review.held === 'checking'
            ? 'We’re checking your review. Only you can see it until then.'
            : `Not posted. ${review.why ?? ''}`}
        </p>
      )}
      {review.mine ? (
        <span className='mt-2 flex gap-3 text-[13px]'>
          <Go to={`/review/${productId}`}>Edit</Go>
          <TextButton onClick={() => removeReview(productId)}>Delete</TextButton>
        </span>
      ) : (
        <Button
          tone='white'
          small
          className='mt-2'
          aria-pressed={helpful}
          onClick={() => toggleHelpful(review.id)}
        >
          {helpful && <Tick size={14} />} Helpful
        </Button>
      )}
    </article>
  );
}

const SPARKLE = 'text-[13px] text-[#565959] flex items-center gap-1.5';

export function ReviewSection({
  product,
  details,
  wide
}: {
  product: Product;
  details?: Details;
  wide: boolean;
}): React.JSX.Element {
  const opinion = useOpinion(product.id);
  const mine = amazon.use((s) => s.reviews[product.id]);
  const [order, setOrder] = useState<'top' | 'new'>('top');
  const [stars, setStars] = useState(0);
  const [about, setAbout] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const spread = opinion && spreadOf(opinion.votes);
  const list = [...(mine ? [mine] : []), ...(details?.reviews ?? [])]
    .filter((review) => !stars || review.stars === stars)
    .filter((review) => {
      if (!about) return true;
      const words = about.toLowerCase().split(' ');
      return words.some(
        (word) => word.length > 3 && `${review.title} ${review.text}`.toLowerCase().includes(word.slice(0, 6))
      );
    })
    .sort((a, b) =>
      order === 'new' ? b.at - a.at : Number(!!b.mine) - Number(!!a.mine) || b.helpful - a.helpful
    );
  const shown = all ? list : list.slice(0, 4);
  return (
    <section id='reviews' className={cn(wide ? 'grid grid-cols-[290px_minmax(0,1fr)] gap-12' : 'px-4')}>
      <div>
        <h2 className='text-[22px] leading-7 font-bold'>Customer reviews</h2>
        {opinion && (
          <>
            <p className='mt-1 flex items-center gap-2 text-[17px]'>
              <Stars value={opinion.stars} size={19} /> {opinion.stars.toFixed(1)} out of 5
            </p>
            <p className='mt-1 text-[#565959]'>
              {opinion.count.toLocaleString('en-US')} global rating{opinion.count === 1 ? '' : 's'}
            </p>
          </>
        )}
        {!opinion && details && <p className='mt-1 text-[#565959]'>No customer reviews yet</p>}
        {spread && (
          <ul className='mt-3 space-y-3'>
            {spread.map((share, i) => (
              <li key={i}>
                <button
                  type='button'
                  aria-pressed={stars === 5 - i}
                  aria-label={`${share}% have ${5 - i} stars`}
                  onClick={() => setStars(stars === 5 - i ? 0 : 5 - i)}
                  className={cn(
                    'flex w-full items-center gap-2.5 text-[#2162a1] hover:text-[#c45500]',
                    stars && stars !== 5 - i && 'opacity-50'
                  )}
                >
                  <span className='w-11 text-left whitespace-nowrap'>{5 - i} star</span>
                  <span className='h-5 flex-1 overflow-hidden rounded-[4px] border border-[#888c8c]'>
                    <span className='block h-full bg-[#de7921]' style={{ width: `${share}%` }} />
                  </span>
                  <span className='w-9 text-right'>{share}%</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className='my-5 border-y border-[#e7e9e9] py-5'>
          <h3 className='text-[17px] font-bold'>Review this product</h3>
          <p className='mb-3'>Share your thoughts with other customers</p>
          <Go
            to={`/review/${product.id}`}
            plain
            className='block rounded-full border border-[#888c8c] py-1.5 text-center hover:bg-[#f7fafa]'
          >
            {mine ? 'Edit your review' : 'Write a customer review'}
          </Go>
        </div>
      </div>
      <div className='min-w-0'>
        {details?.customersSay && details.reviews.length > 0 && (
          <div className='mb-4'>
            <h3 className='text-[17px] leading-6 font-bold'>Customers say</h3>
            <p className='mt-1'>{details.customersSay}</p>
            <p className={cn(SPARKLE, 'mt-1')}>
              <b className='text-[#0f1111]'>ai</b> Generated from the text of customer reviews
              <SimMark provenance='simulated' />
            </p>
            {details.aspects.length > 0 && (
              <>
                <p className='mt-3 text-[13px] font-bold'>Select to learn more</p>
                <p className='mt-1 flex flex-wrap gap-x-3 gap-y-1.5'>
                  {details.aspects.map(({ name, good }) => (
                    <button
                      key={name}
                      type='button'
                      aria-pressed={about === name}
                      onClick={() => setAbout(about === name ? null : name)}
                      className={cn(
                        'flex items-center gap-1 text-[#2162a1]',
                        about === name && 'font-bold underline'
                      )}
                    >
                      {good ? <Tick size={15} color='#0b7b3c' /> : <span className='text-[#888c8c]'>~</span>}{' '}
                      {name}
                    </button>
                  ))}
                </p>
              </>
            )}
          </div>
        )}
        {(details?.reviews.length || mine) && (
          <>
            <Select
              aria-label='Sort reviews'
              value={order}
              onChange={(event) => setOrder(event.target.value as 'top' | 'new')}
            >
              <option value='top'>Top reviews</option>
              <option value='new'>Most recent</option>
            </Select>
            {(stars > 0 || about) && (
              <p className='mt-3'>
                {[stars > 0 && `${stars} star only`, about].filter(Boolean).join(', ')}{' '}
                <TextButton
                  onClick={() => {
                    setStars(0);
                    setAbout(null);
                  }}
                >
                  Clear filter
                </TextButton>
              </p>
            )}
            {shown.map((review) => (
              <ReviewCard key={review.id} review={review} productId={product.id} />
            ))}
            {!list.length && <p className='py-5 text-[#565959]'>No reviews match your selections.</p>}
            {list.length > shown.length && (
              <TextButton className='py-3 font-bold' onClick={() => setAll(true)}>
                See more reviews ›
              </TextButton>
            )}
          </>
        )}
      </div>
    </section>
  );
}
