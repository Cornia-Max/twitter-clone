package POSIX;
# The part of POSIX that scripts use, in Perl itself: the compiled Perl comes without this module.
use strict;
use warnings;
use Exporter 'import';
use Time::Local ();

use constant {
  EXIT_SUCCESS => 0, EXIT_FAILURE => 1, WNOHANG => 1, WUNTRACED => 2,
  INT_MAX => 2147483647, INT_MIN => -2147483648, UINT_MAX => 4294967295,
  LONG_MAX => 9223372036854775807, LONG_MIN => -9223372036854775807 - 1,
  DBL_MAX => 1.79769313486231570e308, DBL_MIN => 2.2250738585072014e-308, DBL_EPSILON => 2.220446049250313e-16,
  FLT_MAX => 3.40282346638528859812e38, FLT_EPSILON => 1.1920928955078125e-07,
  LC_ALL => 6, LC_COLLATE => 3, LC_CTYPE => 0, LC_MONETARY => 4, LC_NUMERIC => 1, LC_TIME => 2,
  SIGHUP => 1, SIGINT => 2, SIGQUIT => 3, SIGKILL => 9, SIGUSR1 => 10, SIGUSR2 => 12, SIGPIPE => 13,
  SIGALRM => 14, SIGTERM => 15, SIGCHLD => 17, STDIN_FILENO => 0, STDOUT_FILENO => 1, STDERR_FILENO => 2,
  ENOENT => 2, EINTR => 4, EACCES => 13, EEXIST => 17, EINVAL => 22, EAGAIN => 11
};

our @EXPORT = qw(
  EXIT_SUCCESS EXIT_FAILURE WNOHANG WUNTRACED INT_MAX INT_MIN UINT_MAX LONG_MAX LONG_MIN DBL_MAX DBL_MIN DBL_EPSILON
  FLT_MAX FLT_EPSILON LC_ALL LC_COLLATE LC_CTYPE LC_MONETARY LC_NUMERIC LC_TIME SIGHUP SIGINT SIGQUIT SIGKILL SIGUSR1
  SIGUSR2 SIGPIPE SIGALRM SIGTERM SIGCHLD STDIN_FILENO STDOUT_FILENO STDERR_FILENO ENOENT EINTR EACCES EEXIST EINVAL
  EAGAIN WIFEXITED WEXITSTATUS WIFSIGNALED WTERMSIG floor ceil fmod pow tan asin acos atan sinh cosh tanh log10 ldexp
  frexp modf fabs strtol strtod strftime mktime setlocale isatty toupper tolower strstr strerror ctime asctime
);
our @EXPORT_OK = qw(round trunc lround fmin fmax log2 cbrt _exit INFINITY NAN getpid uname dup2 isnan isinf copysign);
our %EXPORT_TAGS = map { $_ => [@EXPORT] }
  qw(sys_wait_h limits_h float_h locale_h signal_h errno_h math_h stdlib_h string_h time_h unistd_h ctype_h fcntl_h);

use constant { INFINITY => 9**9**9, NAN => -sin(9**9**9) };
sub WIFEXITED { ($_[0] & 127) == 0 }
sub WEXITSTATUS { ($_[0] >> 8) & 255 }
sub WIFSIGNALED { ($_[0] & 127) != 0 }
sub WTERMSIG { $_[0] & 127 }

sub trunc { my ($x) = @_; abs($x) < 2**53 ? int($x) : $x }
sub floor { my ($x) = @_; my $i = trunc($x); $i > $x ? $i - 1 : $i }
sub ceil { my ($x) = @_; my $i = trunc($x); $i < $x ? $i + 1 : $i }
sub round { my ($x) = @_; $x < 0 ? -floor(-$x + 0.5) : floor($x + 0.5) }
*lround = \&round;
sub fmod { my ($x, $y) = @_; my $r = abs($x) - abs($y) * floor(abs($x) / abs($y)); $x < 0 ? -$r : $r }
sub pow { $_[0]**$_[1] }
sub fabs { abs($_[0]) }
sub fmin { $_[0] < $_[1] ? $_[0] : $_[1] }
sub fmax { $_[0] > $_[1] ? $_[0] : $_[1] }
sub copysign { $_[1] < 0 ? -abs($_[0]) : abs($_[0]) }
sub isnan { $_[0] != $_[0] }
sub isinf { abs($_[0]) == INFINITY }
sub log10 { my $n = log($_[0]) / log(10); my $r = round($n); abs($r) < 300 && 10**$r == $_[0] ? $r : $n }
sub log2 { my $n = log($_[0]) / log(2); my $r = round($n); abs($r) < 1000 && 2**$r == $_[0] ? $r : $n }
sub cbrt { $_[0] < 0 ? -((-$_[0])**(1 / 3)) : $_[0]**(1 / 3) }
sub tan { sin($_[0]) / cos($_[0]) }
sub asin { atan2($_[0], sqrt(1 - $_[0]**2)) }
sub acos { atan2(sqrt(1 - $_[0]**2), $_[0]) }
sub atan { atan2($_[0], 1) }
sub sinh { (exp($_[0]) - exp(-$_[0])) / 2 }
sub cosh { (exp($_[0]) + exp(-$_[0])) / 2 }
sub tanh { my ($x) = @_; abs($x) > 20 ? ($x < 0 ? -1 : 1) : sinh($x) / cosh($x) }
sub ldexp { $_[0] * 2**$_[1] }
sub modf { my $i = trunc($_[0]); ($_[0] - $i, $i) }

sub frexp {
  my ($x) = @_;
  return (0, 0) unless $x;
  my $e = floor(log(abs($x)) / log(2)) + 1;
  my $m = $x / 2**$e;
  ($m, $e) = ($m * 2, $e - 1) if abs($m) < 0.5;
  ($m, $e) = ($m / 2, $e + 1) if abs($m) >= 1;
  return ($m, $e);
}

sub strtol {
  my ($text, $base) = @_;
  $base ||= $text =~ /^\s*[-+]?0x/i ? 16 : $text =~ /^\s*[-+]?0\d/ ? 8 : 10;
  my ($sign, $rest) = $text =~ /^\s*([-+]?)(.*)$/s;
  $rest =~ s/^0x//i if $base == 16;
  my $n = 0;
  while ($rest =~ /^([0-9a-z])/i) {
    my $digit = index('0123456789abcdefghijklmnopqrstuvwxyz', lc $1);
    last if $digit >= $base;
    $n = $n * $base + $digit;
    substr($rest, 0, 1) = '';
  }
  $n = -$n if $sign eq '-';
  return wantarray ? ($n, length $rest) : $n;
}

sub strtod {
  my ($text) = @_;
  my ($number, $rest) = $text =~ /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(.*)$/is;
  ($number, $rest) = (0, $text) unless defined $number;
  return wantarray ? ($number + 0, length $rest) : $number + 0;
}

sub toupper { uc $_[0] }
sub tolower { lc $_[0] }
sub strstr { index($_[0], $_[1]) }
sub strerror { local $! = $_[0]; "$!" }
sub setlocale { 'C' }
sub isatty { my ($h) = @_; my @std = (*STDIN, *STDOUT, *STDERR); -t ($h =~ /^[012]$/ ? $std[$h] : $h) }
sub getpid { $$ }
sub uname { split /\n/, `uname -s; uname -n; uname -r; uname -v; uname -m` }
sub _exit { exit $_[0] }
sub ctime { my $t = localtime($_[0]); "$t\n" }
sub asctime { strftime("%a %b %e %H:%M:%S %Y\n", @_) }

my @DAYS = qw(Sunday Monday Tuesday Wednesday Thursday Friday Saturday);
my @MONTHS = qw(January February March April May June July August September October November December);

# Fields out of range move on to the next minute, day or month, as with mktime(3).
sub seconds {
  my ($s, $m, $h, $day, $month, $year) = @_;
  $year += 1900 + floor($month / 12);
  my $first = Time::Local::timegm_modern(0, 0, 0, 1, $month - 12 * floor($month / 12), $year);
  return $first + ($day - 1) * 86400 + $h * 3600 + $m * 60 + $s;
}

sub offset {
  my ($at) = @_;
  my @l = localtime($at);
  return Time::Local::timegm_modern(@l[0 .. 4], $l[5] + 1900) - $at;
}

sub mktime {
  my $local = seconds(@_);
  my $at = $local - offset($local);
  return $local - offset($at);
}

sub strftime {
  my ($format, @t) = @_;
  $_ //= 0 for @t[0 .. 5];
  my $at = seconds(@t);
  my ($s, $m, $h, $day, $month, $year, $weekday, $yearday) = gmtime($at);
  $year += 1900;
  my $zone = offset($at);
  my $thursday = $yearday - ($weekday + 6) % 7 + 3;
  my $length = sub { $_[0] % 4 == 0 && ($_[0] % 100 || $_[0] % 400 == 0) ? 366 : 365 };
  my $isoyear = $thursday < 0 ? $year - 1 : $thursday >= $length->($year) ? $year + 1 : $year;
  $thursday += $length->($isoyear) if $thursday < 0;
  $thursday -= $length->($year) if $isoyear > $year;
  my $two = sub { sprintf '%02d', $_[0] };
  my %value;
  %value = (
    Y => sub { $year }, C => sub { $two->(int($year / 100)) }, y => sub { $two->($year % 100) },
    m => sub { $two->($month + 1) }, d => sub { $two->($day) }, e => sub { sprintf '%2d', $day },
    H => sub { $two->($h) }, I => sub { $two->(($h + 11) % 12 + 1) }, k => sub { sprintf '%2d', $h },
    l => sub { sprintf '%2d', ($h + 11) % 12 + 1 }, M => sub { $two->($m) }, S => sub { $two->($s) },
    p => sub { $h < 12 ? 'AM' : 'PM' }, P => sub { $h < 12 ? 'am' : 'pm' },
    a => sub { substr $DAYS[$weekday], 0, 3 }, A => sub { $DAYS[$weekday] },
    b => sub { substr $MONTHS[$month], 0, 3 }, h => sub { substr $MONTHS[$month], 0, 3 }, B => sub { $MONTHS[$month] },
    j => sub { sprintf '%03d', $yearday + 1 }, u => sub { $weekday || 7 }, w => sub { $weekday },
    U => sub { $two->(int(($yearday + 7 - $weekday) / 7)) },
    W => sub { $two->(int(($yearday + 7 - ($weekday + 6) % 7) / 7)) },
    V => sub { $two->(int($thursday / 7) + 1) }, G => sub { $isoyear }, g => sub { $two->($isoyear % 100) },
    s => sub { $at - $zone }, n => sub { "\n" }, t => sub { "\t" }, '%' => sub { '%' },
    z => sub { sprintf '%s%02d%02d', $zone < 0 ? '-' : '+', int(abs($zone) / 3600), int(abs($zone) / 60) % 60 },
    Z => sub { $zone ? '' : 'UTC' },
    F => sub { join '-', map { $value{$_}->() } qw(Y m d) }, T => sub { join ':', map { $value{$_}->() } qw(H M S) },
    R => sub { join ':', map { $value{$_}->() } qw(H M) }, D => sub { join '/', map { $value{$_}->() } qw(m d y) },
    x => sub { $value{D}->() }, X => sub { $value{T}->() },
    r => sub { join(':', map { $value{$_}->() } qw(I M S)) . ' ' . $value{p}->() },
    c => sub { join ' ', map { $value{$_}->() } qw(a b e T Y) }
  );
  $format =~ s/%[EO_0-]?([%a-zA-Z])/$value{$1} ? $value{$1}->() : "%$1"/ge;
  return $format;
}

1;
