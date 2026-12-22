import { expect, it } from 'vitest';
import { testShell } from '../harness';
it('still knows how the last command ended while a variable is set', async () => {
  const sh = testShell();
  const out: string[] = [];
  for (const line of [
    'false; rc=$?; echo "a $rc"',
    'sh -c "exit 3"; rc=$?; echo "b $rc"',
    '(exit 4); local_rc=$?; echo "c $local_rc"',
    'f(){ return 5; }; f; rc=$?; echo "d $rc"',
    'x=$(exit 6); echo "e $?"',
    'false; x=1; echo "f $?"',
    'false || rc=$?; echo "g $rc"',
    'false; rc=$? y=$(true); echo "h $rc $?"',
    'g(){ false; local rc=$?; echo "i $rc"; }; g',
    'x=$(exit 6) >/dev/null; echo "j $?"'
  ])
    out.push((await sh.$(line)).out.trim());
  expect(out).toEqual(['a 1', 'b 3', 'c 4', 'd 5', 'e 6', 'f 0', 'g 1', 'h 1 0', 'i 1', 'j 6']);
});
