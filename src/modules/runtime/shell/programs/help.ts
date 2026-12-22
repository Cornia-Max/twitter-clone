/** One line about each command, its usage, and its options: feeds --help, man, whatis and option completion. */
export interface Help {
  about: string;
  usage: string;
  /** '-a, --all  do not ignore entries starting with .' */
  options: string[];
}

const TEXT = `
ls|list directory contents|[OPTION]... [FILE]...
-a, --all  do not ignore entries starting with .
-A, --almost-all  do not list implied . and ..
-d, --directory  list directories themselves, not their contents
-F, --classify  append indicator (one of */=>@|) to entries
-h, --human-readable  with -l, print sizes like 1K 234M 2G etc.
-l  use a long listing format
-R, --recursive  list subdirectories recursively
-r, --reverse  reverse order while sorting
-S  sort by file size, largest first
-t  sort by time, newest first
-1  list one file per line
--color  color the output
cat|concatenate files and print on the standard output|[OPTION]... [FILE]...
-A, --show-all  equivalent to -vET
-b, --number-nonblank  number nonempty output lines
-E, --show-ends  display $ at end of each line
-n, --number  number all output lines
-s, --squeeze-blank  suppress repeated empty output lines
-T, --show-tabs  display TAB characters as ^I
head|output the first part of files|[OPTION]... [FILE]...
-c, --bytes  print the first NUM bytes of each file
-n, --lines  print the first NUM lines instead of the first 10
-q, --quiet  never print headers giving file names
-v, --verbose  always print headers giving file names
tail|output the last part of files|[OPTION]... [FILE]...
-c, --bytes  output the last NUM bytes
-f, --follow  output appended data as the file grows
-F  same as --follow=name --retry
-n, --lines  output the last NUM lines, instead of the last 10
less|opposite of more|[-RNSiF] [FILE]...
-N  display line numbers
-S  chop long lines
-R  output "raw" color control characters
-i  ignore case in searches
cp|copy files and directories|[OPTION]... SOURCE... DEST
-a, --archive  same as -dR --preserve=all
-f, --force  if an existing destination file cannot be opened, remove it and try again
-i, --interactive  prompt before overwrite
-n, --no-clobber  do not overwrite an existing file
-p  preserve mode, ownership, timestamps
-r, --recursive  copy directories recursively
-u, --update  copy only when the SOURCE file is newer
-v, --verbose  explain what is being done
mv|move (rename) files|[OPTION]... SOURCE... DEST
-f, --force  do not prompt before overwriting
-i, --interactive  prompt before overwrite
-n, --no-clobber  do not overwrite an existing file
-v, --verbose  explain what is being done
rm|remove files or directories|[OPTION]... [FILE]...
-f, --force  ignore nonexistent files and arguments, never prompt
-i  prompt before every removal
-r, --recursive  remove directories and their contents recursively
-d, --dir  remove empty directories
-v, --verbose  explain what is being done
mkdir|make directories|[OPTION]... DIRECTORY...
-m, --mode  set file mode (as in chmod)
-p, --parents  no error if existing, make parent directories as needed
-v, --verbose  print a message for each created directory
rmdir|remove empty directories|[OPTION]... DIRECTORY...
-p, --parents  remove DIRECTORY and its ancestors
touch|change file timestamps|[OPTION]... FILE...
-c, --no-create  do not create any files
-d, --date  parse STRING and use it instead of current time
-r, --reference  use this file's times instead of current time
ln|make links between files|[OPTION]... TARGET LINK_NAME
-s, --symbolic  make symbolic links instead of hard links
-f, --force  remove existing destination files
chmod|change file mode bits|[OPTION]... MODE[,MODE]... FILE...
-R, --recursive  change files and directories recursively
-v, --verbose  output a diagnostic for every file processed
chown|change file owner and group|[OPTION]... [OWNER][:[GROUP]] FILE...
-R, --recursive  operate on files and directories recursively
stat|display file or file system status|[OPTION]... FILE...
-c, --format  use the specified FORMAT instead of the default
du|estimate file space usage|[OPTION]... [FILE]...
-a, --all  write counts for all files, not just directories
-c, --total  produce a grand total
-d, --max-depth  print the total for a directory only if it is N or fewer levels below
-h, --human-readable  print sizes in human readable format
-s, --summarize  display only a total for each argument
df|report file system space usage|[OPTION]... [FILE]...
-h, --human-readable  print sizes in powers of 1024
-T, --print-type  print file system type
-i, --inodes  list inode information instead of block usage
tree|list contents of directories in a tree-like format|[-adfhL level] [directory]
-a  all files are listed
-d  list directories only
-L  descend only level directories deep
-h  print the size in a more human readable way
-I  do not list files that match the given pattern
file|determine file type|[-bi] FILE...
-b, --brief  do not prepend filenames to output lines
-i, --mime  output MIME type strings
find|search for files in a directory hierarchy|[path...] [expression]
-name  base of file name matches shell pattern
-iname  like -name, but the match is case insensitive
-type  file is of type c
-size  file uses n units of space
-mtime  file's data was last modified n*24 hours ago
-maxdepth  descend at most levels
-mindepth  do not apply any tests at levels less than
-newer  modified more recently than file
-exec  execute command
-delete  delete files
-empty  file is empty
-path  file name matches shell pattern
-not  true if expression is false
-print0  print the full file name followed by a null character
grep|print lines that match patterns|[OPTION]... PATTERNS [FILE]...
-A, --after-context  print NUM lines of trailing context
-B, --before-context  print NUM lines of leading context
-C, --context  print NUM lines of output context
-c, --count  print only a count of selected lines per FILE
-E, --extended-regexp  PATTERNS are extended regular expressions
-F, --fixed-strings  PATTERNS are strings
-i, --ignore-case  ignore case distinctions in patterns and data
-l, --files-with-matches  print only names of FILEs with selected lines
-n, --line-number  print line number with output lines
-o, --only-matching  show only nonempty parts of lines that match
-P, --perl-regexp  PATTERNS are Perl regular expressions
-q, --quiet  suppress all normal output
-r, --recursive  like --directories=recurse
-v, --invert-match  select non-matching lines
-w, --word-regexp  match only whole words
--include  search only files that match GLOB
--exclude-dir  skip directories that match GLOB
rg|recursively search the current directory for lines matching a pattern|[OPTIONS] PATTERN [PATH ...]
-i, --ignore-case  case insensitive search
-l, --files-with-matches  print the paths with at least one match
-n, --line-number  show line numbers
-t, --type  only search files matching TYPE
-g, --glob  include or exclude files
--files  print each file that would be searched
--hidden  search hidden files and directories
sed|stream editor for filtering and transforming text|[OPTION]... {script-only-if-no-other-script} [input-file]...
-n, --quiet  suppress automatic printing of pattern space
-e, --expression  add the script to the commands to be executed
-i, --in-place  edit files in place (makes backup if SUFFIX supplied)
-E, --regexp-extended  use extended regular expressions in the script
awk|pattern scanning and processing language|[POSIX or GNU style options] [--] 'program' file ...
-F, --field-separator  use fs for the input field separator
-v, --assign  assign the value to the variable
-f, --file  read the program source from the file
sort|sort lines of text files|[OPTION]... [FILE]...
-h, --human-numeric-sort  compare human readable numbers (e.g., 2K 1G)
-k, --key  sort via a key
-n, --numeric-sort  compare according to string numerical value
-r, --reverse  reverse the result of comparisons
-t, --field-separator  use SEP instead of non-blank to blank transition
-u, --unique  output only the first of an equal run
-V, --version-sort  natural sort of (version) numbers within text
uniq|report or omit repeated lines|[OPTION]... [INPUT [OUTPUT]]
-c, --count  prefix lines by the number of occurrences
-d, --repeated  only print duplicate lines, one for each group
-i, --ignore-case  ignore differences in case when comparing
-u, --unique  only print unique lines
cut|remove sections from each line of files|OPTION... [FILE]...
-c, --characters  select only these characters
-d, --delimiter  use DELIM instead of TAB for field delimiter
-f, --fields  select only these fields
tr|translate or delete characters|[OPTION]... STRING1 [STRING2]
-c, --complement  use the complement of STRING1
-d, --delete  delete characters in STRING1, do not translate
-s, --squeeze-repeats  replace each sequence of a repeated character with a single occurrence
wc|print newline, word, and byte counts for each file|[OPTION]... [FILE]...
-c, --bytes  print the byte counts
-m, --chars  print the character counts
-l, --lines  print the newline counts
-w, --words  print the word counts
xargs|build and execute command lines from standard input|[OPTION]... COMMAND [INITIAL-ARGS]...
-0, --null  items are separated by a null, not whitespace
-I  replace R in INITIAL-ARGS with names read from standard input
-n, --max-args  use at most MAX-ARGS arguments per command line
-P, --max-procs  run at most MAX-PROCS processes at a time
-r, --no-run-if-empty  if there are no arguments, then do not run COMMAND
tee|read from standard input and write to standard output and files|[OPTION]... [FILE]...
-a, --append  append to the given FILEs, do not overwrite
seq|print a sequence of numbers|[OPTION]... [FIRST [INCREMENT]] LAST
-s, --separator  use STRING to separate numbers
-w, --equal-width  equalize width by padding with leading zeroes
date|print or set the system date and time|[OPTION]... [+FORMAT]
-d, --date  display time described by STRING, not 'now'
-I, --iso-8601  output date/time in ISO 8601 format
-R, --rfc-email  output date and time in RFC 5322 format
-u, --utc  print Coordinated Universal Time (UTC)
sleep|delay for a specified amount of time|NUMBER[SUFFIX]...
watch|execute a program periodically, showing output fullscreen|[options] command
-d, --differences  highlight changes between updates
-n, --interval  seconds to wait between updates
-t, --no-title  turn off header
diff|compare files line by line|[OPTION]... FILES
-u, --unified  output NUM (default 3) lines of unified context
-r, --recursive  recursively compare any subdirectories found
-q, --brief  report only when files differ
-y, --side-by-side  output in two columns
-N, --new-file  treat absent files as empty
tar|an archiving utility|[OPTION...] [FILE]...
-c, --create  create a new archive
-x, --extract  extract files from an archive
-t, --list  list the contents of an archive
-f, --file  use archive file or device ARCHIVE
-z, --gzip  filter the archive through gzip
-v, --verbose  verbosely list files processed
-C, --directory  change to directory DIR
--exclude  exclude files, given as a PATTERN
--strip-components  strip NUMBER leading components from file names
gzip|compress or expand files|[OPTION]... [FILE]...
-c, --stdout  write on standard output, keep original files unchanged
-d, --decompress  decompress
-k, --keep  keep (don't delete) input files
zip|package and compress (archive) files|[-options] zipfile list
-r  recurse into directories
-q  quiet operation
-j  junk (don't record) directory names
-x  exclude the following names
unzip|list, test and extract compressed files in a ZIP archive|[-opts] file[.zip] [list] [-d exdir]
-l  list files
-d  extract files into exdir
-o  overwrite files WITHOUT prompting
-q  quiet mode
free|display amount of free and used memory in the system|[options]
-b, --bytes  show output in bytes
-m, --mebi  show output in mebibytes
-g, --gibi  show output in gibibytes
-h, --human  show human-readable output
-s, --seconds  repeat printing every N seconds
ps|report a snapshot of the current processes|[options]
-e  all processes
-f  full-format listing
-u  processes by effective user
-p  processes by process ID
-o  user-defined format
top|display Linux processes|[-bn d]
-b  batch-mode operation
-n  number-of-iterations limit
-d  delay-time interval
htop|interactive process viewer|[-dCu]
-d, --delay  set the delay between updates, in tenths of seconds
-u, --user  show only processes for a given user
kill|send a signal to a process|[-s signal|-signal] pid...
uname|print system information|[OPTION]...
-a, --all  print all information
-r, --kernel-release  print the kernel release
-m, --machine  print the machine hardware name
-n, --nodename  print the network node hostname
curl|transfer a URL|[options...] <url>
-d, --data  HTTP POST data
-f, --fail  fail fast with no output on HTTP errors
-F, --form  specify multipart MIME data
-H, --header  pass custom header(s) to server
-i, --include  include protocol response headers in the output
-I, --head  show document info only
-k, --insecure  allow insecure server connections
-L, --location  follow redirects
-N, --no-buffer  disable buffering of the output stream
-o, --output  write to file instead of stdout
-O, --remote-name  write output to a file named as the remote file
-s, --silent  silent mode
-S, --show-error  show error even when -s is used
-u, --user  server user and password
-v, --verbose  make the operation more talkative
-w, --write-out  use output FORMAT after completion
-X, --request  specify request method to use
--json  HTTP POST JSON
--max-time  maximum time allowed for transfer
wget|the non-interactive network downloader|[OPTION]... [URL]...
-O, --output-document  write documents to FILE
-P, --directory-prefix  save files to PREFIX/..
-q, --quiet  quiet (no output)
-c, --continue  resume getting a partially-downloaded file
--spider  don't download anything
ping|send ICMP ECHO_REQUEST to network hosts|[options] <destination>
-c  stop after <count> replies
-i  seconds between sending each packet
-q  quiet output
ssh|OpenSSH remote login client|[-i identity_file] [-p port] [-L address] destination [command]
-i  identity file
-p  port to connect to on the remote host
-L  forward a local port
-N  do not execute a remote command
-v  verbose mode
scp|OpenSSH secure file copy|[-r] [-i identity_file] [-P port] source ... target
-i  identity file
-P  port to connect to on the remote host
-r  recursively copy entire directories
ssh-keygen|OpenSSH authentication key utility|[-t type] [-C comment] [-f output_keyfile] [-N new_passphrase]
-t  type of key to create
-C  comment
-f  filename of the key file
-N  new passphrase
-l  show fingerprint of specified public key file
rsync|a fast, versatile, remote (and local) file-copying tool|[OPTION]... SRC [SRC]... DEST
-a, --archive  archive mode is -rlptgoD
-v, --verbose  increase verbosity
-z, --compress  compress file data during the transfer
-P  same as --partial --progress
-n, --dry-run  perform a trial run with no changes made
--delete  delete extraneous files from dest dirs
nvidia-smi|NVIDIA System Management Interface program|[OPTION1 [ARG1]] [OPTION2 [ARG2]] ...
-h, --help  print usage information and exit
-L, --list-gpus  display a list of GPUs connected to the system
-i, --id  target a specific GPU
-l, --loop  probe until Ctrl+C at specified second interval
-q, --query  display GPU or Unit info
--query-gpu  information about GPU
--query-compute-apps  list of currently active compute processes
--format  comma separated list of format options
tmux|terminal multiplexer|[-V] [command [flags]]
screen|screen manager with VT100/ANSI terminal emulation|[-opts] [cmd [args]]
-S  name this session
-ls  list our sessions
-r  reattach to a detached screen process
-d  detach the elsewhere running screen
-x  attach to a not detached screen
nano|small and friendly text editor|[OPTIONS] [[+LINE[,COLUMN]] FILE]...
-l, --linenumbers  show line numbers in front of the text
-v, --view  view mode (read-only)
vim|Vi IMproved, a programmer's text editor|[arguments] [file ..]
jq|command-line JSON processor|[OPTIONS] FILTER [FILES...]
-c, --compact-output  compact instead of pretty-printed output
-n, --null-input  use null as the single input value
-r, --raw-output  output strings without escapes and quotes
-s, --slurp  read all inputs into an array
-S, --sort-keys  sort keys of each object on output
-e, --exit-status  set exit status code based on the output
--arg  set $name to the string value
base64|base64 encode/decode data and print to standard output|[OPTION]... [FILE]
-d, --decode  decode data
-w, --wrap  wrap encoded lines after COLS character (default 76)
md5sum|compute and check MD5 message digest|[OPTION]... [FILE]...
-c, --check  read checksums from the FILEs and check them
sha256sum|compute and check SHA256 message digest|[OPTION]... [FILE]...
-c, --check  read checksums from the FILEs and check them
which|locate a command|[-a] args
timeout|run a command with a time limit|[OPTION] DURATION COMMAND [ARG]...
-s, --signal  specify the signal to be sent on timeout
-k, --kill-after  also send a KILL signal if COMMAND is still running
nohup|run a command immune to hangups, with output to a non-tty|COMMAND [ARG]...
git|the stupid content tracker|[-v] [-C <path>] <command> [<args>]
openssl|OpenSSL command line program|command [options]
dig|DNS lookup utility|[@server] name [type] [+short]
+short  provide a terse answer
traceroute|print the route packets trace to network host|[-n] [-m max_ttl] host
hostname|show or set the system's host name|[-f] [-i] [-I]
-I, --all-ip-addresses  all addresses for the host
uptime|tell how long the system has been running|[options]
-p, --pretty  show uptime in pretty format
-s, --since  system up since
env|run a program in a modified environment|[OPTION]... [-] [NAME=VALUE]... [COMMAND [ARG]...]
-i, --ignore-environment  start with an empty environment
-u, --unset  remove variable from the environment
id|print real and effective user and group IDs|[OPTION]... [USER]...
-u, --user  print only the effective user ID
-g, --group  print only the effective group ID
-n, --name  print a name instead of a number
split|split a file into pieces|[OPTION]... [FILE [PREFIX]]
-b, --bytes  put SIZE bytes per output file
-l, --lines  put NUMBER lines/records per output file
column|columnate lists|[options] [file ...]
-t, --table  create a table
-s, --separator  possible table delimiters
shuf|generate random permutations|[OPTION]... [FILE]
-n, --head-count  output at most COUNT lines
-i, --input-range  treat each number LO through HI as an input line
xxd|make a hex dump or do the reverse|[options] [infile [outfile]]
-l  stop after len octets
-p  output in postscript plain hexdump style
-r  reverse operation
lscpu|display information about the CPU architecture|[options]
lsblk|list block devices|[options] [<device> ...]
mount|mount a filesystem|[-lhV]
nproc|print the number of processing units available|[OPTION]...
sudo|execute a command as another user|[-u user] command
bash|GNU Bourne-Again SHell|[option] ... [file ...]
-c  read commands from the first non-option argument
-l  act as a login shell
-x  print commands and their arguments as they are executed
realpath|print the resolved path|[OPTION]... FILE...
readlink|print resolved symbolic links or canonical file names|[OPTION]... FILE...
-f, --canonicalize  canonicalize by following every symlink
mktemp|create a temporary file or directory|[OPTION]... [TEMPLATE]
-d, --directory  create a directory, not a file
pgrep|look up processes based on name|[options] <pattern>
-f, --full  use full process name to match
-l, --list-name  list PID and process name
pkill|signal processes based on name|[options] <pattern>
-f, --full  use full process name to match
systemctl|control the systemd system and service manager|[OPTIONS...] COMMAND ...
journalctl|print log entries from the systemd journal|[OPTIONS...]
-u, --unit  show logs from the specified unit
-f, --follow  follow the journal
-n, --lines  number of journal entries to show
bc|an arbitrary precision calculator language|[options] [file ...]
-l, --mathlib  use the predefined math routines
patch|apply a diff file to an original|[OPTION]... [ORIGFILE [PATCHFILE]]
-p, --strip  strip NUM leading components from file names
-i, --input  read patch from PATCHFILE instead of stdin
-R, --reverse  assume patches were created with old and new files swapped
`;

const table = new Map<string, Help>();
for (const line of TEXT.trim().split('\n')) {
  const head = /^([a-z][\w-]*)\|([^|]+)\|(.*)$/.exec(line);
  if (head) table.set(head[1], { about: head[2], usage: head[3], options: [] });
  else [...table.values()].at(-1)?.options.push(line);
}

export const helpFor = (command: string): Help | undefined => table.get(command);
export const allHelp = (): [string, Help][] => [...table];

export function helpText(command: string): string | null {
  const help = table.get(command);
  if (!help) return null;
  const rows = help.options.map((line) => {
    const at = line.indexOf('  ');
    const names = line.slice(0, at);
    return `  ${`${names.startsWith('--') ? '    ' : ''}${names}`.padEnd(27)} ${line.slice(at + 2)}`;
  });
  const about = help.about[0].toUpperCase() + help.about.slice(1);
  return `Usage: ${command} ${help.usage}\n${about}.\n${rows.length ? `\n${rows.join('\n')}\n` : ''}`;
}

/** Options that complete after '-'. */
export function optionNames(command: string): string[] {
  const names = (table.get(command)?.options ?? []).flatMap((line) =>
    line.slice(0, line.indexOf('  ')).split(', ')
  );
  return [...names, '--help'];
}

/** Subcommands, for the second word. */
export const SUBCOMMANDS: Record<string, string[]> = {
  git: 'add branch checkout cherry-pick clone commit config diff fetch init log merge mv pull push rebase remote reset restore rev-parse rm show stash status switch tag'.split(
    ' '
  ),
  apt: 'autoremove full-upgrade install list policy purge remove search show update upgrade'.split(' '),
  'apt-get': 'autoremove clean dist-upgrade install purge remove update upgrade'.split(' '),
  pkg: 'install list-all list-installed reinstall search show uninstall update upgrade'.split(' '),
  pip: 'cache check config download freeze install list show uninstall'.split(' '),
  pip3: 'cache check config download freeze install list show uninstall'.split(' '),
  uv: 'add cache init pip python remove run sync tool venv'.split(' '),
  conda: 'activate create deactivate env info install list remove update'.split(' '),
  tmux: 'attach-session detach-client has-session kill-server kill-session kill-window list-panes list-sessions list-windows new-session new-window rename-session select-window send-keys split-window'.split(
    ' '
  ),
  systemctl: 'disable enable is-active list-units reload restart start status stop'.split(' '),
  docker: 'build compose exec images info logs ps pull run stop version'.split(' '),
  hf: 'auth cache download repo upload version'.split(' '),
  'huggingface-cli': 'delete-cache download login logout repo scan-cache upload whoami'.split(' '),
  ollama: 'cp create list ps pull push rm run serve show stop'.split(' '),
  vllm: 'bench chat complete serve'.split(' '),
  wandb: 'login offline online status sync'.split(' '),
  accelerate: 'config env estimate-memory launch test'.split(' '),
  vercel:
    'alias deploy dev domains env inspect link list login logout logs projects redeploy rollback whoami'.split(
      ' '
    ),
  stripe: 'balance customers listen login logs payment_intents trigger'.split(' '),
  npm: 'ci init install list run test uninstall version'.split(' '),
  openssl: 'base64 dgst enc genrsa rand version'.split(' '),
  jupyter: 'lab notebook server'.split(' '),
  service: ['--status-all', 'cron', 'nginx', 'ssh']
};
