import { signOut } from '@/world/accounts';
import { useActions } from '../core/act';
import { useNav } from '../core/nav';

/** Asks first, like X does. */
export function useLogOut(): () => void {
  const { confirm } = useActions();
  const { navigate } = useNav();
  return () =>
    confirm({
      title: 'Log out of X?',
      text: 'You can always log back in at any time. If you just want to switch accounts, you can do that by adding an existing account.',
      confirm: 'Log out',
      run: () => {
        signOut('x');
        navigate('/', { replace: true });
      }
    });
}
