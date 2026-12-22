import { useState } from 'react';
import { Plus, Sparkles, X } from 'lucide-react';
import { brainAvailable } from '@/brain';
import { openApp, openUrl, toast } from '@/os/api';
import { PayWith } from '@/ui/pay-with';
import { useCompany } from '@/world/company';
import { publish } from '../../../engine/feed';
import { DEPARTMENTS, draftPosting, editPosting, postJob } from '../../../engine/jobs';
import { goingRate } from '../../../engine/pay';
import { activeCompany, hiring, linkedin, ME, PAGE } from '../../../engine/state';
import { usd } from '../../../engine/words';
import {
  Area,
  Block,
  Button,
  Empty,
  Field,
  RoundButton,
  Select,
  Silent,
  Small,
  SubBar,
  useNav
} from '../kit';
import type { NewJob } from '../../../engine/jobs';

const BUDGETS = [0, 1500, 3000, 6000, 12000, 25000];
/** Where the job is decides whose papers matter. */
const countryOf = (location: string): string =>
  !location || /,\s*[A-Z]{2}$|united states|^usa?$/i.test(location.trim())
    ? 'the United States'
    : location.split(',').at(-1)!.trim();
const questionsFor = (location: string): string[] => [
  'How many years of experience do you have in this field?',
  'What is the piece of work you are most proud of, and what was your part in it?',
  `Are you legally authorized to work in ${countryOf(location)}?`,
  'When could you start?'
];

const cents = (text: string): number => Math.round(Number(text.replace(/[^\d.]/g, '')) || 0) * 100;
const digits = (value: number): string => (value ? Math.round(value / 100).toLocaleString('en-US') : '');

/** New posting (also as a copy of another one) or the same form to change one. */
export function JobForm({ jobId, copyOf }: { jobId?: string; copyOf?: string }): React.JSX.Element {
  const { navigate, back } = useNav();
  const company = useCompany();
  const page = linkedin.use((s) => s.page);
  const old = hiring.use((s) => s.jobs[jobId ?? copyOf ?? '']);
  const [form, setForm] = useState<NewJob>({
    title: old?.title ?? '',
    department: old?.department ?? 'Engineering',
    workplace: old?.workplace ?? 'Remote',
    // Somebody who works from home can live anywhere in the country the company is registered in.
    location: old?.location ?? 'United States',
    type: old?.type ?? 'Full-time',
    salaryMinCents: old?.salaryMinCents ?? 0,
    salaryMaxCents: old?.salaryMaxCents ?? 0,
    description: old?.description ?? '',
    skills: old?.skills ?? [],
    questions: old?.questions ?? [],
    dailyBudgetCents: jobId ? (old?.dailyBudgetCents ?? 0) : 0,
    source: old?.source ?? null
  });
  const [skills, setSkills] = useState(form.skills.join(', '));
  const [low, setLow] = useState(digits(form.salaryMinCents));
  const [high, setHigh] = useState(digits(form.salaryMaxCents));
  const [errors, setErrors] = useState<
    Partial<Record<'title' | 'description' | 'salary' | 'pay' | 'form', string>>
  >({});
  const [writing, setWriting] = useState(false);
  const [announce, setAnnounce] = useState(!jobId);
  const change = (patch: Partial<NewJob>): void => setForm((f) => ({ ...f, ...patch }));
  const usual = form.title.trim().length > 2 ? goingRate(form.title, form.department, form.location) : 0;

  if (jobId && !old)
    return (
      <Empty title='This job no longer exists'>
        <Button look='line' onClick={() => navigate('/hiring')}>
          Your job posts
        </Button>
      </Empty>
    );
  if (!activeCompany())
    return (
      <div className='h-full overflow-y-auto'>
        <SubBar title='Post a job' />
        <Empty
          title={company ? `${company.name} is not registered yet` : 'You need a company to hire'}
          text={`LinkedIn posts jobs for registered companies only. ${company ? 'The state is still looking at yours.' : 'The Company app founds one in a minute.'}`}
        >
          <Button onClick={() => (company ? openUrl('https://stripe.com/atlas') : openApp('company'))}>
            {company ? 'See the status' : 'Start a company'}
          </Button>
        </Empty>
      </div>
    );

  const write = async (): Promise<void> => {
    if (!form.title.trim()) return setErrors({ title: 'Add the job title first.' });
    setErrors({});
    setWriting(true);
    try {
      const text = await draftPosting(form, (description) => change({ description }));
      change({ description: text });
    } catch {
      toast('The text could not be written. Try again.');
    }
    setWriting(false);
  };
  const submit = (): void => {
    const salaryMinCents = cents(low);
    const salaryMaxCents = cents(high) || salaryMinCents;
    const wrong: typeof errors = {
      ...(!form.title.trim() && { title: 'Enter a job title' }),
      ...(form.description.trim().length < 40 && {
        description: 'Describe the job in at least a sentence or two.'
      }),
      ...(salaryMaxCents < salaryMinCents && { salary: 'The upper end is below the lower end.' }),
      ...(salaryMaxCents > 0 && salaryMaxCents < 1_500_000 && { salary: 'Enter the pay for a whole year.' }),
      ...(form.dailyBudgetCents > 0 && !form.source && { pay: 'Choose how to pay for the promotion.' })
    };
    setErrors(wrong);
    if (Object.keys(wrong).length) return;
    const input: NewJob = {
      ...form,
      salaryMinCents: salaryMinCents || salaryMaxCents,
      salaryMaxCents,
      skills: skills
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10),
      questions: form.questions.map((q) => q.trim()).filter(Boolean)
    };
    if (jobId) {
      editPosting(jobId, input);
      toast('Your job was updated.');
      return navigate('/hiring', { replace: true });
    }
    const result = postJob(input);
    if (!result.ok) return setErrors({ form: result.message });
    if (announce)
      publish({
        text: `We’re hiring! ${company?.name} is looking for a ${input.title}. Know somebody great? Send them my way.\n\n#hiring`,
        as: page ? PAGE : ME,
        jobId: result.job.id
      });
    toast('Your job is live. We’ll tell you when people apply.');
    navigate(`/hiring/jobs/${result.job.id}/applicants`, { replace: true });
  };

  return (
    <div className='flex h-full flex-col'>
      <SubBar title={jobId ? 'Edit job' : 'Post a job'} />
      <form
        noValidate
        className='min-h-0 flex-1 overflow-y-auto'
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className='mx-auto max-w-[780px] space-y-2 pb-8 @3xl:px-4 @3xl:py-6'>
          <Block title={jobId ? 'Job details' : 'Tell us who you’re hiring for'}>
            <div className='space-y-4'>
              <Field
                label='Job title'
                required
                placeholder='Ex: Machine Learning Engineer'
                value={form.title}
                error={errors.title}
                onChange={({ target }) => change({ title: target.value })}
              />
              <div className='grid gap-4 @xl:grid-cols-2'>
                <Field label='Company' value={company?.name ?? ''} disabled />
                <Select
                  label='Department'
                  value={form.department}
                  onChange={({ target }) => change({ department: target.value })}
                >
                  {DEPARTMENTS.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </Select>
                <Select
                  label='Workplace type'
                  required
                  value={form.workplace}
                  onChange={({ target }) => {
                    const workplace = target.value as NewJob['workplace'];
                    const office = company?.address?.split(',').slice(-2).join(',').trim() ?? '';
                    const [home, away] =
                      workplace === 'Remote' ? ['United States', office] : [office, 'United States'];
                    change({ workplace, location: form.location === away ? home : form.location });
                  }}
                >
                  {(['On-site', 'Hybrid', 'Remote'] as const).map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </Select>
                <Select
                  label='Job type'
                  required
                  value={form.type}
                  onChange={({ target }) => change({ type: target.value as NewJob['type'] })}
                >
                  {(['Full-time', 'Part-time', 'Contract', 'Temporary', 'Internship'] as const).map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </Select>
              </div>
              <Field
                label={form.workplace === 'Remote' ? 'Location (where people may live)' : 'Job location'}
                required
                value={form.location}
                placeholder='San Francisco, CA'
                onChange={({ target }) => change({ location: target.value })}
              />
              <div>
                <div className='mb-1 flex items-end justify-between'>
                  <span className='text-[14px] text-(--li-soft)'>Description*</span>
                  {brainAvailable('live') && (
                    <Button
                      look='line'
                      busy={writing}
                      className='h-7 text-[13px]'
                      onClick={() => void write()}
                    >
                      {!writing && <Sparkles size={14} />} Write with AI
                    </Button>
                  )}
                </div>
                <Area
                  label=''
                  aria-label='Description'
                  rows={12}
                  max={8000}
                  value={form.description}
                  error={errors.description}
                  readOnly={writing}
                  onChange={({ target }) => change({ description: target.value })}
                />
                <Silent what='Claude cannot write the text' />
              </div>
              <Field
                label='Skills (separate with commas)'
                placeholder='PyTorch, Python, distributed training'
                value={skills}
                onChange={({ target }) => setSkills(target.value)}
              />
            </div>
          </Block>
          <Block title='Salary range'>
            <div className='grid grid-cols-2 gap-4'>
              <Field
                label='From, a year'
                inputMode='numeric'
                placeholder='$'
                value={low}
                error={errors.salary}
                onChange={({ target }) => setLow(target.value)}
              />
              <Field
                label='To, a year'
                inputMode='numeric'
                placeholder='$'
                value={high}
                onChange={({ target }) => setHigh(target.value)}
              />
            </div>
            <Small className='mt-2'>
              {usual ? `Jobs like this pay around ${usd(usual)} in the US. ` : ''}Postings that name the pay
              get more and better fitting applications.
            </Small>
          </Block>
          <Block title='Screening questions'>
            <ul className='space-y-3'>
              {form.questions.map((q, i) => (
                <li key={i} className='flex items-start gap-2'>
                  <Field
                    label={`Question ${i + 1}`}
                    boxClass='flex-1'
                    maxLength={200}
                    value={q}
                    onChange={({ target }) =>
                      change({ questions: form.questions.map((x, n) => (n === i ? target.value : x)) })
                    }
                  />
                  <RoundButton
                    aria-label={`Remove question ${i + 1}`}
                    className='mt-5'
                    onClick={() => change({ questions: form.questions.filter((_, n) => n !== i) })}
                  >
                    <X size={18} />
                  </RoundButton>
                </li>
              ))}
            </ul>
            <div className='mt-3 flex flex-wrap gap-2'>
              {questionsFor(form.location)
                .filter((q) => !form.questions.includes(q))
                .slice(0, 3)
                .map((q) => (
                  <Button
                    key={q}
                    look='grey'
                    className='h-auto min-h-8 py-1 text-left'
                    disabled={form.questions.length >= 6}
                    onClick={() => change({ questions: [...form.questions, q] })}
                  >
                    <Plus size={14} /> {q}
                  </Button>
                ))}
              <Button
                look='line'
                disabled={form.questions.length >= 6}
                onClick={() => change({ questions: [...form.questions, ''] })}
              >
                <Plus size={14} /> Your own question
              </Button>
            </div>
          </Block>
          <Block title='Promote your job'>
            <p className='mb-3 text-[14px] leading-5'>
              Free posts slip down the list after a few days. Promoted ones stay at the top and are
              recommended to people who fit.
            </p>
            <Select
              label='Daily budget'
              value={form.dailyBudgetCents}
              onChange={({ target }) => change({ dailyBudgetCents: Number(target.value) })}
            >
              {[...new Set([...BUDGETS, form.dailyBudgetCents])]
                .sort((a, b) => a - b)
                .map((b) => (
                  <option key={b} value={b}>
                    {b ? `${usd(b)} a day` : 'Free, no promotion'}
                  </option>
                ))}
            </Select>
            {form.dailyBudgetCents > 0 && (
              <div className='mt-4'>
                <PayWith
                  variant='select'
                  autoSelect
                  value={form.source}
                  onChange={(source) => change({ source })}
                />
                <Small className='mt-2'>
                  Billed every day while the job is open. Pause or close it at any time.
                </Small>
                {errors.pay && (
                  <p role='alert' className='mt-1 text-[12px] text-(--li-red)'>
                    {errors.pay}
                  </p>
                )}
              </div>
            )}
          </Block>
          {!jobId && (
            <label className='flex items-center gap-2 px-4 py-2 text-[14px]'>
              <input
                type='checkbox'
                className='size-4 accent-[#057642]'
                checked={announce}
                onChange={({ target }) => setAnnounce(target.checked)}
              />
              Share with my network that we are hiring
            </label>
          )}
          {(errors.form || Object.keys(errors).length > 0) && (
            <p role='alert' className='px-4 text-[14px] text-(--li-red)'>
              {errors.form ?? 'Please fix the fields marked in red.'}
            </p>
          )}
          <div className='flex justify-end gap-2 px-4'>
            <Button look='grey' size='md' onClick={back}>
              Cancel
            </Button>
            <Button type='submit' size='md' disabled={writing}>
              {jobId ? 'Save' : form.dailyBudgetCents ? 'Promote job' : 'Post job for free'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
