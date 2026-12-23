import { expect, it } from 'vitest';
import { withoutRole } from './player';

it('gives the player a name in what people read', () => {
  expect(withoutRole('THE PLAYER CALLS A STRANGER AN IDIOT WITH A CARTOON', 'Alex Rivera')).toBe(
    'ALEX RIVERA CALLS A STRANGER AN IDIOT WITH A CARTOON'
  );
  expect(withoutRole('@AnthropicAI [THE PLAYER]: hello there', 'Alex Rivera')).toBe(
    '@AnthropicAI Alex Rivera: hello there'
  );
  expect(withoutRole("so the player's joke is late", 'Anthropic')).toBe("so Anthropic's joke is late");
  expect(withoutRole('the player of the match scored twice', 'Alex Rivera')).toBe(
    'the player of the match scored twice'
  );
});
