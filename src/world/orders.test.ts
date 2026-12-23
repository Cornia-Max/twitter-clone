import { describe, expect, it } from 'vitest';
import { blocks, called, fields, missing, pick, whichTalks } from './orders';

const OPEN = [
  { num: 31, title: 'Bug in the loader' },
  { num: 28, title: 'Add Bedrock support to the loader' },
  { num: 24, title: 'Request: DOI' }
];
const repo = (id: string): Parameters<typeof missing>[0][number] => ({
  id,
  type: 'dataset',
  downloads: 1,
  likes: 1,
  createdAt: 1
});

describe('which conversation is meant', () => {
  it('goes by the number and by the title, not by the date', () => {
    expect(whichTalks(OPEN, 'hh-rlhf #24, #28')).toEqual([24, 28]);
    expect(whichTalks(OPEN, 'the discussion "Request: DOI"')).toEqual([24]);
    expect(whichTalks(OPEN, 'the one about bedrock support')).toEqual([28]);
    expect(whichTalks(OPEN, 'the newest one about the loader')).toEqual([31]);
  });
  it('takes the newest only when that was said', () => {
    expect(whichTalks(OPEN, 'the newest two')).toEqual([31, 28]);
    expect(whichTalks(OPEN, 'newest')).toEqual([31]);
    expect(whichTalks([OPEN[2]], '')).toEqual([24]);
    expect(whichTalks(OPEN, 'the open issue')).toMatch(/not said which.*#24 "Request: DOI"/);
  });
  it('asks back instead of guessing', () => {
    expect(whichTalks(OPEN, 'the loader issue')).toMatch(/several fit: #31 .*#28/);
    expect(whichTalks(OPEN, '"Crash on start"')).toMatch(/no open discussion there is called.*#31/);
    expect(whichTalks([], 'newest')).toMatch(/no open discussion/);
  });
});

describe('an order with several parts', () => {
  const NAMES = ['visibility', 'archived', 'description'] as const;
  it('keeps the settings of each repository apart', () => {
    expect(
      blocks('courses\ndescription: Lessons\narchived: no\n\nskills\nvisibility: private', NAMES)
    ).toEqual([
      { head: 'courses', description: 'Lessons', archived: 'no' },
      { head: 'skills', visibility: 'private' }
    ]);
    expect(blocks('courses; archived: yes', NAMES)).toEqual([{ head: 'courses', archived: 'yes' }]);
    expect(blocks('courses\nskills\narchived: yes', NAMES)).toEqual([
      { head: 'courses\nskills', archived: 'yes' }
    ]);
  });
  it('does not lose the words below a short line', () => {
    expect(
      fields(
        'channel: announcements\nping: everyone\n\nOffice hours\n\non Friday',
        ['channel', 'text', 'ping'],
        ['text']
      )
    ).toEqual({ channel: 'announcements', ping: 'everyone', head: 'Office hours\n\non Friday' });
    expect(fields('text: One\n\ntwo\npin: yes', ['text', 'pin'], ['text'])).toEqual({
      head: '',
      text: 'One\n\ntwo',
      pin: 'yes'
    });
  });
  it('says which of the names is not there', () => {
    const all = [repo('Anthropic/hh-rlhf'), repo('Anthropic/EconomicIndex')];
    expect(missing(all, 'hh-rlhf, Anthropic/EconomicIndex and red-team-2')).toEqual(['red-team-2']);
    expect(missing(all, 'the most downloaded dataset and all from 2023')).toEqual([]);
  });
});

describe('a name with a remark behind it', () => {
  it('is only the name', () => {
    expect(called('recipe-ideas: a small dataset with 30 rows')).toEqual({
      name: 'recipe-ideas',
      about: 'a small dataset with 30 rows'
    });
    expect(called('Safety datasets - all of ours').name).toBe('Safety datasets');
    expect(called('new dataset: recipe-ideas')).toEqual({ name: 'new dataset: recipe-ideas' });
    expect(called('quiet-hours')).toEqual({ name: 'quiet-hours' });
  });
  it('and "our datasets" are all of them', () => {
    const items = [repo('a/one'), repo('a/two'), { ...repo('a/three'), type: 'model' }];
    expect(pick(items, 'our datasets', { model: 'model', dataset: 'dataset' })).toHaveLength(2);
    expect(pick(items, 'our dataset', { model: 'model', dataset: 'dataset' })).toEqual(expect.any(String));
  });
});
