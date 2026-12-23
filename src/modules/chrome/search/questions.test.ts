import { describe, expect, it } from 'vitest';
import { asQuestion, spelled } from './questions';

describe('people also ask', () => {
  it('turns what is typed into the question it stands for', () => {
    expect(asQuestion('how anthropic makes money', 'anthropic')).toBe('how does anthropic make money?');
    expect(asQuestion('how anthropic does code review', 'anthropic')).toBe(
      'how does anthropic do code review?'
    );
    expect(asQuestion('why anthropic stock is down today', 'Anthropic')).toBe(
      'why is anthropic stock down today?'
    );
    expect(asQuestion('is anthropic a good stock to buy', 'anthropic')).toBe(
      'is anthropic a good stock to buy?'
    );
    expect(asQuestion('how to use claude code', 'claude code')).toBe('how to use claude code?');
  });

  it('leaves out what is no question', () => {
    expect(asQuestion('what anthropic', 'anthropic')).toBeNull();
    expect(asQuestion('what anthropic stock price', 'anthropic')).toBeNull();
    expect(asQuestion('anthropic jobs in london', 'anthropic')).toBeNull();
  });

  it('writes names as the pages do', () => {
    const titles = ['Home \\ Anthropic', 'Anthropic Makes Money', 'OpenAI and Anthropic | Reuters'];
    expect(spelled('how does anthropic make money?', titles)).toBe('How does Anthropic make money?');
    expect(spelled('is anthropic better than openai?', titles)).toBe('Is Anthropic better than OpenAI?');
  });
});
