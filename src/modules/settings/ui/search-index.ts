interface Item {
  to: string;
  title: string;
  /** Where it is found. */
  trail: string;
  words?: string;
}

const item = (to: string, title: string, trail: string, words = ''): Item => ({ to, title, trail, words });

const ITEMS: Item[] = [
  item('/claude', 'Claude & world', 'Settings', 'ai anthropic people simulation'),
  item('/claude', 'Claude API key', 'Claude & world', 'token connect replace remove anthropic'),
  item('/claude', 'Model', 'Claude & world', 'cheapest haiku sonnet opus price'),
  item('/claude', 'Daily budget', 'Claude & world', 'limit spend cost money usage'),
  item('/claude', 'Spending', 'Claude & world', 'usage cost today month chart bill'),
  item('/claude', 'Activity level', 'Claude & world', 'calm normal busy lively speed'),
  item('/claude', 'X API token', 'Claude & world', 'twitter bearer search'),
  item(
    '/cash',
    'Cash',
    'Claude & world',
    'money dollars million capital balance bank rich add more funds 140m'
  ),
  item('/time', 'Speed & time', 'Settings', 'fast quick wait slow'),
  item('/time', 'Skip ahead', 'Speed & time', 'fast forward time travel tomorrow week month jump later'),
  item('/time', 'How fast time runs', 'Speed & time', 'clock speed faster slower forward'),
  item('/time', 'Instant replies', 'Speed & time', 'fast quick answers speed up at once delay minute'),
  item(
    '/story',
    'Story',
    'Settings',
    'true fact secret happened roleplay scenario world lore proof log leak'
  ),
  item('/helper', 'Writing help', 'Settings', 'ai assistant reply suggestions help me write answer'),
  item('/helper', 'Answer for me', 'Writing help', 'automatic auto reply assistant'),
  item('/autopilot', 'Autopilot', 'Settings', 'deputy bot automatic company decisions stop dealer relax'),
  item('/activity', 'World activity', 'Claude & world', 'calls queue problems log'),
  item('/activity', 'Quiet', 'World activity', 'thieves burglary theft cable crime off'),
  item('/memory', 'Memory of the world', 'Claude & world', 'journal chronicle history diary past remember'),
  item('/data', 'Export world', 'Claude & world, Backup', 'save zip download copy'),
  item('/data', 'Import world', 'Claude & world, Backup', 'restore load zip'),
  item('/data', 'Keep data safe', 'Claude & world, Backup', 'persistent storage eviction'),
  item(
    '/data',
    'Erase world',
    'Claude & world, Backup',
    'factory reset delete start over wipe restart begin again new game world save'
  ),
  item('/network', 'Wi-Fi', 'Network & internet', 'internet wlan offline'),
  item('/network', 'Airplane mode', 'Network & internet', 'flight offline'),
  item('/network', 'Mobile number', 'Network & internet', 'sim carrier phone'),
  item('/devices', 'Bluetooth', 'Connected devices', 'pair headphones'),
  item('/apps', 'Installed apps', 'Apps', 'uninstall remove force stop size'),
  item('/notifications', 'App notifications', 'Notifications', 'mute silence banner'),
  item('/notifications/history', 'Notification history', 'Notifications', 'dismissed missed'),
  item('/dnd', 'Do Not Disturb', 'Settings', 'quiet silent mute modes'),
  item('/dnd', 'Quiet hours', 'Do Not Disturb', 'schedule sleep bedtime night'),
  item('/sound', 'Volume', 'Sound', 'loud silent mute ringtone'),
  item('/display', 'Dark theme', 'Display', 'light mode night'),
  item('/display', 'Brightness', 'Display', 'dim screen'),
  item('/display', 'Screen size', 'Display', 'phone unfold tablet full window'),
  item('/wallpaper', 'Wallpaper & style', 'Settings', 'background colour color theme'),
  item('/storage', 'Storage', 'Settings', 'space free up files disk volumes cleanup'),
  item('/battery', 'Battery Saver', 'Battery', 'power motion animation charge'),
  item('/security', 'Screen lock', 'Security', 'pin password code'),
  item('/location', 'Location', 'Settings', 'city weather time zone move home'),
  item('/google', 'Google Account', 'Settings', 'gmail sign in email'),
  item('/accounts', 'Passwords & accounts', 'Settings', 'login sign out suspended'),
  item('/display', 'Display size and text', 'Display', 'font big small zoom accessibility larger'),
  item('/system', 'Navigation mode', 'System', 'gestures buttons back home recents'),
  item('/system', 'Units', 'System', 'celsius fahrenheit metric imperial temperature'),
  item('/system', 'Date & time', 'System', 'clock time zone'),
  item('/system/update', 'System update', 'System', 'version new check install upgrade software'),
  item(
    '/system/whats-new',
    'What is new',
    'System update',
    'news features changes changelog pixel drop update'
  ),
  item('/system', 'Restart', 'System', 'reboot power'),
  item('/about', 'About phone', 'Settings', 'build version number name birthday'),
  item('/about/credits', 'Credits and licences', 'About phone', 'open source mit legal trademarks'),
  item(
    '/about/services',
    'Outside services',
    'About phone',
    'privacy hosts requests tracking google anthropic'
  ),
  item('/about/safety', 'Safety', 'About phone', 'privacy sim mark real cards passwords help')
];

/** Every word must match somewhere; titles that start with the query come first. */
export function searchIndex(query: string): Item[] {
  const wanted = query.toLowerCase().trim();
  if (!wanted) return [];
  const words = wanted.replace(/[-&]/g, ' ').split(/\s+/).filter(Boolean);
  const rank = ({ title }: Item): number => {
    const text = title.toLowerCase();
    return text.startsWith(wanted) ? 0 : text.includes(wanted) ? 1 : 2;
  };
  return ITEMS.filter((entry) => {
    const text = `${entry.title} ${entry.trail} ${entry.words}`.toLowerCase().replace(/[-&]/g, ' ');
    return words.every((word) => text.split(/\s+/).some((part) => part.startsWith(word)));
  }).sort((a, b) => rank(a) - rank(b));
}
