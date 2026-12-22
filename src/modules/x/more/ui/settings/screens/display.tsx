import cn from 'clsx';
import { openUrl } from '@/os/api';
import { updateXSettings, useMe, useXSettings } from '../../../../engine';
import {
  ACCENT_HEX,
  ACCENTS,
  AvatarImage,
  BACKGROUNDS,
  display,
  Icon,
  NameBadges,
  PostText,
  TEXT_SIZES,
  to,
  useBackground
} from '../../../../ui';
import { CheckRow, LinkRow, Section } from '../../parts';

export const Accessibility = {
  Home: (): React.JSX.Element => (
    <>
      <LinkRow
        icon='user'
        title='Accessibility'
        text='Manage aspects of your X experience such as limiting motion.'
        path='/settings/accessibility_display_and_languages/accessibility'
      />
      <LinkRow
        icon='brush'
        title='Display'
        text='Manage your font size, color, and background.'
        path='/settings/accessibility_display_and_languages/display'
      />
      <LinkRow
        icon='globe'
        title='Languages'
        text='Which languages you speak.'
        path='/settings/accessibility_display_and_languages/languages'
      />
      <LinkRow
        icon='play'
        title='Autoplay'
        text='Whether videos start by themselves.'
        path='/settings/accessibility_display_and_languages/data'
      />
    </>
  ),
  Motion: (): React.JSX.Element => {
    const still = display.use((s) => s.still);
    return (
      <>
        <Section title='Motion'>
          <CheckRow
            title='Reduce motion'
            text='Limits the amount of in-app animations, including live engagement counts.'
            checked={!!still}
            onChange={(on) => display.set((s) => void (s.still = on))}
          />
        </Section>
        <LinkRow title='Keyboard shortcuts' path={to.shortcuts} />
      </>
    );
  }
};

export const Autoplay = (): React.JSX.Element => {
  const autoplay = display.use((s) => s.autoplay !== false);
  return (
    <Section text='Select whether videos and GIFs should play automatically on this device.'>
      <CheckRow
        round
        title='On cellular or Wi-Fi'
        checked={autoplay}
        onChange={() => display.set((s) => void (s.autoplay = true))}
      />
      <CheckRow
        round
        title='Never'
        checked={!autoplay}
        onChange={() => display.set((s) => void (s.autoplay = false))}
      />
    </Section>
  );
};

const LANGUAGES = [
  'English',
  'Spanish',
  'Japanese',
  'Portuguese',
  'German',
  'French',
  'Italian',
  'Hindi',
  'Arabic',
  'Korean'
];
export function Languages(): React.JSX.Element {
  const { languages = ['English'] } = useXSettings();
  return (
    <Section
      text={`Grok answers in ${languages[0] ?? 'English'}, the first one you chose. Menus are in English.`}
    >
      {LANGUAGES.map((language) => (
        <CheckRow
          key={language}
          title={language}
          checked={languages.includes(language)}
          disabled={languages.length === 1 && languages[0] === language}
          onChange={(on) =>
            updateXSettings({
              languages: on ? [...languages, language] : languages.filter((l) => l !== language)
            })
          }
        />
      ))}
    </Section>
  );
}

const SWATCH = {
  default: ['Default', '#ffffff', '#0f1419'],
  dim: ['Dim', '#15202b', '#f7f9f9'],
  dark: ['Lights out', '#000000', '#f7f9f9']
} as const;

export function Display(): React.JSX.Element {
  const me = useMe();
  const { accent, textSize = 'm', background: chosen } = display.use();
  const background = useBackground();
  const automatic = chosen === 'auto';
  return (
    <div className='px-4'>
      {me && (
        <div className='flex gap-2 rounded-2xl border border-(--x-line) px-4 py-3'>
          <AvatarImage account={me} />
          <div className='min-w-0'>
            <p className='flex items-center gap-1'>
              <b className='truncate'>{me.name}</b> <NameBadges account={me} />
              <span className='truncate text-(--x-dim)'>@{me.handle}</span>
            </p>
            <PostText text='At the heart of X are short messages called posts — just like this one — which can include photos, videos, links, text, hashtags, and mentions like @X.' />
          </div>
        </div>
      )}
      <h3 className='mt-6 mb-2 text-xl font-extrabold'>Font size</h3>
      <div className='flex items-center gap-4 rounded-2xl bg-(--x-card) px-4 py-4'>
        <span className='text-[13px]'>Aa</span>
        <div role='radiogroup' aria-label='Font size' className='relative flex flex-1 justify-between'>
          <span className='absolute inset-x-2 top-1/2 h-1 -translate-y-1/2 rounded bg-(--x-accent-soft)' />
          {TEXT_SIZES.map((size, i) => (
            <button
              key={size}
              type='button'
              role='radio'
              aria-checked={size === textSize}
              aria-label={['Extra small', 'Small', 'Default', 'Large', 'Extra large'][i]}
              onClick={() => display.set((s) => void (s.textSize = size))}
              className='relative grid size-8 place-items-center rounded-full hover:bg-(--x-accent-soft)'
            >
              <span
                className={cn(
                  'rounded-full bg-(--x-accent)',
                  size === textSize
                    ? 'size-4'
                    : TEXT_SIZES.indexOf(size) < TEXT_SIZES.indexOf(textSize)
                      ? 'size-2.5'
                      : 'size-2.5 opacity-50'
                )}
              />
            </button>
          ))}
        </div>
        <span className='text-xl'>Aa</span>
      </div>
      <h3 className='mt-6 mb-2 text-xl font-extrabold'>Color</h3>
      <div
        role='radiogroup'
        aria-label='Color'
        className='flex justify-around rounded-2xl bg-(--x-card) py-3'
      >
        {ACCENTS.map((id) => (
          <button
            key={id}
            type='button'
            role='radio'
            aria-checked={id === accent}
            aria-label={id}
            className='grid size-10 place-items-center rounded-full text-white transition-transform hover:scale-110'
            style={{ background: ACCENT_HEX[id] }}
            onClick={() => display.set((s) => void (s.accent = id))}
          >
            {id === accent && <Icon name='check' size={20} />}
          </button>
        ))}
      </div>
      <h3 className='mt-6 mb-2 text-xl font-extrabold'>Background</h3>
      <div role='radiogroup' aria-label='Background' className='flex gap-2 rounded-2xl bg-(--x-card) p-3'>
        {BACKGROUNDS.map((id) => {
          const [label, color, text] = SWATCH[id];
          const on = !automatic && id === background;
          return (
            <button
              key={id}
              type='button'
              role='radio'
              aria-checked={on}
              className={cn(
                'h-16 min-w-0 flex-1 truncate rounded-[4px] border font-bold',
                on ? 'border-2 border-(--x-accent)' : 'border-(--x-line-strong)'
              )}
              style={{ background: color, color: text }}
              onClick={() =>
                display.set((s) => {
                  s.background = id;
                  if (id !== 'default') s.darkStyle = id;
                })
              }
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className='-mx-4 mt-2'>
        <CheckRow
          title='Follow the phone'
          text='Light by day, dark when the phone is in dark mode.'
          checked={automatic}
          onChange={(on) => display.set((s) => void (s.background = on ? 'auto' : background))}
        />
      </div>
    </div>
  );
}

export const About = (): React.JSX.Element => (
  <>
    <Section title='Help'>
      <LinkRow title='Help Center' onClick={() => openUrl('https://help.x.com')} />
      <LinkRow title='Keyboard shortcuts' path={to.shortcuts} />
      <LinkRow title='Community Notes' path='/i/communitynotes' />
    </Section>
    <Section title='Legal'>
      <LinkRow title='Terms of Service' onClick={() => openUrl('https://x.com/en/tos')} />
      <LinkRow title='Privacy Policy' onClick={() => openUrl('https://x.com/en/privacy')} />
      <LinkRow
        title='The X Rules'
        onClick={() => openUrl('https://help.x.com/en/rules-and-policies/x-rules')}
      />
    </Section>
    <Section title='Miscellaneous'>
      <LinkRow title='Developers' onClick={() => openUrl('https://docs.x.com')} />
      <LinkRow title='Businesses' path={`${to.premium}?orgs=1`} />
    </Section>
    <p className='p-4 text-[13px] leading-4 text-(--x-dim)'>
      This is a private simulation of X. Real posts are shown unaltered; everything marked SIM is written by
      Claude. Nothing you do here reaches the real X.
    </p>
  </>
);
