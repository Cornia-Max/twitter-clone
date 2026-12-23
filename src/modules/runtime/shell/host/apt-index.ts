/**
 * Packages of the Ubuntu 24.04 archive people install on servers, with what they bring along; from its own index (Packages.gz of
 * noble and noble-updates). name|version|installed kB|download kB|u for universe, b for part of every server image|needs|summary
 */
export const APT_INDEX = `2to3|3.12.3-0ubuntu2.1|32|11|u|python3-lib2to3|
7zip|23.01+dfsg-11|6158|1846|u||
acl|2.3.2-1build1.1|192|39|b||access control list - utilities
adduser|3.137ubuntu1|452|101|b||
adwaita-icon-theme|46.0-1|12051|723||gtk-update-icon-cache hicolor-icon-theme ubuntu-mono|
ansible|9.2.0+dfsg-0ubuntu5|287334|16443|u|ansible-core python3-dnspython python3-netaddr|Configuration management, deployment, and task execution system
ansible-core|2.16.3-0ubuntu2|7912|1280|u|python3-resolvelib python3-dnspython python3-netaddr|
apache2|2.4.58-1ubuntu8.21|458|90||apache2-bin apache2-data apache2-utils|Apache HTTP Server
apache2-bin|2.4.58-1ubuntu8.21|5025|1342||libapr1t64 libaprutil1-dbd-sqlite3 libaprutil1-ldap libaprutil1t64 liblua5.4-0|
apache2-data|2.4.58-1ubuntu8.21|857|163|||
apache2-utils|2.4.58-1ubuntu8.21|333|103||libapr1t64 libaprutil1t64|
apparmor|4.0.1really4.0.1-0ubuntu0.24.04.9|3148|640|b||
apport|2.28.3-0ubuntu0.1|656|85|b||
apport-core-dump-handler|2.28.3-0ubuntu0.1|38|19|b||
apport-symptoms|0.25|60|13|b||
appstream|1.0.2-1build6|332|69|b||
apt|2.8.4ubuntu0.1|4108|1397|b||
apt-file|3.3|76|26|u|libapt-pkg-perl libregexp-assemble-perl|search for files within Debian packages (command-line interface)
apt-transport-https|2.8.4ubuntu0.1|36|26|ub||transitional package for https support
apt-utils|2.8.4ubuntu0.1|1009|315|b||package management related utility programs
aptitude|0.8.13-5ubuntu5|3548|1229|u|aptitude-common libboost-iostreams1.83.0 libcwidget4 libsigc++-2.0-0v5 libxapian30|terminal-based package manager
aptitude-common|0.8.13-5ubuntu5|10037|1800|u||
aria2|1.37.0+debian-1build3|1980|387|u|libaria2-0|High speed download utility
at|3.2.5-2.1ubuntu3|155|41|u||Delayed job execution and batch processing
at-spi2-common|2.52.0-1build1|52|9|||
auditd|1:3.1.2-2.1ubuntu0.1|710|215||libauparse0t64|User space tools for security auditing
autoconf|2.71-3|2024|339||m4|automatic configure script builder
autojump|22.5.1-1.1|153|33|u||shell extension to jump to frequently used directories
automake|1:1.16.5-1.3ubuntu1|1576|558||autoconf autotools-dev|Tool for generating GNU Standards-compliant Makefiles
autossh|1.4g-1|87|29|u||Automatically restart SSH sessions and tunnels
autotools-dev|20220109.1|134|45|||
axel|2.17.13-1build2|213|61|u||light command line download accelerator
base-files|13ubuntu10.5|426|73|b||
base-passwd|3.6.3build1|254|51|b||
bash|5.2.21-2ubuntu4|1900|794|b||
bash-completion|1:2.11-8|1454|180|b||programmable completion for the bash shell
bat|0.24.0-1build1|5219|2333|u|libgit2-1.7|cat(1) clone with syntax highlighting and git integration
bc|1.07.1-3ubuntu4|213|85|b||GNU bc arbitrary precision calculator language
bcache-tools|1.0.8-5build1|106|20|b||
bind9-dnsutils|1:9.18.39-0ubuntu0.24.04.9|513|156|b||Clients provided with BIND 9
bind9-host|1:9.18.39-0ubuntu0.24.04.9|160|50|b||
bind9-libs|1:9.18.39-0ubuntu0.24.04.9|3450|1263|b||
binutils|2.42-4ubuntu2.12|162|18||binutils-common libbinutils binutils-x86-64-linux-gnu|
binutils-common|2.42-4ubuntu2.12|564|241|||
binutils-x86-64-linux-gnu|2.42-4ubuntu2.12|11549|2463||binutils-common libbinutils libctf-nobfd0 libctf0 libgprofng0 libsframe1|
bison|2:3.8.2+dfsg-1ubuntu0.24.04.1|2456|749||m4|YACC-compatible parser generator
blt|2.5.3+dfsg-7build1|20|5||tk8.6-blt2.5|
bolt|0.9.7-1|457|141|b||
bpfcc-tools|0.29.1+ds-1ubuntu7|2817|687||python3-bpfcc python3-netaddr|tools for BPF Compiler Collection (BCC)
bpftrace|0.20.2-1ubuntu4.3|3427|1011||libbpfcc libclang1-18 libllvm18|high-level tracing language for Linux eBPF
bsdextrautils|2.39.3-9ubuntu6.7|288|74|b||
bsdutils|1:2.39.3-9ubuntu6.7|289|97|b||
btop|1.3.0-1|1582|566|u||Modern and colorful command line resource monitor that shows usage and stats
btrfs-progs|6.6.3-1.1build2|4953|984|b||Checksumming Copy on Write Filesystem utilities
bubblewrap|0.9.0-1ubuntu0.3|130|50|||utility for unprivileged chroot and namespace manipulation
build-essential|12.10ubuntu1|17|5||libc6-dev gcc g++ make dpkg-dev|Informational list of build-essential packages
busybox-initramfs|1:1.36.1-6ubuntu3.1|350|189|b||
busybox-static|1:1.36.1-6ubuntu3.1|2123|1009|b||
byobu|6.11-0ubuntu1.1|560|104|b||text window manager, shell multiplexer, integrated DevOps environment
bzip2|1.0.8-5.1ubuntu0.1|109|35|b||high-quality block-sorting file compressor - utilities
ca-certificates|20261130ubuntu0.24.04.1|314|131|b||Common CA certificates
ca-certificates-java|20240118ubuntu0.24.04.2|43|12|||
cargo|1.75.0+dfsg0ubuntu1-0ubuntu7.4|21384|6217||libgit2-1.7 libssh2-1t64 rustc binutils gcc|Rust package manager
ccache|4.9.1-1|1579|592|u|libhiredis1.1.0|Compiler cache for fast recompilation of C/C++ code
certbot|2.9.0-1ubuntu0.1|131|89|u|python3-certbot|automatically configure HTTPS using Let's Encrypt
cgroup-tools|2.0.2-2build1|289|71|u|libcgroup2|control and monitor control groups (tools)
chrony|4.5-1ubuntu4.2|638|316||tzdata-legacy|Versatile implementation of the Network Time Protocol
cifs-utils|2:7.0-2ubuntu0.6|330|98||libtalloc2 libwbclient0|Common Internet File System utilities
clang|1:18.0-59~exp2|20|6|u|clang-18|C, C++ and Objective-C compiler (LLVM based), clang binary
clang-16|1:16.0.6-23ubuntu4|376|81|u|libclang-cpp16t64 libllvm16t64 libstdc++-13-dev libgcc-13-dev libobjc-13-dev libclang-common-16-dev llvm-16-linker-tools libclang1-16t64 libc6-dev binutils|
clang-18|1:18.1.3-1ubuntu1|375|80|u|libclang-cpp18 libllvm18 libstdc++-13-dev libgcc-13-dev libobjc-13-dev libclang-common-18-dev llvm-18-linker-tools libclang1-18 libc6-dev binutils|
cloud-guest-utils|0.33-1|67|20|b||cloud guest utilities
cloud-init|26.2-0ubuntu1~24.04.3|3219|635|b||initialization and customization tool for cloud instances
cloud-initramfs-copymods|0.49~24.04.1|25|4|b||
cloud-initramfs-dyn-netconf|0.49~24.04.1|28|6|b||
cmake|3.28.3-1build7|36493|11190||libjsoncpp25 librhash0 cmake-data|cross-platform, open-source make system
cmake-data|3.28.3-1build7|10984|2155|||
command-not-found|23.04.0|29|5|b||Suggest installation of packages in interactive bash sessions
conmon|2.1.10+ds1-1build2|165|35|u||
console-setup|1.226ubuntu1.1|436|111|b||
console-setup-linux|1.226ubuntu1.1|2202|1880|b||
containerd|2.2.1-0ubuntu1~24.04.4|100821|28152||runc|daemon to control runC
containernetworking-plugins|1.1.1+ds1-3ubuntu0.24.04.3|48164|7203|u||
coreutils|9.4-3ubuntu6.3|6944|1413|b||
cowsay|3.03+dfsg2-8|91|19|u||configurable talking cow
cpio|2.15+dfsg-1ubuntu2.1|328|83|b||GNU cpio -- a program to manage archives of files
cpp|4:13.2.0-7ubuntu1|37|22||cpp-13 cpp-x86-64-linux-gnu|
cpp-13|13.3.0-6ubuntu2~24.04.2|11|1||gcc-13-base cpp-13-x86-64-linux-gnu|
cpp-13-x86-64-linux-gnu|13.3.0-6ubuntu2~24.04.2|30807|10717||gcc-13-base libisl23 libmpc3|
cpp-x86-64-linux-gnu|4:13.2.0-7ubuntu1|20|5||cpp-13-x86-64-linux-gnu|
cpufrequtils|008-2build2|177|34|u|libcpufreq0|utilities to deal with the cpufreq Linux kernel feature
cron|3.0pl1-184ubuntu2|230|85|b||process scheduling daemon
cron-daemon-common|3.0pl1-184ubuntu2|50|14|b||
crun|1.14.1-1|1718|406|u|libyajl2|
cryptsetup|2:2.7.0-1ubuntu4.2|430|208|b||disk encryption support - startup scripts
cryptsetup-bin|2:2.7.0-1ubuntu4.2|604|211|b||
cryptsetup-initramfs|2:2.7.0-1ubuntu4.2|110|40|b||
curl|8.5.0-2ubuntu10.17|524|226|b||command line tool for transferring data with URL syntax
dash|0.5.12-6ubuntu5|187|90|b||
dbus|1.14.10-4ubuntu4.2|167|24|b||
dbus-bin|1.14.10-4ubuntu4.2|215|39|b||
dbus-daemon|1.14.10-4ubuntu4.2|369|118|b||
dbus-session-bus-common|1.14.10-4ubuntu4.2|109|81|b||
dbus-system-bus-common|1.14.10-4ubuntu4.2|120|82|b||
dbus-user-session|1.14.10-4ubuntu4.2|113|10|b||
dconf-gsettings-backend|0.40.0-4ubuntu0.1|74|22||dconf-service libdconf1|
dconf-service|0.40.0-4ubuntu0.1|97|28||libdconf1|
debconf|1.5.86ubuntu1|493|124|b||
debconf-i18n|1.5.86ubuntu1|794|205|b||
debconf-utils|1.5.86ubuntu1|96|49|u||debconf utilities
debianutils|5.17build1|224|90|b||
default-jdk|2:1.21-75+exp1|6|1||default-jre default-jdk-headless openjdk-21-jdk|Standard Java or Java compatible Development Kit
default-jdk-headless|2:1.21-75+exp1|6|1||default-jre-headless openjdk-21-jdk-headless|
default-jre|2:1.21-75+exp1|6|1||default-jre-headless openjdk-21-jre|Standard Java or Java compatible Runtime
default-jre-headless|2:1.21-75+exp1|12|3||openjdk-21-jre-headless java-common|
dhcpcd-base|1:10.0.6-1ubuntu3.2|514|215|b||
dialog|1.3-20240101-1|1231|303|u||Displays user-friendly dialog boxes from shell scripts
diffutils|1:3.10-1ubuntu0.1|452|177|b||
direnv|2.32.1-2ubuntu0.24.04.3|7024|2590|u||Utility to set directory specific environment variables
dirmngr|2.4.4-2ubuntu17.7|709|323|b||GNU privacy guard - network certificate management service
distro-info|1.7ubuntu0.1|79|20|b||
distro-info-data|2026.10.12-0ubuntu0.24.04.1|22|8|b||
dkms|3.0.11-1ubuntu13|191|52||gcc gcc-13 dpkg-dev make|Dynamic Kernel Module System (DKMS)
dmeventd|2:1.02.185-3ubuntu3.2|227|38|b||
dmidecode|3.5-3ubuntu0.2|228|73|b||SMBIOS/DMI table decoder
dmsetup|2:1.02.185-3ubuntu3.2|253|79|b||
dnsutils|1:9.18.39-0ubuntu0.24.04.9|35|4|ub||Transitional package for bind9-dnsutils
docker-buildx|0.30.1-0ubuntu1~24.04.1|69331|16802|u|docker.io|Docker CLI plugin for extended build capabilities with BuildKit
docker-compose|1.29.2-6ubuntu1|60|14|u|python3-compose|define and run multi-container Docker applications with YAML
docker-compose-v2|2.40.3+ds1-0ubuntu1~24.04.1|64997|14789|u||tool for running multi-container applications on Docker
docker.io|29.1.3-0ubuntu3~24.04.2|134107|35559|u|containerd|Linux container runtime
dos2unix|7.5.1-1|1824|501|u||convert text file line endings between CRLF and LF
dosfstools|4.2-1.1build1|232|86|b||utilities for making and checking MS-DOS FAT filesystems
dpkg|1.22.6ubuntu6.7|6238|1282|b||
dpkg-dev|1.22.6ubuntu6.7|1721|1074||libdpkg-perl make binutils lto-disabled-list|
dracut-install|060+5-1ubuntu3.4|87|33|b||
e2fsprogs|1.47.0-2.4~exp1ubuntu4.1|1504|601|b||ext2/ext3/ext4 file system utilities
eatmydata|131-1ubuntu1|21|6|b||
ed|1.20.1-1|108|56|b||
eject|2.39.3-9ubuntu6.7|98|26|b||ejects CDs and operates CD-Changers under Linux
emacs-bin-common|1:29.3+1-1ubuntu2|354|104|u|emacs-common|
emacs-common|1:29.3+1-1ubuntu2|78150|16102|u|emacs-el emacsen-common dconf-gsettings-backend|
emacs-el|1:29.3+1-1ubuntu2|19047|18662|u|emacs-common|
emacs-nox|1:29.3+1-1ubuntu2|39677|7692|u|emacs-bin-common emacs-common libasound2t64 libgccjit0 liblcms2-2 libtree-sitter0|GNU Emacs editor (without GUI support)
emacsen-common|3.0.5|55|12|||
entr|5.5-1|52|23|u||Run arbitrary commands when files change
environment-modules|5.4.0-1|1412|331|u||Modular system for handling environment variables
eslint|6.4.0~dfsg+~6.1.9-11build3|2946|354|u|node-ajv node-concat-stream node-debug node-doctrine node-eslint-visitor-keys node-eslint-scope node-espree node-esquery node-estraverse node-eslint-utils node-esutils node-file-entry-cache node-functional-red-black-tree node-glob-parent node-globals node-resolve-from node-imurmurhash node-ignore node-is-glob node-json-stable-stringify node-levn node-lodash node-memfs node-mkdirp node-optionator node-progress node-regenerate-unicode-properties node-regexpp node-semver node-strip-json-comments node-json-schema node-v8-compile-cache nodejs|
ethtool|1:6.7-1build1|734|229|b||display or change Ethernet device settings
expect|5.45.4-3|288|137|u|tcl-expect|Automates interactive applications
fail2ban|1.0.2-3ubuntu0.1|2090|409|u|python3-pyasyncore|ban hosts that cause multiple authentication errors
fd-find|9.0.0-1|3382|1356|u||Simple, fast and user-friendly alternative to find
fdisk|2.39.3-9ubuntu6.7|393|121|b||
ffmpeg|7:6.1.1-3ubuntu5|2468|1879|u|libavcodec60 libavdevice60 libavfilter9 libavformat60 libavutil58 libpostproc57 libsdl2-2.0-0 libswresample4 libswscale7|Tools for transcoding, streaming and playing of multimedia files
figlet|2.2.5-3|734|133|u||Make large character ASCII banners out of ordinary text
file|1:5.45-3build1|63|22|b||Recognize the type of data in a file using "magic" numbers
finalrd|9build1|30|7|b||
findutils|4.9.0-5build1|552|298|b||
fio|3.36-1ubuntu0.1|2197|590|u|libgfapi0 libnbd0 libpmem1 librados2 librbd1 librdmacm1t64|flexible I/O tester
fish|3.7.0-1|3443|1306|u|fish-common libpcre2-32-0|friendly interactive shell
fish-common|3.7.0-1|12321|2261|u||
flex|2.6.4-8.2build1|932|301||m4|fast lexical analyzer generator
fontconfig|2.15.0-1.1ubuntu2|468|180||libfontconfig1 libfreetype6 fontconfig-config|
fontconfig-config|2.15.0-1.1ubuntu2|239|37||fonts-dejavu-core|
fonts-dejavu-core|2.37-8|2292|835||fonts-dejavu-mono|
fonts-dejavu-mono|2.37-8|1281|502|||
fonts-lmodern|2.005-1|10756|4799|u||
fonts-lyx|2.4.0~RC3-1build4|346|171|u||TrueType versions of some TeX fonts used by LyX
fonts-mathjax|2.7.9+dfsg-1|4415|2208|||
fonts-ubuntu-console|0.869+git20240321-0ubuntu1|58|19|b||
fonts-urw-base35|20200910-8|15560|10968||xfonts-utils|
freeipmi-common|1.6.13-3ubuntu0.2|362|182|||
friendly-recovery|0.2.42|45|9|b||
ftp|20230507-2build3|24|5|b||dummy transitional package for tnftp
fuse|2.9.9-8.1build1|104|28|u|libfuse2t64|
fuse3|3.14.0-5build1|94|25|b||
fwupd|2.0.20-1ubuntu2~24.04.2|12767|6136|b||
fwupd-signed|1.52+1.4-1|76|30|b||
fzf|0.44.1-1ubuntu0.3|3738|1334|u||general-purpose command-line fuzzy finder
g++|4:13.2.0-7ubuntu1|13|1||cpp cpp-x86-64-linux-gnu gcc g++-13 g++-x86-64-linux-gnu gcc-13|GNU C++ compiler
g++-13|13.3.0-6ubuntu2~24.04.2|29|16||g++-13-x86-64-linux-gnu gcc-13-base gcc-13|
g++-13-x86-64-linux-gnu|13.3.0-6ubuntu2~24.04.2|33545|12159||gcc-13-base gcc-13-x86-64-linux-gnu libstdc++-13-dev libisl23 libmpc3|
g++-x86-64-linux-gnu|4:13.2.0-7ubuntu1|11|1||cpp-x86-64-linux-gnu gcc-x86-64-linux-gnu g++-13-x86-64-linux-gnu|
gawk|1:5.2.1-2ubuntu0.1|1736|463|b||GNU awk, a pattern scanning and processing language
gcc|4:13.2.0-7ubuntu1|37|5||cpp cpp-x86-64-linux-gnu gcc-13 gcc-x86-64-linux-gnu|GNU C compiler
gcc-13|13.3.0-6ubuntu2~24.04.2|553|494||gcc-13-x86-64-linux-gnu gcc-13-base cpp-13 binutils|
gcc-13-base|13.3.0-6ubuntu2~24.04.2|113|52|||
gcc-13-x86-64-linux-gnu|13.3.0-6ubuntu2~24.04.2|61333|21093||cpp-13-x86-64-linux-gnu gcc-13-base libcc1-0 binutils-x86-64-linux-gnu libgcc-13-dev libisl23 libmpc3|
gcc-14-base|14.2.0-4ubuntu2~24.04.2|113|51|b||
gcc-x86-64-linux-gnu|4:13.2.0-7ubuntu1|25|1||cpp-x86-64-linux-gnu gcc-13-x86-64-linux-gnu|
gdal-data|3.8.4+dfsg-3ubuntu3|2753|262|u||Geospatial Data Abstraction Library - Data files
gdal-plugins|3.8.4+dfsg-3ubuntu3|377|25|u||Geospatial Data Abstraction Library - Plugins
gdb|15.1-1ubuntu1~24.04.1|10290|4083||libbabeltrace1 libdebuginfod1t64 libipt2 libsource-highlight4t64|GNU Debugger
gdisk|1.0.10-1build1|784|253|b||GPT fdisk text-mode partitioning tool
genders|1.22-1build8|103|31|u|libgenders0|
gettext-base|0.21-14ubuntu2|268|38|b||
gfortran|4:13.2.0-7ubuntu1|13|1||cpp cpp-x86-64-linux-gnu gcc gfortran-13 gfortran-x86-64-linux-gnu|GNU Fortran 95 compiler
gfortran-13|13.3.0-6ubuntu2~24.04.2|26|14||gfortran-13-x86-64-linux-gnu gcc-13-base gcc-13|
gfortran-13-x86-64-linux-gnu|13.3.0-6ubuntu2~24.04.2|32453|11403||gcc-13-base gcc-13-x86-64-linux-gnu libgfortran-13-dev libc6-dev libisl23 libmpc3|
gfortran-x86-64-linux-gnu|4:13.2.0-7ubuntu1|11|1||cpp-x86-64-linux-gnu gcc-x86-64-linux-gnu gfortran-13-x86-64-linux-gnu|
ghostscript|10.02.1~dfsg1-0ubuntu7.10|183|43||libgs10|interpreter for the PostScript language and for PDF
gir1.2-girepository-2.0|1.80.1-1|102|25|b||
gir1.2-glib-2.0|2.80.0-6ubuntu3.10|766|183|b||
gir1.2-packagekitglib-1.0|1.2.8-2ubuntu1.5|112|26|b||
git|1:2.43.0-1ubuntu7.5|21708|3687|b||fast, scalable, distributed revision control system
git-lfs|3.4.1-1ubuntu0.5|11417|3913|u||Git Large File Support
git-man|1:2.43.0-1ubuntu7.5|2164|1101|b||
glances|3.4.0.3+dfsg-1|1585|294|u|python3-defusedxml python3-psutil python3-ujson|Curses-based monitoring tool
gnupg|2.4.4-2ubuntu17.7|509|359|b||GNU privacy guard - a free PGP replacement
gnupg-l10n|2.4.4-2ubuntu17.7|400|67|b||
gnupg-utils|2.4.4-2ubuntu17.7|343|109|b||
golang-1.22-go|1.22.2-2ubuntu0.5|100338|25951||golang-1.22-src|
golang-1.22-src|1.22.2-2ubuntu0.5|121900|19734|||
golang-github-containers-common|0.57.4+ds1-2ubuntu0.2|97|40|u|containernetworking-plugins golang-github-containers-image|
golang-github-containers-image|5.29.2-2|57|33|u||
golang-go|2:1.22~2build1|69|44||golang-1.22-go golang-src|Go programming language compiler, linker, compiled stdlib
golang-src|2:1.22~2build1|13|5||golang-1.22-src|
google-perftools|2.15-3build1|889|273|u|libgoogle-perftools4t64|command line utilities to analyze the performance of C++ programs
gosu|1.17-1ubuntu0.24.04.3|2441|921|u||Simple Go-based setuid+setgid+setgroups+exec
gpg|2.4.4-2ubuntu17.7|1206|565|b||
gpg-agent|2.4.4-2ubuntu17.7|627|227|b||GNU privacy guard - cryptographic agent
gpg-wks-client|2.4.4-2ubuntu17.7|176|71|b||
gpgconf|2.4.4-2ubuntu17.7|257|104|b||
gpgsm|2.4.4-2ubuntu17.7|545|232|b||
gpgv|2.4.4-2ubuntu17.7|337|158|b||
graphviz|2.42.2-9ubuntu0.1|2414|642|u|libann0 libcdt5 libcgraph6 libgd3 libgts-0.7-5t64 libgvc6 libgvpr2 liblab-gamut1 libxaw7 libxmu6 libxt6t64|rich set of graph drawing tools
grep|3.11-4build1|344|162|b||
groff-base|1.23.0-3build2|3721|1020|b||
gtk-update-icon-cache|3.24.41-4ubuntu1.3|131|52||libgdk-pixbuf-2.0-0|
gyp|0.1+20220404git9ecf45e-2|1168|238|u||
gzip|1.12-1ubuntu3.2|244|99|b||GNU compression utilities
handlebars|3:4.7.7+~4.1.0-1|1006|211|u|node-neo-async node-optimist node-source-map node-wordwrap nodejs|
haproxy|2.8.30-0ubuntu0.24.04.2|4633|2088||liblua5.4-0|fast and reliable load balancing reverse proxy
hashcat|6.2.6+ds1-1build2|81152|9523|u|hashcat-data pocl-opencl-icd libminizip1t64|World's fastest and most advanced password recovery utility
hashcat-data|6.2.6+ds1-1build2|28935|2425|u||
haveged|1.9.14-1ubuntu2|91|33|u|libhavege2|Linux entropy source using the HAVEGE algorithm
hdf5-helpers|1.10.10+repack-3.1ubuntu4|78|16|u||
hdparm|9.65+ds-1build1|236|98|b||tune hard disk parameters for high performance
hicolor-icon-theme|0.17-2|440|10|||
hostname|3.23+nmu2ubuntu2|46|11|b||
htop|3.3.0-4build1|424|171|b||interactive processes viewer
humanity-icon-theme|0.6.16|20660|1282||adwaita-icon-theme hicolor-icon-theme|
hwdata|0.379-1|77|29|||
hwloc|2.10.0-1build1|792|242|u|libcairo2 libhwloc15|Hierarchical view of the machine - utilities
hwloc-nox|2.10.0-1build1|644|221|u|libhwloc15|
hyperfine|1.18.0-2build1|1314|527|u||Command-line benchmarking tool
ibverbs-providers|50.0-2ubuntu0.2|1268|381|b||User space provider drivers for libibverbs
ibverbs-utils|50.0-2ubuntu0.2|273|58|u||Examples for the libibverbs library
icu-devtools|74.2-1ubuntu3.3|709|212|||
idle|3.12.3-0ubuntu2.1|19|3|u|python3-tk idle-python3.12|
idle-python3.12|3.12.3-1ubuntu0.19|1901|428|u|python3-tk libjs-mathjax|
ieee-data|20220827.1|13386|2113|||
iftop|1.0~pre4-9build2|85|34|u||displays bandwidth usage information on an network interface
imagemagick|8:6.9.12.98+dfsg1-5.2build2|74|14|u|imagemagick-6.q16|image manipulation programs -- binaries
imagemagick-6-common|8:6.9.12.98+dfsg1-5.2build2|481|69|u||
imagemagick-6.q16|8:6.9.12.98+dfsg1-5.2build2|566|254|u|libmagickcore-6.q16-7t64 libmagickwand-6.q16-7t64 hicolor-icon-theme|
inetutils-telnet|2:2.5-3ubuntu4.2|241|99|b||
infiniband-diags|50.0-2ubuntu0.2|896|239|u|libibnetdisc5t64 libibmad5 libibumad3|InfiniBand diagnostic programs
info|7.1-3build2|436|142|b||Standalone GNU Info documentation browser
init|1.66ubuntu1|17|6|b||
init-system-helpers|1.66ubuntu1|130|39|b||
initramfs-tools|0.142ubuntu25.8|68|9|b||
initramfs-tools-bin|0.142ubuntu25.8|56|22|b||
initramfs-tools-core|0.142ubuntu25.8|207|50|b||
inotify-tools|3.22.6.0-4|159|32|u|libinotifytools0|command-line programs providing a simple interface to inotify
install-info|7.1-3build2|212|62|b||Manage installed documentation in info format
inxi|3.3.34-1-1|1617|352|u||full featured system information script
iotop|0.6-42-ga14256a-0.2build1|108|24|||simple top-like I/O monitor
iperf3|3.16-1build2|87|19|u|libiperf0|Internet Protocol bandwidth measuring tool
ipmitool|1.8.19-7ubuntu0.24.04.3|5822|2030|u|libfreeipmi17|utility for IPMI control with kernel driver or LAN interface (daemon)
iproute2|6.1.0-1ubuntu6.4|3033|1120|b||networking and traffic control tools
ipset|7.19-1ubuntu2|127|33||libipset13|administration tool for kernel IP sets
iptables|1.8.10-3ubuntu2|2420|381|b||administration tools for packet filtering and NAT
iptables-persistent|1.0.20|47|7|u|netfilter-persistent|boot-time loader for netfilter rules, iptables plugin
iputils-ping|3:20240117-1ubuntu0.1|121|45|b||Tools to test the reachability of network hosts
iputils-tracepath|3:20240117-1ubuntu0.1|43|13|b||
ipxe-qemu|1.21.1+git-20220113.fbbdc3926-0ubuntu2|4862|1565|||
irqbalance|1.9.3-2ubuntu5|137|48|||Daemon to balance interrupts for SMP systems
iso-codes|4.16.0-1|20418|3492|b||
java-common|0.75+exp1|28|7|||
jnettop|0.13.0-1.2build2|111|37|u||View hosts/ports taking up the most network traffic
john|1.9.0-2build1|444|210||john-data libgomp1|active password cracking tool
john-data|1.9.0-2build1|19705|9141|||
jq|1.7.1-3ubuntu0.24.04.4|113|66|b||lightweight and flexible command-line JSON processor
kbd|2.6.4-2ubuntu2|1300|241|b||
keyboard-configuration|1.226ubuntu1.1|804|212|b||
keyboxd|2.4.4-2ubuntu17.7|206|78|b||
keyutils|1.6.3-3build1|169|57|||
klibc-utils|2.0.13-4ubuntu0.2|479|100|b||
kmod|31+20240202-2ubuntu7.2|253|102|b||tools for managing Linux kernel modules
kpartx|0.9.4-5ubuntu8.2|77|32|b||
krb5-locales|1.20.1-6ubuntu2.13|104|17|b||
landscape-common|26.02.2-0ubuntu1~24.04.1|405|95|b||
less|590-2ubuntu2.1|309|142|b||pager program similar to more
libacl1|2.3.2-1build1.1|74|17|b||
libaec-dev|1.1.2-1build1|67|20|u|libaec0 libsz2|
libaec0|1.1.2-1build1|57|23|u||
libaio-dev|0.3.113-6build1.1|76|21|||Linux kernel AIO access library - development files
libaio1t64|0.3.113-6build1.1|37|7|b||
libamd-comgr2|6.0+git20231212.4510c28+dfsg-3build2|60697|14405|u|libllvm17t64|
libamdhip64-5|5.7.1-3|23465|9621|u|libamd-comgr2 libhsa-runtime64-1|
libann0|1.1.2+doc-9build1|73|25|u||
libaom3|3.8.2-2ubuntu0.2|5350|1942|||
libapparmor1|4.0.1really4.0.1-0ubuntu0.24.04.9|120|51|b||
libappstream5|1.0.2-1build6|738|238|b||
libapr1t64|1.7.2-3.1ubuntu0.1|283|108|||
libaprutil1-dbd-sqlite3|1.6.3-1.1ubuntu7.1|47|11||libaprutil1t64|
libaprutil1-ldap|1.6.3-1.1ubuntu7.1|39|9||libaprutil1t64|
libaprutil1t64|1.6.3-1.1ubuntu7.1|278|93||libapr1t64|
libapt-pkg-perl|0.1.40build7|216|68|||
libapt-pkg6.0t64|2.8.4ubuntu0.1|3250|985|b||
libarchive13t64|3.7.2-2ubuntu0.10|905|384|b||
libargon2-1|0~20190702+dfsg-4build1|56|21|b||
libaria2-0|1.37.0+debian-1build3|3403|1105|u|libcares2 libssh2-1t64|
libarmadillo12|1:12.6.7+dfsg-1build2|743|106|u|libarpack2t64 libblas3 liblapack3 libsuperlu6|streamlined C++ linear algebra library
libarpack2t64|3.9.1-1.1build2|312|106|u|libblas3 libgfortran5 liblapack3|Fortran77 subroutines to solve large scale eigenvalue problems
libasan8|14.2.0-4ubuntu2~24.04.2|10791|3027|||
libasound2-data|1.2.11-1ubuntu0.6|197|22|||
libasound2t64|1.2.11-1ubuntu0.6|1175|397||libasound2-data|
libass9|1:0.17.1-2build1|241|104|u|libfontconfig1 libfreetype6 libharfbuzz0b libunibreak5|
libassuan0|2.5.6-1build1|100|37|b||
libasyncns0|0.8-6build4|42|11|||
libatasmart4|0.19-5build3|80|24|b||
libatk-bridge2.0-0t64|2.52.0-1build1|276|66||libatk1.0-0t64 libatspi2.0-0t64|
libatk1.0-0t64|2.52.0-1build1|210|55||at-spi2-common|
libatlas-base-dev|3.10.3-13ubuntu1|23825|3827|u|libatlas3-base|Automatically Tuned Linear Algebra Software, generic static
libatlas3-base|3.10.3-13ubuntu1|11752|3544|u|libgfortran5|
libatm1t64|1:2.5.1-5.1build1|113|23|b||
libatomic1|14.2.0-4ubuntu2~24.04.2|49|10|||
libatspi2.0-0t64|2.52.0-1build1|262|81||libxi6|
libattr1|1:2.5.2-1ubuntu0.1|61|12|b||
libaudit-common|1:3.1.2-2.1ubuntu0.1|18|6|b||
libaudit1|1:3.1.2-2.1ubuntu0.1|152|47|b||
libauparse0t64|1:3.1.2-2.1ubuntu0.1|164|59|||
libavahi-client3|0.8-13ubuntu6.3|116|27||libavahi-common3|
libavahi-common-data|0.8-13ubuntu6.3|96|30|||
libavahi-common3|0.8-13ubuntu6.3|97|23||libavahi-common-data|
libavc1394-0|0.5.4-5build3|61|15||libraw1394-11|
libavcodec60|7:6.1.1-3ubuntu5|16237|5851|u|libaom3 libavutil58 libcairo2 libcodec2-1.2 libdav1d7 libgsm1 libjxl0.7 libmp3lame0 libopenjp2-7 libopus0 librav1e0 librsvg2-2 libshine3 libsnappy1v5 libspeex1 libsvtav1enc1d1 libswresample4 libtheora0 libtwolame0 libva2 libvorbis0a libvorbisenc2 libvpl2 libvpx9 libwebp7 libwebpmux3 libx264-164 libx265-199 libxvidcore4 libzvbi0t64|
libavdevice60|7:6.1.1-3ubuntu5|270|82|u|libasound2t64 libavc1394-0 libavcodec60 libavfilter9 libavformat60 libavutil58 libcaca0 libcdio-cdda2t64 libcdio-paranoia2t64 libdc1394-25 libgl1 libiec61883-0 libjack-jackd2-0 libopenal1 libpulse0 libraw1394-11 libsdl2-2.0-0 libxcb-shape0 libxcb-shm0 libxcb-xfixes0 libxv1|
libavfilter9|7:6.1.1-3ubuntu5|13300|4235|u|libass9 libavcodec60 libavformat60 libavutil58 libbs2b0 libflite1 libfontconfig1 libfreetype6 libharfbuzz0b liblilv-0-0 libmysofa1 libplacebo338 libpocketsphinx3 libpostproc57 librubberband2 libsphinxbase3t64 libswresample4 libswscale7 libva2 libvidstab1.1 libvpl2 libzimg2 libzmq5 ocl-icd-libopencl1|
libavformat60|7:6.1.1-3ubuntu5|2848|1153|u|libavcodec60 libavutil58 libbluray2 libchromaprint1 libgme0 libopenmpt0t64 librabbitmq4 librist4 libsrt1.5-gnutls libssh-gcrypt-4 libzmq5|
libavutil58|7:6.1.1-3ubuntu5|1152|401|u|libva-drm2 libva-x11-2 libva2 libvdpau1 libvpl2 ocl-icd-libopencl1|
libb64-0d|1.2-5|33|9|u||
libbabeltrace1|1.5.11-3build3|508|164|||
libbinutils|2.42-4ubuntu2.12|2350|578||libsframe1 binutils-common|
libblas-dev|3.12.0-3build1.1|1067|170||libblas3|Basic Linear Algebra Subroutines 3, static library
libblas3|3.12.0-3build1.1|689|238|||
libblkid1|2.39.3-9ubuntu6.7|290|125|b||
libblockdev-crypto3|3.1.1-1ubuntu0.1|81|21|b||
libblockdev-fs3|3.1.1-1ubuntu0.1|128|35|b||
libblockdev-loop3|3.1.1-1ubuntu0.1|39|7|b||
libblockdev-mdraid3|3.1.1-1ubuntu0.1|55|13|b||
libblockdev-nvme3|3.1.1-1ubuntu0.1|69|18|b||
libblockdev-part3|3.1.1-1ubuntu0.1|64|15|b||
libblockdev-swap3|3.1.1-1ubuntu0.1|44|8|b||
libblockdev-utils3|3.1.1-1ubuntu0.1|65|19|b||
libblockdev3|3.1.1-1ubuntu0.1|263|47|b||
libblosc1|1.21.5+ds-1build1|97|37|u|libsnappy1v5|high performance meta-compressor optimized for binary data
libbluray2|1:1.3.4-1build1|387|159|u|libfontconfig1 libfreetype6 libudfread0|
libboost-all-dev|1.83.0.1ubuntu2|10|2|u|libboost-dev libboost-tools-dev libboost-atomic-dev libboost-chrono-dev libboost-container-dev libboost-context-dev libboost-coroutine-dev libboost-date-time-dev libboost-exception-dev libboost-fiber-dev libboost-filesystem-dev libboost-graph-dev libboost-graph-parallel-dev libboost-iostreams-dev libboost-json-dev libboost-locale-dev libboost-log-dev libboost-math-dev libboost-mpi-dev libboost-mpi-python-dev libboost-numpy-dev libboost-program-options-dev libboost-python-dev libboost-random-dev libboost-regex-dev libboost-serialization-dev libboost-stacktrace-dev libboost-system-dev libboost-test-dev libboost-thread-dev libboost-timer-dev libboost-type-erasure-dev libboost-url-dev libboost-wave-dev libboost-nowide-dev|Boost C++ Libraries development files (ALL) (default version)
libboost-atomic-dev|1.83.0.1ubuntu2|10|4|u|libboost-atomic1.83-dev|
libboost-atomic1.83-dev|1.83.0-2.1ubuntu3.3|2167|235||libboost1.83-dev libboost-atomic1.83.0|
libboost-atomic1.83.0|1.83.0-2.1ubuntu3.3|2163|240|||
libboost-chrono-dev|1.83.0.1ubuntu2|10|5|u|libboost-chrono1.83-dev|
libboost-chrono1.83-dev|1.83.0-2.1ubuntu3.3|2306|246||libboost1.83-dev libboost-chrono1.83.0t64|
libboost-chrono1.83.0t64|1.83.0-2.1ubuntu3.3|2179|245|||
libboost-container-dev|1.83.0.1ubuntu2|10|5|u|libboost-container1.83-dev|
libboost-container1.83-dev|1.83.0-2.1ubuntu3.3|2311|267|u|libboost1.83-dev libboost-container1.83.0|
libboost-container1.83.0|1.83.0-2.1ubuntu3.3|2207|261|u||
libboost-context-dev|1.83.0.1ubuntu2|10|4|u|libboost-context1.83-dev|
libboost-context1.83-dev|1.83.0-2.1ubuntu3.3|2160|232|u|libboost1.83-dev libboost-thread1.83-dev libboost-context1.83.0|
libboost-context1.83.0|1.83.0-2.1ubuntu3.3|2158|237|||
libboost-coroutine-dev|1.83.0.1ubuntu2|10|4|u|libboost-coroutine1.83-dev|
libboost-coroutine1.83-dev|1.83.0-2.1ubuntu3.3|2185|237|u|libboost1.83-dev libboost-context1.83-dev libboost-coroutine1.83.0|
libboost-coroutine1.83.0|1.83.0-2.1ubuntu3.3|2163|234|u|libboost-context1.83.0|
libboost-date-time-dev|1.83.0.1ubuntu2|10|4|u|libboost-date-time1.83-dev|
libboost-date-time1.83-dev|1.83.0-2.1ubuntu3.3|2164|239||libboost1.83-dev libboost-date-time1.83.0 libboost-serialization1.83-dev|
libboost-date-time1.83.0|1.83.0-2.1ubuntu3.3|2158|236|||
libboost-dev|1.83.0.1ubuntu2|10|4||libboost1.83-dev|
libboost-exception-dev|1.83.0.1ubuntu2|10|4|u|libboost-exception1.83-dev|
libboost-exception1.83-dev|1.83.0-2.1ubuntu3.3|2146|229|u|libboost1.83-dev|
libboost-fiber-dev|1.83.0.1ubuntu2|10|4|u|libboost-fiber1.83-dev|
libboost-fiber1.83-dev|1.83.0-2.1ubuntu3.3|2396|268|u|libboost1.83-dev libboost-context1.83-dev libboost-filesystem1.83-dev libboost-fiber1.83.0|
libboost-fiber1.83.0|1.83.0-2.1ubuntu3.3|2219|254|u|libboost-context1.83.0|
libboost-filesystem-dev|1.83.0.1ubuntu2|10|4|u|libboost-filesystem1.83-dev|
libboost-filesystem1.83-dev|1.83.0-2.1ubuntu3.3|2565|301|u|libboost1.83-dev libboost-atomic1.83-dev libboost-filesystem1.83.0 libboost-system1.83-dev|
libboost-filesystem1.83.0|1.83.0-2.1ubuntu3.3|2279|284|||
libboost-graph-dev|1.83.0.1ubuntu2|10|4|u|libboost-graph1.83-dev|
libboost-graph-parallel-dev|1.83.0.1ubuntu2|10|4|u|libboost-graph-parallel1.83-dev|
libboost-graph-parallel1.83-dev|1.83.0-2.1ubuntu3.3|2542|288|u|libboost1.83-dev libboost-graph-parallel1.83.0 libboost-serialization1.83-dev libboost-test1.83-dev|
libboost-graph-parallel1.83.0|1.83.0-2.1ubuntu3.3|2291|278|u|libboost-mpi1.83.0 libboost-serialization1.83.0 libopenmpi3t64|
libboost-graph1.83-dev|1.83.0-2.1ubuntu3.3|3117|399|u|libboost1.83-dev libboost-graph1.83.0 libboost-regex1.83-dev libboost-serialization1.83-dev libboost-test1.83-dev|
libboost-graph1.83.0|1.83.0-2.1ubuntu3.3|2475|361|u||
libboost-iostreams-dev|1.83.0.1ubuntu2|10|4|u|libboost-iostreams1.83-dev|
libboost-iostreams1.83-dev|1.83.0-2.1ubuntu3.3|2431|264|u|libboost1.83-dev libboost-regex1.83-dev libboost-iostreams1.83.0|
libboost-iostreams1.83.0|1.83.0-2.1ubuntu3.3|2235|260|||
libboost-json-dev|1.83.0.1ubuntu2|10|4|u|libboost-json1.83-dev|
libboost-json1.83-dev|1.83.0-2.1ubuntu3.3|2904|380|u|libboost1.83-dev libboost-container1.83-dev libboost-json1.83.0 libboost-system1.83-dev|
libboost-json1.83.0|1.83.0-2.1ubuntu3.3|2479|365|u||
libboost-locale-dev|1.83.0.1ubuntu2|10|4|u|libboost-locale1.83-dev|
libboost-locale1.83-dev|1.83.0-2.1ubuntu3.3|4909|582|u|libboost1.83-dev libboost-thread1.83-dev libboost-locale1.83.0|
libboost-locale1.83.0|1.83.0-2.1ubuntu3.3|2739|413||libboost-thread1.83.0|
libboost-log-dev|1.83.0.1ubuntu2|10|4|u|libboost-log1.83-dev|
libboost-log1.83-dev|1.83.0-2.1ubuntu3.3|8197|937|u|libboost-log1.83.0 libboost1.83-dev libboost-atomic1.83-dev libboost-date-time1.83-dev libboost-filesystem1.83-dev libboost-system1.83-dev libboost-regex1.83-dev libboost-thread1.83-dev|
libboost-log1.83.0|1.83.0-2.1ubuntu3.3|3678|679|u|libboost-filesystem1.83.0 libboost-thread1.83.0|
libboost-math-dev|1.83.0.1ubuntu2|10|4|u|libboost-math1.83-dev|
libboost-math1.83-dev|1.83.0-2.1ubuntu3.3|5529|586|u|libboost1.83-dev libboost-math1.83.0|
libboost-math1.83.0|1.83.0-2.1ubuntu3.3|2822|440|u||
libboost-mpi-dev|1.83.0.1ubuntu2|10|4|u|libboost-mpi1.83-dev|
libboost-mpi-python-dev|1.83.0.1ubuntu2|10|4|u|libboost-mpi-python1.83-dev|
libboost-mpi-python1.83-dev|1.83.0-2.1ubuntu3.3|2182|237|u|libboost-mpi1.83-dev libboost-mpi-python1.83.0|
libboost-mpi-python1.83.0|1.83.0-2.1ubuntu3.3|2579|362|u|libboost-mpi1.83.0 libboost-python1.83.0 libboost-serialization1.83.0 libopenmpi3t64 mpi-default-bin|
libboost-mpi1.83-dev|1.83.0-2.1ubuntu3.3|2731|296|u|libboost1.83-dev libboost-serialization1.83-dev libboost-mpi1.83.0 mpi-default-dev|
libboost-mpi1.83.0|1.83.0-2.1ubuntu3.3|2291|271|u|libboost-serialization1.83.0 libopenmpi3t64|
libboost-nowide-dev|1.83.0.1ubuntu2|10|4|u|libboost-nowide1.83-dev|
libboost-nowide1.83-dev|1.83.0-2.1ubuntu3.3|2174|236|u|libboost-nowide1.83.0|
libboost-nowide1.83.0|1.83.0-2.1ubuntu3.3|2167|241|u||
libboost-numpy-dev|1.83.0.1ubuntu2|10|4|u|libboost-numpy1.83-dev|
libboost-numpy1.83-dev|1.83.0-2.1ubuntu3.3|2260|247|u|libboost-numpy1.83.0|
libboost-numpy1.83.0|1.83.0-2.1ubuntu3.3|2195|242|u|libboost-python1.83.0|
libboost-program-options-dev|1.83.0.1ubuntu2|10|4||libboost-program-options1.83-dev|
libboost-program-options1.83-dev|1.83.0-2.1ubuntu3.3|3291|388||libboost1.83-dev libboost-program-options1.83.0|
libboost-program-options1.83.0|1.83.0-2.1ubuntu3.3|2403|321|||
libboost-python-dev|1.83.0.1ubuntu2|10|4|u|libboost-python1.83-dev|
libboost-python1.83-dev|1.83.0-2.1ubuntu3.3|2815|337|u|libboost1.83-dev libboost-python1.83.0 libpython3-dev python3-dev|
libboost-python1.83.0|1.83.0-2.1ubuntu3.3|2382|312|||
libboost-random-dev|1.83.0.1ubuntu2|10|4|u|libboost-random1.83-dev|
libboost-random1.83-dev|1.83.0-2.1ubuntu3.3|2207|241|u|libboost1.83-dev libboost-system1.83-dev libboost-random1.83.0|
libboost-random1.83.0|1.83.0-2.1ubuntu3.3|2175|243|u||
libboost-regex-dev|1.83.0.1ubuntu2|10|4||libboost-regex1.83-dev|
libboost-regex1.83-dev|1.83.0-2.1ubuntu3.3|2874|355||libboost1.83-dev libboost-regex1.83.0 libicu-dev|
libboost-regex1.83.0|1.83.0-2.1ubuntu3.3|2467|340|||
libboost-serialization-dev|1.83.0.1ubuntu2|10|4|u|libboost-serialization1.83-dev|
libboost-serialization1.83-dev|1.83.0-2.1ubuntu3.3|4146|387||libboost1.83-dev libboost-serialization1.83.0|
libboost-serialization1.83.0|1.83.0-2.1ubuntu3.3|2586|342|||
libboost-stacktrace-dev|1.83.0.1ubuntu2|10|4|u|libboost-stacktrace1.83-dev|
libboost-stacktrace1.83-dev|1.83.0-2.1ubuntu3.3|2254|246|u|libboost1.83-dev libboost-stacktrace1.83.0|
libboost-stacktrace1.83.0|1.83.0-2.1ubuntu3.3|2307|290|u||
libboost-system-dev|1.83.0.1ubuntu2|10|4|u|libboost-system1.83-dev|
libboost-system1.83-dev|1.83.0-2.1ubuntu3.3|2155|231||libboost1.83-dev libboost-system1.83.0|
libboost-system1.83.0|1.83.0-2.1ubuntu3.3|2158|236|||
libboost-test-dev|1.83.0.1ubuntu2|10|4|u|libboost-test1.83-dev|
libboost-test1.83-dev|1.83.0-2.1ubuntu3.3|6804|566|u|libboost1.83-dev libboost-test1.83.0|
libboost-test1.83.0|1.83.0-2.1ubuntu3.3|2798|454|u||
libboost-thread-dev|1.83.0.1ubuntu2|10|4||libboost-thread1.83-dev|
libboost-thread1.83-dev|1.83.0-2.1ubuntu3.3|2486|282||libboost1.83-dev libboost-atomic1.83-dev libboost-chrono1.83-dev libboost-date-time1.83-dev libboost-system1.83-dev libboost-thread1.83.0|
libboost-thread1.83.0|1.83.0-2.1ubuntu3.3|2271|276|||
libboost-timer-dev|1.83.0.1ubuntu2|10|4|u|libboost-timer1.83-dev|
libboost-timer1.83-dev|1.83.0-2.1ubuntu3.3|2176|237|u|libboost1.83-dev libboost-chrono1.83-dev libboost-timer1.83.0|
libboost-timer1.83.0|1.83.0-2.1ubuntu3.3|2167|241|u||
libboost-tools-dev|1.83.0.1ubuntu2|10|4|u|libboost1.83-tools-dev|
libboost-type-erasure-dev|1.83.0.1ubuntu2|10|4|u|libboost-type-erasure1.83-dev|
libboost-type-erasure1.83-dev|1.83.0-2.1ubuntu3.3|2264|250|u|libboost1.83-dev libboost-system1.83-dev libboost-thread1.83-dev libboost-type-erasure1.83.0|
libboost-type-erasure1.83.0|1.83.0-2.1ubuntu3.3|2203|246|u|libboost-thread1.83.0|
libboost-url-dev|1.83.0.1ubuntu2|10|4|u|libboost-url1.83-dev|
libboost-url1.83-dev|1.83.0-2.1ubuntu3.3|4494|444|u|libboost1.83-dev libboost-system1.83-dev libboost-url1.83.0|
libboost-url1.83.0|1.83.0-2.1ubuntu3.3|2467|344|||
libboost-wave-dev|1.83.0.1ubuntu2|10|4|u|libboost-wave1.83-dev|
libboost-wave1.83-dev|1.83.0-2.1ubuntu3.3|6592|499|u|libboost1.83-dev libboost-serialization1.83-dev libboost-wave1.83.0 libboost-filesystem1.83-dev|
libboost-wave1.83.0|1.83.0-2.1ubuntu3.3|3019|454|u|libboost-thread1.83.0|
libboost1.83-dev|1.83.0-2.1ubuntu3.3|157219|10741||libstdc++-13-dev|
libboost1.83-tools-dev|1.83.0-2.1ubuntu3.3|6774|1402|||
libbpf1|1:1.3.0-2ubuntu0.1|416|166|b||
libbpfcc|0.29.1+ds-1ubuntu7|2520|663||libclang-cpp18 libllvm18|
libbrlapi0.8|6.6-4ubuntu5|145|31|||
libbrotli-dev|1.1.0-2ubuntu0.1|984|353|||
libbrotli1|1.1.0-2ubuntu0.1|843|331|b||
libbs2b0|3.1.0+dfsg-7build1|40|11|u||
libbsd0|0.12.1-1build1.1|127|41|b||
libbytesize-common|2.10-1ubuntu2|40|3|b||
libbytesize1|2.10-1ubuntu2|47|13|b||
libbz2-1.0|1.0.8-5.1ubuntu0.1|95|35|b||
libbz2-dev|1.0.8-5.1ubuntu0.1|98|34||libc6-dev|high-quality block-sorting file compressor library - development
libc-bin|2.39-0ubuntu8.13|2185|682|b||
libc-dev-bin|2.39-0ubuntu8.13|108|20|||
libc6|2.39-0ubuntu8.13|13429|3265|b||
libc6-dbg|2.39-0ubuntu8.13|11177|7462|||
libc6-dev|2.39-0ubuntu8.13|13112|2124||libc-dev-bin linux-libc-dev libcrypt-dev rpcsvc-proto|
libcaca0|0.99.beta20-4ubuntu0.3|886|209|||
libcacard0|1:2.8.0-3build4|108|37||libpcsclite1|
libcairo-gobject2|1.18.0-3build1|195|127||libcairo2|
libcairo2|1.18.0-3build1|1350|566||libfontconfig1 libfreetype6 libpixman-1-0 libxcb-render0 libxcb-shm0 libxrender1|
libcap-ng0|0.8.4-2build2|60|15|b||
libcap2|1:2.66-5ubuntu2.4|98|30|b||
libcap2-bin|1:2.66-5ubuntu2.4|136|34|b||
libcares2|1.27.0-1.0ubuntu1.1|176|74|||
libcbor0.10|0.10.2-1.2ubuntu2|86|26|b||
libcc1-0|14.2.0-4ubuntu2~24.04.2|148|48|||
libcdio-cdda2t64|10.2+2.0.1-1.1build2|55|16||libcdio19t64|
libcdio-paranoia2t64|10.2+2.0.1-1.1build2|54|17||libcdio-cdda2t64 libcdio19t64|
libcdio19t64|2.1.0-4.1ubuntu1.2|181|62|||
libcdt5|2.42.2-9ubuntu0.1|65|22|u||
libcfitsio10t64|4.3.1-1.1build2|1563|528|u||shared library for I/O with FITS format data files
libcgraph6|2.42.2-9ubuntu0.1|122|45|u|libcdt5|
libcgroup2|2.0.2-2build1|131|49|u||
libcharls2|2.4.2-2build2|317|91|u||Implementation of the JPEG-LS standard
libchromaprint1|1.5.1-5|80|31|u||
libcjson1|1.7.17-1|82|25|u||
libclang-common-16-dev|1:16.0.6-23ubuntu4|11963|631|u|libllvm16t64|
libclang-common-18-dev|1:18.1.3-1ubuntu1|13246|736|u||
libclang-cpp16t64|1:16.0.6-23ubuntu4|60592|12596|u|libllvm16t64|
libclang-cpp18|1:18.1.3-1ubuntu1|63335|13493||libllvm18|
libclang1-16t64|1:16.0.6-23ubuntu4|33209|7254|u|libllvm16t64|
libclang1-18|1:18.1.3-1ubuntu1|33827|7803||libllvm18|
libcmark0.30.2|0.30.2-6build1|334|103|u||
libcodec2-1.2|1.2.0-2build1|16462|8998|u||
libcolord2|1.4.7-1build2|601|149||liblcms2-2|
libcom-err2|1.47.0-2.4~exp1ubuntu4.1|57|23|b||
libcpufreq0|008-2build2|43|11|u||
libcrypt-dev|1:4.4.36-4build1|344|112|||
libcrypt1|1:4.4.36-4build1|226|82|b||
libcryptsetup12|2:2.7.0-1ubuntu4.2|623|266|b||
libctf-nobfd0|2.42-4ubuntu2.12|309|99|||
libctf0|2.42-4ubuntu2.12|232|94||libbinutils|
libcups2t64|2.4.7-1.2ubuntu7.17|703|275||libavahi-client3 libavahi-common3|
libcurl3t64-gnutls|8.5.0-2ubuntu10.17|909|337|b||
libcurl4-openssl-dev|8.5.0-2ubuntu10.17|1922|446|||development files and documentation for libcurl (OpenSSL flavour)
libcurl4t64|8.5.0-2ubuntu10.17|928|345|b||easy-to-use client-side URL transfer library (OpenSSL flavour)
libcwidget4|0.5.18-6build1|853|241|u|libsigc++-2.0-0v5|
libdatrie1|0.2.13-3build1|54|19|||
libdav1d7|1.4.1-1build1|1702|604|u||
libdaxctl1|77-2ubuntu2|69|21|||
libdb5.3t64|5.3.28+dfsg2-7|1761|734|b||
libdbus-1-3|1.14.10-4ubuntu4.2|442|211|b||
libdc1394-25|2.2.6-4build1|251|90|u|libraw1394-11|
libdconf1|0.40.0-4ubuntu0.1|102|40|||
libdebconfclient0|0.271ubuntu3|38|11|b||
libdebuginfod-common|0.190-1.1ubuntu0.2|51|15|||
libdebuginfod1t64|0.190-1.1ubuntu0.2|70|17||libdebuginfod-common|
libdecor-0-0|0.2.2-1build2|58|17||libwayland-client0|
libdeflate-dev|1.19-1build1.1|137|51||libdeflate0|
libdeflate0|1.19-1build1.1|90|44|||
libdevmapper-event1.02.1|2:1.02.185-3ubuntu3.2|56|13|b||
libdevmapper1.02.1|2:1.02.185-3ubuntu3.2|472|139|b||
libdouble-conversion3|3.3.0-1build1|101|40|u||
libdpkg-perl|1.22.6ubuntu6.7|1612|268|||
libdrm-amdgpu1|2.4.125-1ubuntu0.1~24.04.2|81|21|b||
libdrm-common|2.4.125-1ubuntu0.1~24.04.2|49|9|b||
libdrm-intel1|2.4.125-1ubuntu0.1~24.04.2|174|64||libpciaccess0|
libdrm2|2.4.125-1ubuntu0.1~24.04.2|128|41|b||
libduktape207|2.7.0+tests-0ubuntu3|324|143|b||
libdw1t64|0.190-1.1ubuntu0.2|766|261|b||
libeatmydata1|131-1ubuntu1|35|7|b||
libedit2|3.1-20230828-1build1|258|98|b||
libegl-mesa0|25.2.8-0ubuntu0.24.04.5|391|117||libgbm1 libwayland-client0 libx11-xcb1 libxcb-dri3-0 libxcb-present0 libxcb-randr0 libxcb-shm0 libxcb-xfixes0 mesa-libgallium|
libegl1|1.7.0-1build1|99|29||libglvnd0 libegl-mesa0|
libeigen3-dev|3.4.0-4build0.1|8863|1057|u|pkg-config|lightweight C++ template library for linear algebra
libelf1t64|0.190-1.1ubuntu0.2|204|58|b||
libepoxy0|1.5.10-1build1|1307|220|||
liberror-perl|0.17029-2ubuntu0.1|67|24|b||
libestr0|0.1.11-1build1|33|8|b||
libevdev2|1.13.1+dfsg-1build1|138|38|b||
libevent-2.1-7t64|2.1.12-stable-9ubuntu2.3|380|145|||
libevent-core-2.1-7t64|2.1.12-stable-9ubuntu2.3|259|92|b||
libevent-dev|2.1.12-stable-9ubuntu2.3|1693|274||libevent-2.1-7t64 libevent-extra-2.1-7t64 libevent-pthreads-2.1-7t64 libevent-openssl-2.1-7t64|
libevent-extra-2.1-7t64|2.1.12-stable-9ubuntu2.3|183|65|||
libevent-openssl-2.1-7t64|2.1.12-stable-9ubuntu2.3|66|16|||
libevent-pthreads-2.1-7t64|2.1.12-stable-9ubuntu2.3|45|8|||
libexif12|0.6.24-1ubuntu0.24.04.1|380|89|||library to parse EXIF files
libexpat1|2.6.1-2ubuntu0.9|426|104|b||
libexpat1-dev|2.6.1-2ubuntu0.9|881|153||libc6-dev|
libext2fs2t64|1.47.0-2.4~exp1ubuntu4.1|538|222|b||
libfabric1|1.17.0-3build2|1663|657|u|libatomic1 libpsm-infinipath1 libpsm2-2 librdmacm1t64|
libfastjson4|1.2304.0-1build1|69|23|b||
libfdisk1|2.39.3-9ubuntu6.7|407|146|b||
libfdt1|1.7.0-2build1|58|20|||
libffi-dev|3.4.6-1build1|323|63|||Foreign Function Interface library (development files)
libffi8|3.4.6-1build1|72|25|b||
libfftw3-double3|3.3.10-1ubuntu3|2282|838||libgomp1|
libfido2-1|1.14.0-1build3|242|84|b||
libflac-dev|1.4.3+ds-2.1ubuntu2|924|247||libflac12t64 libogg-dev|
libflac12t64|1.4.3+ds-2.1ubuntu2|440|197||libogg0|
libflashrom1|1.3.0-2.1ubuntu2|1018|210|b||
libflite1|2.2-6build3|27522|13601|u|libasound2t64|
libfontconfig-dev|2.15.0-1.1ubuntu2|598|161||libfontconfig1 libexpat1-dev libfreetype-dev uuid-dev pkgconf|
libfontconfig1|2.15.0-1.1ubuntu2|345|139||libfreetype6 fontconfig-config|
libfontconfig1-dev|2.15.0-1.1ubuntu2|13|2||libfontconfig-dev|
libfontenc1|1:1.1.8-1build1|52|14|||
libfreeipmi17|1.6.13-3ubuntu0.2|5388|943||freeipmi-common|
libfreetype-dev|2.13.2+dfsg-1ubuntu0.2|2066|574||libfreetype6 libbrotli-dev libbz2-dev libc6-dev libpng-dev zlib1g-dev|FreeType 2 font engine, development files
libfreetype6|2.13.2+dfsg-1ubuntu0.2|875|403|||
libfreexl1|2.0.0-1build2|152|42|u|libminizip1t64|library for direct reading of Microsoft Excel spreadsheets
libfribidi0|1.0.13-3build1|144|26|b||
libftdi1-2|1.5-6build5|81|28|b||
libfuse2t64|2.9.9-8.1build1|318|90|u||
libfuse3-3|3.14.0-5build1|287|83|b||
libfwupd2|1.9.34-0ubuntu1~24.04.1|495|139|b||
libfwupd3|2.0.20-1ubuntu2~24.04.2|499|140|b||
libfyba0t64|4.1.1-11build1|307|120|u||FYBA library to read and write Norwegian geodata standard format SOSI
libgbm1|25.2.8-0ubuntu0.24.04.5|135|34||mesa-libgallium|
libgc1|1:8.2.6-1build1|395|90|||
libgcc-13-dev|13.3.0-6ubuntu2~24.04.2|16082|2681||gcc-13-base libgomp1 libitm1 libatomic1 libasan8 liblsan0 libtsan2 libubsan1 libhwasan0 libquadmath0|
libgcc-14-dev|14.2.0-4ubuntu2~24.04.2|17539|2820||libgomp1 libitm1 libatomic1 libasan8 liblsan0 libtsan2 libubsan1 libhwasan0 libquadmath0|
libgcc-s1|14.2.0-4ubuntu2~24.04.2|197|78|b||
libgccjit0|14.2.0-4ubuntu2~24.04.2|37973|11412|u|libgcc-14-dev binutils libc6-dev libisl23 libmpc3|
libgcrypt20|1.10.3-2ubuntu0.2|1400|536|b||
libgcrypt20-dev|1.10.3-2ubuntu0.2|2249|596||libc6-dev libgpg-error-dev|
libgd3|2.3.3-9ubuntu5.1|437|128||libfontconfig1 libfreetype6 libheif1 libjpeg8 libtiff6 libwebp7 libxpm4|
libgdal34t64|3.8.4+dfsg-3ubuntu3|24834|8347|u|gdal-data gdal-plugins libaec0 libarmadillo12 libblosc1 libcfitsio10t64 libdeflate0 libfreexl1 libfyba0t64 libgeos-c1t64 libgeotiff5 libgif7 libhdf4-0-alt libhdf5-103-1t64 libheif1 libjpeg8 libkmlbase1t64 libkmldom1t64 libkmlengine1t64 libmysqlclient21 libnetcdf19t64 libodbc2 libodbcinst2 libogdi4.1 libopenjp2-7 libpoppler134 libpq5 libproj25 libqhull-r8.0 libspatialite8t64 libtiff6 libwebp7 libxerces-c3.2t64|Geospatial Data Abstraction Library
libgdbm-compat4t64|1.23-5.1build1|34|7|b||
libgdbm-dev|1.23-5.1build1|234|116||libc6-dev|GNU dbm database routines (development files) 
libgdbm6t64|1.23-5.1build1|93|34|b||
libgdcm3.0t64|3.0.22-2.1ubuntu1|10939|2160|u|libcharls2 libopenjp2-7 libsocket++1|Grassroots DICOM runtime libraries
libgdk-pixbuf-2.0-0|2.42.10+dfsg-3ubuntu3.4|490|148||libgdk-pixbuf2.0-common libjpeg8 libtiff6|
libgdk-pixbuf2.0-common|2.42.10+dfsg-3ubuntu3.4|48|8|||
libgenders0|1.22-1build8|118|31|u||
libgeos-c1t64|3.12.1-3build1|335|95|u|libgeos3.12.1t64|Geometry engine for Geographic Information Systems - C Library
libgeos3.12.1t64|3.12.1-3build1|2855|850|u||Geometry engine for Geographic Information Systems - C++ Library
libgeotiff5|1.7.1-5build1|254|63|u|libproj25 libtiff6|GeoTIFF (geografic enabled TIFF) library -- run-time files
libgfapi0|11.1-4ubuntu0.1|239|80|u|libgfrpc0 libgfxdr0 libglusterfs0|
libgflags-dev|2.2.2-2build1|662|109|u|libgflags2.2|commandline flags module for C++ (development files)
libgflags2.2|2.2.2-2build1|270|75|u||
libgfortran-13-dev|13.3.0-6ubuntu2~24.04.2|5361|928||gcc-13-base libgcc-13-dev libgfortran5|
libgfortran5|14.2.0-4ubuntu2~24.04.2|3256|916|||
libgfrpc0|11.1-4ubuntu0.1|248|41|u|libgfxdr0 libglusterfs0|
libgfxdr0|11.1-4ubuntu0.1|78|20|u||
libgif7|5.2.2-1ubuntu1.2|72|36|||
libgirepository-1.0-1|1.80.1-1|226|82|b||
libgit2-1.7|1.7.2+ds-1ubuntu3.3|1237|530||libhttp-parser2.9 libssh2-1t64|
libgl1|1.7.0-1build1|656|102||libglvnd0 libglx0|Vendor neutral GL dispatch library -- legacy GL support
libgl1-mesa-dri|25.2.8-0ubuntu0.24.04.5|286|38||libgbm1 libvulkan1|
libgl2ps1.4|1.4.2+dfsg1-2build1|102|42|u|libgl1|Lib providing high quality vector output for OpenGL application
libgles2|1.7.0-1build1|105|17||libglvnd0|
libglew2.2|2.2.0-4build1|933|188|u|libgl1|OpenGL Extension Wrangler - runtime environment
libglib2.0-0t64|2.80.0-6ubuntu3.10|4195|1548|b||GLib library of C routines
libglib2.0-bin|2.80.0-6ubuntu3.10|363|98|b||
libglib2.0-data|2.80.0-6ubuntu3.10|120|50|b||
libglusterfs0|11.1-4ubuntu0.1|866|266|u||
libglvnd0|1.7.0-1build1|728|70|||
libglx-mesa0|25.2.8-0ubuntu0.24.04.5|352|110||libx11-xcb1 libxcb-dri3-0 libxcb-glx0 libxcb-present0 libxcb-shm0 libxcb-xfixes0 libxxf86vm1 mesa-libgallium libgl1-mesa-dri|
libglx0|1.7.0-1build1|158|39||libglvnd0 libglx-mesa0|
libgme0|0.6.3-7build1|317|134|u||
libgmp-dev|2:6.3.0+dfsg-2ubuntu6.1|1594|340||libgmpxx4ldbl|
libgmp10|2:6.3.0+dfsg-2ubuntu6.1|543|253|b||
libgmpxx4ldbl|2:6.3.0+dfsg-2ubuntu6.1|53|10|||
libgnutls-dane0t64|3.8.3-1.1ubuntu3.6|103|24||libunbound8|
libgnutls-openssl27t64|3.8.3-1.1ubuntu3.6|112|24|||
libgnutls28-dev|3.8.3-1.1ubuntu3.6|4851|1058||libc6-dev libgnutls-dane0t64 libgnutls-openssl27t64 libidn2-dev libp11-kit-dev libtasn1-6-dev nettle-dev|
libgnutls30t64|3.8.3-1.1ubuntu3.6|2360|1003|b||
libgomp1|14.2.0-4ubuntu2~24.04.2|373|148|||GCC OpenMP (GOMP) support library
libgoogle-glog-dev|0.6.0-2.1build1|453|107|u|libgoogle-glog0v6t64 libgflags-dev libunwind-dev|library that implements application-level logging.
libgoogle-glog0v6t64|0.6.0-2.1build1|170|63|u|libgflags2.2|
libgoogle-perftools4t64|2.15-3build1|973|212||libtcmalloc-minimal4t64|
libgpg-error-dev|1.47-3build2.1|523|128|||
libgpg-error0|1.47-3build2.1|185|70|b||
libgpgme11t64|1.18.0-4.1ubuntu4.1|355|136|b||
libgphoto2-6t64|2.5.31-2.1ubuntu1.3|2616|735||libexif12 libgd3 libgphoto2-port12t64 libjpeg8 libltdl7|gphoto2 digital camera library
libgphoto2-port12t64|2.5.31-2.1ubuntu1.3|316|60||libltdl7|gphoto2 digital camera port library
libgpm2|1.20.7-11|44|14|b||
libgprofng0|2.42-4ubuntu2.12|3833|849||libbinutils|
libgraphite2-3|1.3.14-2ubuntu0.24.04.1|171|73|||
libgs-common|10.02.1~dfsg1-0ubuntu7.10|319|176|||
libgs10|10.02.1~dfsg1-0ubuntu7.10|24588|3900||libgs10-common poppler-data libcups2t64 libfontconfig1 libfreetype6 libidn12 libijs-0.35 libjbig2dec0 libjpeg8 libopenjp2-7 libpaper1 libtiff6 libxt6t64|
libgs10-common|10.02.1~dfsg1-0ubuntu7.10|2245|488||fonts-urw-base35 libgs-common|
libgsm1|1.0.22-1build1|82|28|u||
libgssapi-krb5-2|1.20.1-6ubuntu2.13|428|143|b||
libgstreamer-plugins-base1.0-0|1.24.2-1ubuntu0.9|2816|865||liborc-0.4-0t64|GStreamer libraries from the "base" set
libgstreamer1.0-0|1.24.2-1ubuntu0.3|3488|1166|b||
libgtk-3-0t64|3.24.41-4ubuntu1.3|9772|2913||adwaita-icon-theme hicolor-icon-theme libatk-bridge2.0-0t64 libatk1.0-0t64 libcairo-gobject2 libcairo2 libcolord2 libcups2t64 libepoxy0 libfontconfig1 libgdk-pixbuf-2.0-0 libharfbuzz0b libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0 libwayland-client0 libwayland-cursor0 libwayland-egl1 libxcomposite1 libxcursor1 libxdamage1 libxfixes3 libxi6 libxinerama1 libxrandr2 libgtk-3-common|
libgtk-3-common|3.24.41-4ubuntu1.3|4324|1426||dconf-gsettings-backend|
libgtk2.0-0t64|2.24.33-4ubuntu1.1|5983|2006||libgtk2.0-common libatk1.0-0t64 libcairo2 libcups2t64 libfontconfig1 libgdk-pixbuf-2.0-0 libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0 libxcomposite1 libxcursor1 libxdamage1 libxfixes3 libxi6 libxinerama1 libxrandr2 libxrender1 adwaita-icon-theme hicolor-icon-theme|
libgtk2.0-common|2.24.33-4ubuntu1.1|232|127|||
libgts-0.7-5t64|0.7.6+darcs121130-5.2build1|413|161|u||
libgudev-1.0-0|1:238-5ubuntu1|69|16|b||
libgusb2|0.4.8-1build2|125|39|b||
libgvc6|2.42.2-9ubuntu0.1|1857|716|u|libcairo2 libcdt5 libcgraph6 libgd3 libgts-0.7-5t64 libltdl7 libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0 libpathplan4 libwebp7|
libgvpr2|2.42.2-9ubuntu0.1|511|187|u|libcdt5 libcgraph6|
libharfbuzz0b|8.3.0-2ubuntu0.1|1140|469||libfreetype6 libgraphite2-3|
libhavege2|1.9.14-1ubuntu2|121|25|u||
libhdf4-0-alt|4.2.16-4build1|698|282|u|libjpeg8|Hierarchical Data Format library (without NetCDF)
libhdf5-103-1t64|1.10.10+repack-3.1ubuntu4|3712|1270|u|libsz2|
libhdf5-cpp-103-1t64|1.10.10+repack-3.1ubuntu4|610|128|u|libhdf5-103-1t64|
libhdf5-dev|1.10.10+repack-3.1ubuntu4|12697|2777|u|libhdf5-103-1t64 libhdf5-fortran-102t64 libhdf5-hl-100t64 libhdf5-hl-fortran-100t64 libhdf5-cpp-103-1t64 libhdf5-hl-cpp-100t64 zlib1g-dev libjpeg-dev libaec-dev libcurl4-openssl-dev libssl-dev hdf5-helpers|HDF5 - development files - serial version
libhdf5-fortran-102t64|1.10.10+repack-3.1ubuntu4|443|85|u|libgfortran5 libhdf5-103-1t64|
libhdf5-hl-100t64|1.10.10+repack-3.1ubuntu4|186|56|u|libhdf5-103-1t64|
libhdf5-hl-cpp-100t64|1.10.10+repack-3.1ubuntu4|65|11|u|libhdf5-hl-100t64|
libhdf5-hl-fortran-100t64|1.10.10+repack-3.1ubuntu4|225|31|u|libgfortran5 libhdf5-fortran-102t64 libhdf5-hl-100t64|
libheif-plugin-aomdec|1.17.6-1ubuntu4.11|39|12||libheif1 libaom3|
libheif1|1.17.6-1ubuntu4.11|813|281||libsharpyuv0 libheif-plugin-aomdec|
libhiredis1.1.0|1.2.0-6ubuntu3|136|41|u||
libhogweed6t64|3.9.1-2.2build1.1|337|199|b||
libhsa-runtime64-1|5.7.1-2build1|2564|491|u|libhsakmt1|
libhsakmt1|5.7.0-1build1|205|63|u||
libhttp-parser2.9|2.9.4-6build1|66|22|||
libhwasan0|14.2.0-4ubuntu2~24.04.2|4897|1641|||
libhwloc-dev|2.10.0-1build1|1186|268|u|libhwloc15 libnuma-dev libltdl-dev|
libhwloc-plugins|2.10.0-1build1|91|16|u|libpciaccess0 libxnvctrl0 ocl-icd-libopencl1 libhwloc15|
libhwloc15|2.10.0-1build1|401|172|u||
libhwy1t64|1.0.7-8.1build1|3343|584|u||
libibmad5|50.0-2ubuntu0.2|175|43||libibumad3|
libibnetdisc5t64|50.0-2ubuntu0.2|109|33||libibmad5 libibumad3|
libibumad3|50.0-2ubuntu0.2|90|29|||InfiniBand Userspace Management Datagram (uMAD) library
libibverbs-dev|50.0-2ubuntu0.2|2402|686||libnl-3-dev libnl-route-3-dev|Development files for the libibverbs library
libibverbs1|50.0-2ubuntu0.2|193|68|b||
libice6|2:1.0.10-1build3|110|41||x11-common|
libicu-dev|74.2-1ubuntu3.3|47852|11892||icu-devtools libc6-dev|
libicu74|74.2-1ubuntu3.3|35920|10861|b||
libidn12|1.42-1ubuntu0.1|228|56|||
libidn2-0|2.3.7-2build1.1|224|66|b||
libidn2-dev|2.3.7-2build1.1|335|121|||
libiec61883-0|1.2.0-6build1|78|25||libraw1394-11|
libijs-0.35|0.35-15.1build1|48|15|||
libimagequant0|2.18.0-1build1|89|37||libgomp1|palette quantization library
libimath-3-1-29t64|3.1.9-3.1ubuntu2|324|73|u||Utility libraries from ASF used by OpenEXR - runtime
libinih1|55-1ubuntu2|30|7|b||
libinotifytools0|3.22.6.0-4|65|22|u||
libinput-bin|1.25.0-1ubuntu3.7|147|24||libwacom9|input device management and event handling library - udev quirks
libinput10|1.25.0-1ubuntu3.7|371|134||libmtdev1t64 libwacom9 libinput-bin|input device management and event handling library - shared library
libintl-perl|1.33-1build3|4290|702|b||
libintl-xs-perl|1.33-1build3|54|14|b||
libio-pty-perl|1:1.20-1build2|103|31|||
libip4tc2|1.8.10-3ubuntu2|67|23|b||
libip6tc2|1.8.10-3ubuntu2|67|24|b||
libipc-run-perl|20231003.0-1|255|92||libio-pty-perl|
libiperf0|3.16-1build2|258|87|u|libsctp1|
libipsec-mb1|1.5-1build1|12097|1022|u||
libipset13|7.19-1ubuntu2|247|61|||
libipt2|2.0.6-1build1|131|46|||
libisl23|0.26-3build1.1|2032|680|||
libisns0t64|0.101-0.3ubuntu0.1|495|94|b||
libitm1|14.2.0-4ubuntu2~24.04.2|115|30|||
libjack-jackd2-0|1.9.21~dfsg-3ubuntu3|1131|289||libopus0 libsamplerate0|
libjansson4|2.14-2build2|95|33|b||
libjbig-dev|2.1-6.1ubuntu2|90|28||libjbig0|
libjbig0|2.1-6.1ubuntu2|81|30|||
libjbig2dec0|0.20-1ubuntu0.24.04.1|174|65|||
libjcat1|0.2.3-1~ubuntu0.24.04.1|119|34|b||
libjemalloc-dev|5.3.0-2build1|3229|512|u|libjemalloc2|development files and documentation for jemalloc
libjemalloc2|5.3.0-2build1|839|256|u||general-purpose scalable concurrent malloc(3) implementation
libjpeg-dev|8c-2ubuntu11|9|1||libjpeg8-dev|Independent JPEG Group's JPEG runtime library (dependency package)
libjpeg-turbo8|2.1.5-2ubuntu2|587|150|||
libjpeg-turbo8-dev|2.1.5-2ubuntu2|1105|295||libc6-dev libjpeg-turbo8|
libjpeg8|8c-2ubuntu11|9|2||libjpeg-turbo8|
libjpeg8-dev|8c-2ubuntu11|9|1||libjpeg-turbo8-dev libjpeg8|
libjq1|1.7.1-3ubuntu0.24.04.4|371|144|b||
libjs-async|0.8.0-6|73|24|u||
libjs-events|3.3.0+~3.0.0-3|43|10|u||
libjs-inherits|2.0.4-6|12|3|u||
libjs-is-typedarray|1.0.0-4|14|4|u||
libjs-jquery|3.6.1+dfsg+~3.5.14-1|705|328|||
libjs-jquery-ui|1.13.2+dfsg-1|2398|252|u|libjs-jquery|
libjs-mathjax|2.7.9+dfsg-1|41463|5665||fonts-mathjax|
libjs-prettify|2015.12.04+dfsg-1.1|152|39|u||
libjs-regenerate|1.4.2-3|49|15|u||
libjs-source-map|0.7.0++dfsg2+really.0.6.1-15|339|27|u||
libjs-sphinxdoc|7.2.6-6|200|149||libjs-jquery libjs-underscore|
libjs-sprintf-js|1.1.2+ds1+~1.1.2-1|45|13|u||
libjs-typedarray-to-buffer|4.0.0-2|17|5|u||
libjs-underscore|1.13.4~dfsg+~1.11.4-3|349|118|||
libjs-util|0.12.5+~1.0.10-1|68|15|u|node-deep-equal node-inherits|
libjson-c5|0.17-1build1|101|35|b||
libjson-glib-1.0-0|1.8.0-2build2|207|68|b||
libjson-glib-1.0-common|1.8.0-2build2|40|4|b||
libjson-perl|4.10000-1|238|82|||
libjsoncpp25|1.9.5-6build1|237|83|||
libjudydebian1|1.0.5-5.1build1|317|107|u||
libjwt2|1.17.0-2build2|63|18|u|libb64-0d|
libjxl0.7|0.7.0-10.2ubuntu6.1|3596|1001|u|libhwy1t64 liblcms2-2|
libk5crypto3|1.20.1-6ubuntu2.13|260|82|b||
libkeyutils1|1.6.3-3build1|41|9|b||
libklibc|2.0.13-4ubuntu0.2|102|47|b||
libkmlbase1t64|1.3.0-12build1|149|50|u|libminizip1t64 liburiparser1|Library to manipulate KML 2.2 OGC standard files - libkmlbase
libkmldom1t64|1.3.0-12build1|712|157|u|libkmlbase1t64|Library to manipulate KML 2.2 OGC standard files - libkmldom
libkmlengine1t64|1.3.0-12build1|243|72|u|libkmlbase1t64 libkmldom1t64|Library to manipulate KML 2.2 OGC standard files - libkmlengine
libkmod2|31+20240202-2ubuntu7.2|144|52|b||
libkpathsea6|2023.20230311.66589-9build3|243|63|||
libkrb5-3|1.20.1-6ubuntu2.13|1017|348|b||
libkrb5support0|1.20.1-6ubuntu2.13|135|36|b||
libksba8|1.6.6-1build1|303|122|b||
liblab-gamut1|2.42.2-9ubuntu0.1|2464|1886|u||
liblapack-dev|3.12.0-3build1.1|24616|5196||liblapack3 libblas-dev|Library of linear algebra routines 3 - static version
liblapack3|3.12.0-3build1.1|7126|2646||libblas3 libgfortran5|
liblbfgsb0|3.0+dfsg.4-1build1|77|30|u|libblas3 libgfortran5 liblapack3|Limited-memory quasi-Newton bound-constrained optimization
liblcms2-2|2.14-2ubuntu0.1|420|161|||
libldap-common|2.6.10+dfsg-0ubuntu0.24.04.1|95|33|b||
libldap2|2.6.10+dfsg-0ubuntu0.24.04.1|541|198|b||
liblept5|1.82.0-3build4|2662|1099|u|libgif7 libjpeg8 libopenjp2-7 libtiff6 libwebp7 libwebpmux3|
liblerc-dev|4.0.0+ds-4ubuntu2|972|182||liblerc4|
liblerc4|4.0.0+ds-4ubuntu2|568|179|||
liblilv-0-0|0.24.22-1build1|121|41|u|libserd-0-0 libsord-0-0 libsratom-0-0 libzix-0-0|
liblinear4|2.3.0+dfsg-5build1|99|42|u|libblas3|
libllvm16t64|1:16.0.6-23ubuntu4|120178|25553|u||
libllvm17t64|1:17.0.6-9ubuntu1|120829|26163|||
libllvm18|1:18.1.3-1ubuntu1|120389|27518|||
libllvm20|1:20.1.2-0ubuntu1~24.04.3|140245|30574|||
liblmdb0|0.9.31-1build1|108|48|b||
liblocale-gettext-perl|1.07-6ubuntu5|52|16|b||
liblqr-1-0|0.4.2-2.1build2|73|29|u||
liblsan0|14.2.0-4ubuntu2~24.04.2|3828|1322|||
libltdl-dev|2.4.7-7build1|940|168||libltdl7 automake|
libltdl7|2.4.7-7build1|421|40|||
liblua5.1-0|5.1.5-9build2|422|120|u||
liblua5.4-0|5.4.6-3build2|558|166|||
libluajit-5.1-2|2.1.0+git20231223.c525bcb+dfsg-1ubuntu0.1|602|276|u|libluajit-5.1-common|
libluajit-5.1-common|2.1.0+git20231223.c525bcb+dfsg-1ubuntu0.1|218|50|u||
liblvm2cmd2.03|2.03.16-3ubuntu3.2|3045|797|b||
liblz1|1.14-1|86|36|u||
liblz4-1|1.9.4-1build1.1|155|63|b||
liblzf1|3.6-4|36|8|u||
liblzma-dev|5.6.1+really5.4.5-1ubuntu0.4|783|176|||XZ-format compression library - development files
liblzma5|5.6.1+really5.4.5-1ubuntu0.4|379|128|b||
liblzo2-2|2.10-2build4|157|54|b||
libmagic-mgc|1:5.45-3build1|8335|307|b||
libmagic1t64|1:5.45-3build1|211|87|b||
libmagickcore-6.q16-7t64|8:6.9.12.98+dfsg1-5.2build2|6648|1811|u|libfftw3-double3 libfontconfig1 libfreetype6 libgomp1 libheif1 libjbig0 libjpeg8 liblcms2-2 liblqr-1-0 libltdl7 libopenjp2-7 libraw23t64 libtiff6 libwebp7 libwebpdemux2 libwebpmux3 imagemagick-6-common|
libmagickwand-6.q16-7t64|8:6.9.12.98+dfsg1-5.2build2|1352|318|u|libgomp1 libmagickcore-6.q16-7t64 imagemagick-6-common|
libmaxminddb0|1.9.1-1build1|76|24|b||
libmbedcrypto7t64|2.28.8-1|528|209|u||
libmbim-glib4|1.31.2-0ubuntu3.1|884|233|b||
libmbim-proxy|1.31.2-0ubuntu3.1|32|6|b||
libmbim-utils|1.31.2-0ubuntu3.1|255|72|b||
libmd0|1.1.0-2build1.1|79|27|b||
libmd4c0|0.4.8-1build1|104|43|u||Markdown for C
libmecab2|0.996-14ubuntu4|852|201|||
libminizip1t64|1:1.3.dfsg-3.1ubuntu2.3|104|22|u||
libmm-glib0|1.23.4-0ubuntu2|1239|251|b||
libmnl0|1.0.5-2build1|46|12|b||
libmodule-find-perl|0.16-2|29|11|b||
libmodule-metadata-perl|1.000038-1|57|21|ub||
libmodule-scandeps-perl|1.35-1ubuntu0.24.04.1|95|30|b||
libmount1|2.39.3-9ubuntu6.7|368|134|b||
libmp3lame0|3.100-6build1|318|142|||
libmpc3|1.3.1-1build1.1|149|55|||
libmpfr6|4.2.1-1build1.1|1186|353|b||
libmpg123-0t64|1.32.5-1ubuntu1.1|391|169|||
libmpg123-dev|1.32.5-1ubuntu1.1|260|61||libmpg123-0t64 libout123-0t64 libsyn123-0t64|
libmpich12|4.2.0-5build3|41441|8247|u|libgfortran5 libhwloc15 libpmix2t64 libucx0|
libmsgpackc2|4.0.0-3build1|48|15|u||
libmspack0t64|0.11-1.1ubuntu0.24.04.1|98|40|b||
libmtdev1t64|1.1.6-1.1build1|58|15|||Multitouch Protocol Translation Library - shared library
libmunge2|0.5.15-4ubuntu0.1|50|15|u||
libmysofa1|1.3.2+dfsg-2ubuntu2|1267|1158|u||
libmysqlclient-dev|8.0.46-0ubuntu0.24.04.6|8907|1592||libmysqlclient21 libssl-dev libzstd-dev zlib1g-dev|MySQL database development files
libmysqlclient21|8.0.46-0ubuntu0.24.04.6|6688|1256||mysql-common|
libnbd0|1.20.0-1|303|94|u||
libncurses-dev|6.4+20240113-1ubuntu2.2|2360|384||libc6-dev|developer's libraries for ncurses
libncurses6|6.4+20240113-1ubuntu2.2|336|112|b||
libncursesw6|6.4+20240113-1ubuntu2.2|422|148|b||
libndctl6|77-2ubuntu2|202|63||libdaxctl1|
libnetcdf19t64|1:4.9.2-5ubuntu4|1521|473|u|libhdf5-103-1t64 libhdf5-hl-100t64|Interface for scientific data access to large binary data
libnetfilter-conntrack3|1.0.9-6build1|143|45|b||
libnetplan1|1.1.2-8ubuntu1~24.04.3|377|133|b||
libnettle8t64|3.9.1-2.2build1.1|424|182|b||
libnewt0.52|0.52.24-2ubuntu2|180|47|b||
libnfnetlink0|1.0.2-2build1|51|15|b||
libnfsidmap1|1:2.6.4-3ubuntu5.1|179|48|||
libnftables1|1.0.9-1ubuntu0.2|1015|359|b||
libnftnl11|1.2.6-2build1|230|66|b||
libnghttp2-14|1.59.0-1ubuntu0.5|201|75|b||
libnl-3-200|3.7.0-0.3build1.1|172|56|b||
libnl-3-dev|3.7.0-0.3build1.1|613|99|||
libnl-genl-3-200|3.7.0-0.3build1.1|53|12|b||
libnl-route-3-200|3.7.0-0.3build1.1|632|189|b||
libnl-route-3-dev|3.7.0-0.3build1.1|1224|216||libnl-3-dev|
libnode-dev|18.19.1+dfsg-6ubuntu5|3261|501|u|libssl-dev libuv1-dev libnode109|
libnode109|18.19.1+dfsg-6ubuntu5|46735|11649|u|libcares2 node-acorn node-cjs-module-lexer node-undici|
libnorm1t64|1.5.9+dfsg-3.1build1|388|154|u||
libnpth0t64|1.6-3.1build1|42|8|b||
libnspr4|2:4.35-1.1build1|309|117|b||
libnspr4-dev|2:4.35-1.1build1|1156|219|||
libnss-systemd|255.4-1ubuntu8.19|486|159|b||
libnss3|2:3.98-1ubuntu0.3|3959|1445|b||
libnss3-dev|2:3.98-1ubuntu0.3|1448|253||libnspr4-dev|Development files for the Network Security Service libraries
libntfs-3g89t64|1:2022.10.3-1.2ubuntu3.2|358|160|b||
libnuma-dev|2.0.18-1ubuntu0.24.04.1|160|37||libc6-dev|Development files for libnuma
libnuma1|2.0.18-1ubuntu0.24.04.1|72|23|b||
libnvme1t64|1.8-3ubuntu1|249|76|b||
libnvpair3linux|2.2.2-0ubuntu9.5|188|62|||
libobjc-13-dev|13.3.0-6ubuntu2~24.04.2|1435|194|u|gcc-13-base libgcc-13-dev libobjc4|
libobjc4|14.2.0-4ubuntu2~24.04.2|210|47|u|libgc1|
libodbc2|2.3.12-1ubuntu0.24.04.1|453|159||libltdl7|ODBC Driver Manager library for Unix
libodbcinst2|2.3.12-1ubuntu0.24.04.1|89|31||unixodbc-common libltdl7|Support library for accessing ODBC configuration files
libogdi4.1|4.1.1+ds-3build1|816|226|u||Open Geographic Datastore Interface Library -- library
libogg-dev|1.3.5-3build1|460|161||libogg0|
libogg0|1.3.5-3build1|55|23|||
libomp-18-dev|1:18.1.3-1ubuntu1|26964|968|u|libomp5-18|
libomp-dev|1:18.0-59~exp2|11|5|u|libomp-18-dev|LLVM OpenMP runtime - dev package
libomp5-18|1:18.1.3-1ubuntu1|3369|608|u|libllvm18|
libonig5|6.9.9-1build1|629|172|b||
libopenal-data|1:1.23.1-4build1|256|161|u||
libopenal1|1:1.23.1-4build1|1196|540|u|libopenal-data libsndio7.0|
libopenblas-dev|0.3.26+ds-1ubuntu0.1|53|20|u|libopenblas0 libopenblas-pthread-dev|Optimized BLAS (linear algebra) library (dev, meta)
libopenblas-pthread-dev|0.3.26+ds-1ubuntu0.1|60597|4899|u|libopenblas0-pthread|
libopenblas0|0.3.26+ds-1ubuntu0.1|39|6|u|libopenblas0-pthread|
libopenblas0-pthread|0.3.26+ds-1ubuntu0.1|43798|7183|u|libgfortran5|
libopencore-amrnb0|0.1.6-1build1|179|98|u||
libopencore-amrwb0|0.1.6-1build1|102|53|u||
libopencv-calib3d406t64|4.6.0+dfsg-13.1ubuntu1|1909|698|u|libopencv-core406t64 libopencv-features2d406t64 libopencv-flann406t64 libopencv-imgproc406t64|computer vision Camera Calibration library
libopencv-contrib406t64|4.6.0+dfsg-13.1ubuntu1|10158|3968|u|libfreetype6 libharfbuzz0b libhdf5-103-1t64 libopencv-calib3d406t64 libopencv-core406t64 libopencv-dnn406t64 libopencv-features2d406t64 libopencv-flann406t64 libopencv-highgui406t64 libopencv-imgcodecs406t64 libopencv-imgproc406t64 libopencv-ml406t64 libopencv-objdetect406t64 libopencv-video406t64 libopengl0 libqt5core5t64 libqt5gui5t64 libqt5widgets5t64 libtesseract5|computer vision contrlib library
libopencv-core406t64|4.6.0+dfsg-13.1ubuntu1|3549|1202|u|libblas3 libglx0 liblapack3 libtbb12|computer vision core library
libopencv-dnn406t64|4.6.0+dfsg-13.1ubuntu1|3768|1143|u|libopencv-core406t64 libopencv-imgproc406t64 libprotobuf32t64|computer vision Deep neural network module
libopencv-features2d406t64|4.6.0+dfsg-13.1ubuntu1|769|273|u|libopencv-core406t64 libopencv-flann406t64 libopencv-imgproc406t64|computer vision Feature Detection and Descriptor Extraction library
libopencv-flann406t64|4.6.0+dfsg-13.1ubuntu1|449|135|u|libopencv-core406t64|computer vision Clustering and Search in Multi-Dimensional spaces library
libopencv-highgui406t64|4.6.0+dfsg-13.1ubuntu1|369|118|u|libopencv-core406t64 libopencv-imgcodecs406t64 libopencv-imgproc406t64 libopengl0 libqt5core5t64 libqt5gui5t64 libqt5opengl5t64 libqt5test5t64 libqt5widgets5t64|computer vision High-level GUI and Media I/O library
libopencv-imgcodecs406t64|4.6.0+dfsg-13.1ubuntu1|385|128|u|libgdal34t64 libgdcm3.0t64 libjpeg8 libopencv-core406t64 libopencv-imgproc406t64 libopenexr-3-1-30 libopenjp2-7 libtiff6 libwebp7|computer vision Image Codecs library
libopencv-imgproc406t64|4.6.0+dfsg-13.1ubuntu1|4869|1460|u|libopencv-core406t64|computer vision Image Processing library
libopencv-ml406t64|4.6.0+dfsg-13.1ubuntu1|549|208|u|libopencv-core406t64|computer vision Machine Learning library
libopencv-objdetect406t64|4.6.0+dfsg-13.1ubuntu1|557|220|u|libopencv-calib3d406t64 libopencv-core406t64 libopencv-dnn406t64 libopencv-imgproc406t64|computer vision Object Detection library
libopencv-photo406t64|4.6.0+dfsg-13.1ubuntu1|625|201|u|libopencv-core406t64 libopencv-imgproc406t64|computer vision computational photography library
libopencv-shape406t64|4.6.0+dfsg-13.1ubuntu1|165|52|u|libopencv-calib3d406t64 libopencv-core406t64 libopencv-imgproc406t64|computer vision shape descriptors and matchers library
libopencv-stitching406t64|4.6.0+dfsg-13.1ubuntu1|577|196|u|libopencv-calib3d406t64 libopencv-core406t64 libopencv-features2d406t64 libopencv-flann406t64 libopencv-imgproc406t64|computer vision image stitching library
libopencv-video406t64|4.6.0+dfsg-13.1ubuntu1|517|179|u|libopencv-calib3d406t64 libopencv-core406t64 libopencv-dnn406t64 libopencv-imgproc406t64|computer vision Video analysis library
libopencv-videoio406t64|4.6.0+dfsg-13.1ubuntu1|573|199|u|libavcodec60 libavformat60 libavutil58 libdc1394-25 libgphoto2-6t64 libgphoto2-port12t64 libgstreamer-plugins-base1.0-0 libopencv-core406t64 libopencv-imgcodecs406t64 libopencv-imgproc406t64 libswscale7|computer vision Video I/O library
libopencv-viz406t64|4.6.0+dfsg-13.1ubuntu1|361|109|u|libopencv-core406t64 libvtk9.1t64|computer vision 3D data visualization library
libopenexr-3-1-30|3.1.5-5.1build3|4363|1005|u|libimath-3-1-29t64|runtime files for the OpenEXR image library
libopengl0|1.7.0-1build1|219|33||libglvnd0|Vendor neutral GL dispatch library -- OpenGL support
libopeniscsiusr|2.1.9-3ubuntu5.6|157|50|b||
libopenjp2-7|2.5.0-2ubuntu0.6|441|174|||
libopenmpi-dev|4.1.6-7ubuntu2|9114|864|u|gfortran-13 libopenmpi3t64 openmpi-common libibverbs-dev libhwloc-dev libevent-dev libpmix-dev libjs-jquery libjs-jquery-ui zlib1g-dev openmpi-bin|high performance message passing library -- header files
libopenmpi3t64|4.1.6-7ubuntu2|9622|2563|u|libevent-pthreads-2.1-7t64 libfabric1 libhwloc15 libpmix2t64 libpsm-infinipath1 libpsm2-2 libucx0 libhwloc-plugins|
libopenmpt0t64|0.7.3-1.1build3|1596|647|u|libmpg123-0t64 libvorbis0a libvorbisfile3|
libopensm9|3.3.23-2|104|25|u|libosmcomp5|
libopus-dev|1.4-1build1|916|267||libopus0|
libopus0|1.4-1build1|405|208|||
liborc-0.4-0t64|1:0.4.38-1ubuntu0.1|787|208|||Library of Optimized Inner Loops Runtime Compiler
libosmcomp5|3.3.23-2|87|25|u||
libosmvendor5|3.3.23-2|57|16|u|libibumad3 libopensm9 libosmcomp5|
libout123-0t64|1.32.5-1ubuntu1.1|83|31|||
libp11-kit-dev|0.25.3-4ubuntu2.2|145|23|||
libp11-kit0|0.25.3-4ubuntu2.2|1712|297|b||
libpackagekit-glib2-18|1.2.8-2ubuntu1.5|440|120|b||
libpam-cap|1:2.66-5ubuntu2.4|57|12|b||
libpam-modules|1.5.3-5ubuntu5.7|1155|286|b||
libpam-modules-bin|1.5.3-5ubuntu5.7|270|52|b||
libpam-runtime|1.5.3-5ubuntu5.7|276|41|b||
libpam-systemd|255.4-1ubuntu8.19|679|235|b||
libpam0g|1.5.3-5ubuntu5.7|209|68|b||
libpango-1.0-0|1.52.1+ds-1ubuntu0.24.04.1|534|232||fontconfig libharfbuzz0b libthai0|
libpangocairo-1.0-0|1.52.1+ds-1ubuntu0.24.04.1|108|29||libcairo2 libfontconfig1 libharfbuzz0b libpango-1.0-0 libpangoft2-1.0-0|
libpangoft2-1.0-0|1.52.1+ds-1ubuntu0.24.04.1|150|43||libfontconfig1 libfreetype6 libharfbuzz0b libpango-1.0-0|
libpaper-utils|1.1.29build1|35|9||libpaper1|
libpaper1|1.1.29build1|56|13|||
libparted2t64|3.6-4ubuntu0.1|382|154|b||
libpathplan4|2.42.2-9ubuntu0.1|65|24|u||
libpcap0.8t64|1.10.4-4.1ubuntu3.2|367|154|b||
libpci-dev|1:3.10.0-2build1|129|26||libudev-dev zlib1g-dev|PCI utilities (development files)
libpci3|1:3.10.0-2build1|112|36|b||
libpciaccess0|0.17-3ubuntu0.24.04.3|61|19|||
libpcp-archive1t64|6.2.0-1.1build4|42|11|u|libpcp3t64|
libpcp-gui2t64|6.2.0-1.1build4|42|12|u|libpcp3t64|
libpcp-import1t64|6.2.0-1.1build4|54|17|u|libpcp3t64|
libpcp-mmv1t64|6.2.0-1.1build4|46|14|u|libpcp3t64|
libpcp-pmda3t64|6.2.0-1.1build4|119|45|u|libpcp3t64|
libpcp-trace2t64|6.2.0-1.1build4|50|17|u|libpcp3t64|
libpcp-web1t64|6.2.0-1.1build4|520|213|u|libpcp-mmv1t64 libpcp-pmda3t64 libpcp3t64|
libpcp3t64|6.2.0-1.1build4|731|313|u|pcp-conf|
libpcre2-16-0|10.42-4ubuntu2.2|583|212|||New Perl Compatible Regular Expression Library - 16 bit runtime files
libpcre2-32-0|10.42-4ubuntu2.2|555|199|||
libpcre2-8-0|10.42-4ubuntu2.2|636|229|b||
libpcsclite1|2.0.3-1build1|61|21|||
libperl5.38t64|5.38.2-3.2ubuntu0.9|29342|4869|b||
libpfm4|4.13.0+git32-g0d4ed0e-1ubuntu0.1|3324|408|u||
libpgm-5.3-0t64|5.3.128~dfsg-2.1build1|303|167|u||
libpipeline1|1.5.7-2|67|24|b||
libpixman-1-0|0.42.2-1build1|719|279|||
libpkcs11-helper1t64|1.29.0-2.1build2|155|50|||
libpkgconf3|1.8.1-2build1|101|31|||
libplacebo338|6.338.2-2build1|8660|2654|u|liblcms2-2 libvulkan1|
libplymouth5|24.004.60-1ubuntu7.2|473|137|b||
libpmem1|1.13.1-1.1ubuntu2|377|85||libdaxctl1 libndctl6|
libpmemobj1|1.13.1-1.1ubuntu2|309|116||libpmem1 libdaxctl1 libndctl6|
libpmix-dev|5.0.1-4.1build1|11054|4018|u|libpmix2t64 libevent-dev libhwloc-dev zlib1g-dev|
libpmix2t64|5.0.1-4.1build1|2266|697|u|libevent-pthreads-2.1-7t64 libhwloc15 libmunge2 libhwloc-plugins|
libpng-dev|1.6.43-5ubuntu0.7|759|265||zlib1g-dev|PNG library - development (version 1.6)
libpng16-16t64|1.6.43-5ubuntu0.7|331|189|b||
libpocketsphinx3|0.8.0+real5prealpha+1-15ubuntu5|306|133|u|libsphinxbase3t64|
libpocl2-common|5.0-2.1build3|1030|83|u||
libpocl2t64|5.0-2.1build3|83673|16213|u|libpocl2-common clang-16 libclang-cpp16t64 libhwloc15 libllvm16t64|
libpolkit-agent-1-0|124-2ubuntu1.24.04.4|77|17|b||
libpolkit-gobject-1-0|124-2ubuntu1.24.04.4|156|50|b||
libpoppler134|24.02.0-1ubuntu9.11|3618|1118||libfontconfig1 libfreetype6 libjpeg8 liblcms2-2 libopenjp2-7 libtiff6|
libpopt0|1.19+dfsg-1ubuntu0.1|120|29|b||
libpostproc57|7:6.1.1-3ubuntu5|149|50|u|libavutil58|
libpotrace0|1.16-2build1|49|18|u||
libpq-dev|16.16-0ubuntu0.24.04.1|599|152||libpq5 libssl-dev|header files for libpq5 (PostgreSQL library)
libpq5|16.16-0ubuntu0.24.04.1|444|155|||
libproc-processtable-perl|0.636-1build3|107|36|b||
libproc2-0|2:4.0.4-4ubuntu3.3|235|59|b||
libproj25|9.4.0-1build2|4068|1396|u|proj-data libtiff6|Cartographic projection library
libprotobuf-c1|1.4.1-1ubuntu4|57|21|b||
libprotobuf-dev|3.21.12-8.2ubuntu0.4|11996|1413||zlib1g-dev libprotobuf32t64 libprotobuf-lite32t64|protocol buffers C++ library (development files) and proto files
libprotobuf-lite32t64|3.21.12-8.2ubuntu0.4|858|239|||
libprotobuf32t64|3.21.12-8.2ubuntu0.4|3011|923|||
libprotoc32t64|3.21.12-8.2ubuntu0.4|2276|683||libprotobuf32t64|
libpsl5t64|0.21.2-1.1build1|99|57|b||
libpsm-infinipath1|3.3+20.604758e7-6.3build1|442|178|u||
libpsm2-2|11.2.185-2build1|441|194|u||
libptexenc1|2023.20230311.66589-9build3|108|40||libkpathsea6|
libpthread-stubs0-dev|0.4-1build3|17|5|||
libpulse0|1:16.1+dfsg1-2ubuntu10.1|923|292||libasyncns0 libsndfile1 libx11-xcb1|
libpython3-dev|3.12.3-0ubuntu2.1|37|10||libpython3.12-dev|header files and a static library for Python (default)
libpython3-stdlib|3.12.3-0ubuntu2.1|27|10|b||
libpython3.12-dev|3.12.3-1ubuntu0.19|29028|5677||libexpat1-dev zlib1g-dev|
libpython3.12-minimal|3.12.3-1ubuntu0.19|5207|845|b||
libpython3.12-stdlib|3.12.3-1ubuntu0.19|9037|2073|b||
libpython3.12-testsuite|3.12.3-1ubuntu0.19|27719|4655|u|net-tools|
libpython3.12t64|3.12.3-1ubuntu0.19|8932|2339|b||
libqhull-r8.0|2020.2-6build1|528|193|u||calculate convex hulls and related structures (reentrant shared library)
libqmi-glib5|1.35.2-0ubuntu2|4340|884|b||
libqmi-proxy|1.35.2-0ubuntu2|33|6|b||
libqmi-utils|1.35.2-0ubuntu2|807|201|b||
libqrtr-glib0|1.2.2-1ubuntu4|60|18|b||
libqt5core5t64|5.15.13+dfsg-1ubuntu1|6054|2011|u|libdouble-conversion3 libpcre2-16-0|Qt 5 core module
libqt5dbus5t64|5.15.13+dfsg-1ubuntu1|760|220|u|libqt5core5t64|Qt 5 D-Bus module
libqt5gui5t64|5.15.13+dfsg-1ubuntu1|12859|3748|u|fontconfig libegl1 libfontconfig1 libfreetype6 libgbm1 libgl1 libharfbuzz0b libice6 libinput10 libjpeg8 libmd4c0 libmtdev1t64 libqt5core5t64 libqt5dbus5t64 libqt5network5t64 libsm6 libx11-xcb1 libxcb-glx0 libxcb-icccm4 libxcb-image0 libxcb-keysyms1 libxcb-randr0 libxcb-render-util0 libxcb-render0 libxcb-shape0 libxcb-shm0 libxcb-sync1 libxcb-xfixes0 libxcb-xinerama0 libxcb-xinput0 libxcb-xkb1 libxkbcommon-x11-0 libxrender1|Qt 5 GUI module
libqt5network5t64|5.15.13+dfsg-1ubuntu1|2500|723|u|libqt5core5t64 libqt5dbus5t64|Qt 5 network module
libqt5opengl5t64|5.15.13+dfsg-1ubuntu1|558|150|u|libqt5core5t64 libqt5gui5t64 libqt5widgets5t64|Qt 5 OpenGL module
libqt5test5t64|5.15.13+dfsg-1ubuntu1|506|148|u|libqt5core5t64|Qt 5 test module
libqt5widgets5t64|5.15.13+dfsg-1ubuntu1|7514|2561|u|libqt5core5t64 libqt5gui5t64|Qt 5 widgets module
libquadmath0|14.2.0-4ubuntu2~24.04.2|300|153|||
librabbitmq4|0.11.0-1ubuntu0.2|111|38|||
librados2|19.2.3-0ubuntu0.24.04.3|15658|4041||libboost-iostreams1.83.0 libboost-thread1.83.0 librdmacm1t64|
libraqm0|0.10.1-1build1|47|16||libfreetype6 libharfbuzz0b|Library for complex text layout
librav1e0|0.7.1-2|3237|1022|u||
libraw1394-11|2.1.2-2build3|83|26|||
libraw23t64|0.21.2-2.1ubuntu0.24.04.2|2370|379||libgomp1 libjpeg8 liblcms2-2|
librbd1|19.2.3-0ubuntu0.24.04.3|14793|3413||librados2 libpmem1 libpmemobj1|
librdmacm-dev|50.0-2ubuntu0.2|327|128||libibverbs-dev librdmacm1t64|Development files for the librdmacm library
librdmacm1t64|50.0-2ubuntu0.2|208|71|||
libreadline-dev|8.2-4build1|795|167||libncurses-dev|GNU readline and history libraries, development files
libreadline8t64|8.2-4build1|467|153|b||
libregexp-assemble-perl|0.38-2|228|69|u||
libreiserfscore0t64|1:3.6.27-7.1build1|184|76|b||
librhash0|1.4.3-3build1|230|129|||
librist4|0.2.10+dfsg-2|187|75|u|libcjson1 libmbedcrypto7t64|
librsvg2-2|2.58.0+dfsg-1ubuntu0.1|6631|2141||libcairo-gobject2 libcairo2 libgdk-pixbuf-2.0-0 libpango-1.0-0 libpangocairo-1.0-0|
librtmp1|2.4+20151223.gitfa8646d.1-2build7|137|56|b||
librttopo1|1.1.0-3build2|483|191|u|libgeos-c1t64|Tuscany Region topology library
librubberband2|3.3.0+dfsg-2build1|335|130|u|libfftw3-double3 libsamplerate0|
libruby|1:3.2~ubuntu1|12|5||libruby3.2|
libruby3.2|3.2.3-1ubuntu0.24.04.9|25617|5345||rake ruby-net-telnet ruby-xmlrpc ruby-webrick ruby-sdbm|
libsamplerate0|0.2.2-4build1|1483|1344|||
libsasl2-2|2.1.28+dfsg1-5ubuntu3.2|148|53|b||
libsasl2-modules|2.1.28+dfsg1-5ubuntu3.2|294|70|b||
libsasl2-modules-db|2.1.28+dfsg1-5ubuntu3.2|75|21|b||
libscalar-list-utils-perl|1:1.63-1build3|148|56|ub||
libsctp1|1.0.19+dfsg-2build1|36|9|||
libsdl2-2.0-0|2.30.0+dfsg-1ubuntu3.1|1983|686||libasound2t64 libdecor-0-0 libgbm1 libpulse0 libsamplerate0 libwayland-client0 libwayland-cursor0 libwayland-egl1 libxcursor1 libxfixes3 libxi6 libxrandr2 libxss1|
libseccomp2|2.5.5-1ubuntu3.1|143|50|b||
libselinux1|3.5-2ubuntu2.1|200|80|b||
libsemanage-common|3.5-1build5|26|10|b||
libsemanage2|3.5-1build5|288|93|b||
libsensors-config|1:3.6.0-9build1|25|6|b||
libsensors5|1:3.6.0-9build1|79|27|b||
libsentencepiece-dev|0.2.0-1build1|60|11|u|libsentencepiece0|Header files of SentencePiece
libsentencepiece0|0.2.0-1build1|2605|848|u||
libsepol2|3.5-2build1|751|303|b||
libserd-0-0|0.32.2-1|115|44|u||
libsframe1|2.42-4ubuntu2.12|129|17|||
libsgutils2-1.46-2|1.46-3ubuntu4.1|287|95|b||
libsharpyuv-dev|1.3.2-0.4build3|60|16||libsharpyuv0|
libsharpyuv0|1.3.2-0.4build3|44|16|||
libshine3|3.1.1-2build1|59|23|u||
libsigc++-2.0-0v5|2.12.1-2|56|13|||
libsigsegv2|2.14-1ubuntu2|47|15|b||
libslang2|2.3.3-3ubuntu0.1|2376|506|b||
libslirp0|4.7.0-1ubuntu3.1|157|64|||
libslurm40t64|23.11.4-1.2ubuntu5|1555|553|u||
libsm6|2:1.2.3-1build3|53|16||libice6|X11 Session Management library
libsmartcols1|2.39.3-9ubuntu6.7|172|67|b||
libsnappy1v5|1.1.10-1build1|89|29|||
libsndfile1|1.2.2-1ubuntu5.24.04.3|570|210||libflac12t64 libmp3lame0 libmpg123-0t64 libogg0 libopus0 libvorbis0a libvorbisenc2|Library for reading/writing audio files
libsndfile1-dev|1.2.2-1ubuntu5.24.04.3|1228|290||libflac-dev libmpg123-dev libopus-dev libsndfile1 libvorbis-dev|Development files for libsndfile; a library for reading/writing audio files
libsndio7.0|1.9.0-0.3build3|88|30|u|libasound2t64|
libsocket++1|1.12.13+git20131030.5d039ba-1build1|484|84|u||lightweight convenience library to handle low level BSD sockets in C++ - libs
libsodium23|1.0.18-1ubuntu0.24.04.1|401|161|b||
libsord-0-0|0.16.16-2build1|54|16|u|libserd-0-0 libzix-0-0|
libsort-naturally-perl|1.03-4|40|13|b||
libsource-highlight-common|3.1.9-4.3build1|305|64|||
libsource-highlight4t64|3.1.9-4.3build1|745|258||libsource-highlight-common|
libsox-fmt-alsa|14.4.2+git20190427-4build4|52|11|u|libasound2t64 libsox3|
libsox-fmt-base|14.4.2+git20190427-4build4|380|34|u|libflac12t64 libgsm1 libogg0 libopencore-amrnb0 libopencore-amrwb0 libsndfile1 libsox3 libvorbis0a libvorbisenc2 libvorbisfile3 libwavpack1|
libsox3|14.4.2+git20190427-4build4|568|240|u|libgomp1 libgsm1 libltdl7|
libsoxr0|0.1.3-4build3|209|80|u|libgomp1|
libspatialite8t64|5.1.0-3build1|7731|1919|u|libfreexl1 libgeos-c1t64 libminizip1t64 libproj25 librttopo1|Geospatial extension for SQLite - libraries
libspeex1|1.2.1-2ubuntu2.24.04.2|134|60|||
libsphinxbase3t64|0.8+5prealpha+1-17build2|318|126|u|libblas3 liblapack3 libpulse0|
libsqlite3-0|3.45.1-1ubuntu2.12|1733|703|b||
libsqlite3-dev|3.45.1-1ubuntu2.12|3326|912||libc6-dev|SQLite 3 development files
libsratom-0-0|0.6.16-1build1|60|17|u|libserd-0-0 libsord-0-0|
libsrt1.5-gnutls|1.5.3-1build2|820|316|u||
libss2|1.47.0-2.4~exp1ubuntu4.1|69|17|b||
libssh-4|0.10.6-2ubuntu0.6|502|191|b||
libssh-gcrypt-4|0.10.6-2ubuntu0.6|613|227|||
libssh2-1t64|1.11.0-4.1ubuntu0.24.04.4|420|121|||
libssl-dev|3.0.13-0ubuntu3.18|13010|2410|||Secure Sockets Layer toolkit - development files
libssl3t64|3.0.13-0ubuntu3.18|6615|1945|b||
libstd-rust-1.75|1.75.0+dfsg0ubuntu1-0ubuntu7.4|78285|20155||libllvm17t64|
libstd-rust-dev|1.75.0+dfsg0ubuntu1-0ubuntu7.4|177671|40801||libstd-rust-1.75|
libstdc++-13-dev|13.3.0-6ubuntu2~24.04.2|21662|2420||gcc-13-base libgcc-13-dev libc6-dev|
libstdc++6|14.2.0-4ubuntu2~24.04.2|3110|792|b||
libstemmer0d|2.2.0-4build1|842|161|b||
libsubid4|1:4.13+dfsg1-4ubuntu3.4|69|24|||
libsuperlu6|6.0.1+dfsg1-1build1|467|180|u|libblas3|Direct solution of large, sparse systems of linear equations
libsvtav1enc1d1|1.7.0+dfsg-2build1|7049|2425|u||
libswresample4|7:6.1.1-3ubuntu5|197|64|u|libavutil58 libsoxr0|
libswscale7|7:6.1.1-3ubuntu5|689|193|u|libavutil58|
libsyn123-0t64|1.32.5-1ubuntu1.1|219|95|||
libsynctex2|2023.20230311.66589-9build3|175|60|||
libsystemd-shared|255.4-1ubuntu8.19|5877|2078|b||
libsystemd0|255.4-1ubuntu8.19|1028|437|b||
libsz2|1.1.2-1build1|28|5|u|libaec0|
libtalloc2|2.4.2-1ubuntu0.1|84|28|||
libtasn1-6|4.19.0-3ubuntu0.24.04.2|122|44|b||
libtasn1-6-dev|4.19.0-3ubuntu0.24.04.2|268|91|||
libtbb12|2021.11.0-2ubuntu2|277|107|u|libtbbmalloc2 libtbbbind-2-5|parallelism library for C++ - runtime files
libtbbbind-2-5|2021.11.0-2ubuntu2|48|17|u|libhwloc15|parallelism library for C++ - runtime files
libtbbmalloc2|2021.11.0-2ubuntu2|167|61|u||parallelism helper library for C++ - runtime files
libtcl8.6|8.6.14+dfsg-1build1|4085|988|b||
libtcmalloc-minimal4t64|2.15-3build1|336|89|||efficient thread-caching malloc
libteckit0|2.5.12+ds1-1|2682|411|u||
libterm-readkey-perl|2.38-2build4|70|23|b||
libtermkey1|0.22-1|63|19|u|libunibilium4|
libtesseract5|5.3.4-1build5|3162|1291|u|libgomp1 liblept5|
libtexlua53-5|2023.20230311.66589-9build3|295|123|||
libtext-charwidth-perl|0.04-11build3|41|9|b||
libtext-iconv-perl|1.7-8build3|47|13|b||
libtext-wrapi18n-perl|0.06-10|24|8|b||
libthai-data|0.1.29-2build1|587|158|||
libthai0|0.1.29-2build1|91|19||libthai-data libdatrie1|
libtheora0|1.1.1+dfsg.1-16.1build3|656|211||libcairo2 libogg0|
libtiff-dev|4.5.1+git230720-4ubuntu2.7|1156|340||libc6-dev libjbig-dev libjpeg-dev liblzma-dev libzstd-dev libwebp-dev libtiff6 libtiffxx6 zlib1g-dev libdeflate-dev liblerc-dev|Tag Image File Format library (TIFF), development files
libtiff6|4.5.1+git230720-4ubuntu2.7|590|201||libdeflate0 libjbig0 libjpeg8 liblerc4 libwebp7|
libtiffxx6|4.5.1+git230720-4ubuntu2.7|35|6||libtiff6|
libtime-duration-perl|1.21-2|34|12|||
libtimedate-perl|2.3300-2|123|34|||
libtinfo6|6.4+20240113-1ubuntu2.2|556|108|b||
libtirpc-common|1.3.4+ds-1.1build1|29|8|b||
libtirpc3t64|1.3.4+ds-1.1build1|217|83|b||
libtk8.6|8.6.14-1build1|2365|779||libfontconfig1 libxft2 libxss1|
libtool|2.4.7-7build1|1213|166||gcc cpp libc6-dev autotools-dev|Generic library support script
libtraceevent1|1:1.8.2-1ubuntu2.1|179|55|b||
libtraceevent1-plugin|1:1.8.2-1ubuntu2.1|198|20|b||
libtracefs1|1.8.0-1ubuntu1|173|65|b||
libtree-sitter0|0.20.8-2|198|89|u||
libtsan2|14.2.0-4ubuntu2~24.04.2|8902|2772|||
libtss2-esys-3.0.2-0t64|4.0.1-7.1ubuntu5.1|579|145|b||
libtss2-mu-4.0.1-0t64|4.0.1-7.1ubuntu5.1|307|63|b||
libtss2-sys1t64|4.0.1-7.1ubuntu5.1|165|36|b||
libtss2-tcti-cmd0t64|4.0.1-7.1ubuntu5.1|60|16|b||
libtss2-tcti-device0t64|4.0.1-7.1ubuntu5.1|55|15|b||
libtss2-tcti-mssim0t64|4.0.1-7.1ubuntu5.1|59|15|b||
libtss2-tcti-swtpm0t64|4.0.1-7.1ubuntu5.1|59|15|b||
libtwolame0|0.4.0-2build3|151|52|||
libubsan1|14.2.0-4ubuntu2~24.04.2|3364|1184|||
libuchardet0|0.0.8-1build1|207|75|b||
libucx0|1.16.0+ds-5ubuntu1|3091|1140|u|libamdhip64-5 librdmacm1t64|
libudev-dev|255.4-1ubuntu8.19|195|22|||libudev development files
libudev1|255.4-1ubuntu8.19|317|178|b||
libudfread0|1.1.2-1build1|59|19|u||
libudisks2-0|2.10.1-6ubuntu1.5|891|175|b||
libunbound8|1.19.2-1ubuntu3.12|1086|450||libevent-2.1-7t64|
libunibilium4|2.1.0-3|95|26|u||
libunibreak5|5.1-2build1|150|25|u||
libunistring5|1.1-2build1.1|1757|536|b||
libunwind-dev|1.6.2-3build1.1|6040|1906||liblzma-dev|
libunwind8|1.6.2-3build1.1|187|55|b||
liburcu8t64|0.14.0-3.1build1|341|63|b||
liburing2|2.5-1build1|96|21|||
liburiparser1|0.9.7+dfsg-2build1|107|36|u||URI parsing library compliant with RFC 3986
libusb-1.0-0|2:1.0.27-1|137|54|b||
libusbredirparser1t64|0.13.0-2.1build1|58|17|||
libutempter0|1.2.1-3build1|51|10|b||
libuuid1|2.39.3-9ubuntu6.7|85|37|b||
libuutil3linux|2.2.2-0ubuntu9.5|151|53|||
libuv1-dev|1.48.0-1.1build1|638|136|||
libuv1t64|1.48.0-1.1build1|264|97|b||
libva-drm2|2.20.0-2ubuntu0.2|45|7|u|libva2|
libva-x11-2|2.20.0-2ubuntu0.2|57|12|u|libva2 libx11-xcb1 libxcb-dri3-0 libxfixes3|
libva2|2.20.0-2ubuntu0.2|219|66|u||
libvdpau1|1.5-2build1|107|28|||
libversion-perl|1:0.9930-1build3|137|49|ub||
libvidstab1.1|1.1.0-2build1|92|39|u|libgomp1|
libvirt-clients|10.0.0-2ubuntu8.20|1246|438||libvirt0|
libvirt-daemon|10.0.0-2ubuntu8.20|1726|432||libvirt-daemon-driver-qemu libvirt0 libpciaccess0|
libvirt-daemon-config-network|10.0.0-2ubuntu8.20|23|3||libvirt0|
libvirt-daemon-config-nwfilter|10.0.0-2ubuntu8.20|48|6||libvirt0|
libvirt-daemon-driver-qemu|10.0.0-2ubuntu8.20|2083|741||libvirt0|
libvirt-daemon-system|10.0.0-2ubuntu8.20|339|50||libvirt-clients libvirt-daemon libvirt-daemon-config-network libvirt-daemon-config-nwfilter libvirt-daemon-system-systemd libvirt0|Libvirt daemon configuration files
libvirt-daemon-system-systemd|10.0.0-2ubuntu8.20|13|1||libvirt0 systemd-container|
libvirt0|10.0.0-2ubuntu8.20|6144|1832||libyajl2|
libvolume-key1|0.3.12-7build2|172|40|b||
libvorbis-dev|1.3.7-1build3|1695|342||libogg-dev libvorbis0a libvorbisenc2 libvorbisfile3|
libvorbis0a|1.3.7-1build3|204|98||libogg0|
libvorbisenc2|1.3.7-1build3|698|81||libvorbis0a|
libvorbisfile3|1.3.7-1build3|53|17||libogg0 libvorbis0a|
libvpl2|2023.3.0-1build1|288|100|u|libdrm-intel1 libwayland-client0|
libvpx9|1.14.0-1ubuntu2.3|3349|1143|||
libvterm0|0.3.3-2build1|93|36|u||
libvtk9.1t64|9.1.0+really9.1.0+dfsg2-7.1build3|107956|20253|u|libdouble-conversion3 libfreetype6 libgl2ps1.4 libglew2.2 libglx0 libhdf5-103-1t64 libjpeg8 libjsoncpp25 libnetcdf19t64 libogg0 libopengl0 libopenmpi3t64 libproj25 libtbb12 libtheora0 libtiff6 libtk8.6|VTK libraries
libvulkan1|1.3.275.0-1build1|530|142|||
libwacom-common|2.10.0-2|920|64|||Wacom model feature query library (common files)
libwacom9|2.10.0-2|73|24||libwacom-common|Wacom model feature query library
libwavpack1|5.6.0-1build1|203|85|||
libwayland-client0|1.22.0-2.1build1|82|26|||
libwayland-cursor0|1.22.0-2.1build1|51|10||libwayland-client0|
libwayland-egl1|1.22.0-2.1build1|31|6|||
libwbclient0|2:4.19.5+dfsg-4ubuntu9.12|152|76|||
libwebp-dev|1.3.2-0.4build3|1589|367||libwebp7 libwebpdemux2 libwebpmux3 libwebpdecoder3 libsharpyuv-dev|Lossy compression of digital photographic images
libwebp7|1.3.2-0.4build3|504|230||libsharpyuv0|
libwebpdecoder3|1.3.2-0.4build3|268|114|||
libwebpdemux2|1.3.2-0.4build3|44|12||libwebp7|
libwebpmux3|1.3.2-0.4build3|72|26||libwebp7|
libwrap0|7.6.q-33|107|48|b||
libx11-6|2:1.8.7-1ubuntu0.1|1367|653|b||
libx11-data|2:1.8.7-1ubuntu0.1|1343|116|b||
libx11-dev|2:1.8.7-1ubuntu0.1|2481|732||libxau-dev libxdmcp-dev x11proto-dev xtrans-dev libxcb1-dev|
libx11-xcb1|2:1.8.7-1ubuntu0.1|74|8|||
libx264-164|2:0.164.3108+git31e19f9-1|1860|604|u||
libx265-199|3.5-2build1|16098|1226|u||
libxapian30|1.4.22-1build1|2057|716|u||
libxau-dev|1:1.0.9-1build6|51|10||x11proto-dev|
libxau6|1:1.0.9-1build6|33|7|b||
libxaw7|2:1.0.14-1build2|491|187||libxmu6 libxpm4 libxt6t64|
libxcb-damage0|1.15-1ubuntu2|30|5|||
libxcb-dri3-0|1.15-1ubuntu2|40|7|||
libxcb-glx0|1.15-1ubuntu2|148|25|||
libxcb-icccm4|0.4.1-1.1build3|57|11|||utility libraries for X C Binding -- icccm
libxcb-image0|0.4.0-2build1|36|11||libxcb-shm0 libxcb-util1|utility libraries for X C Binding -- image
libxcb-keysyms1|0.4.0-1build4|41|8|||utility libraries for X C Binding -- keysyms
libxcb-present0|1.15-1ubuntu2|30|6|||
libxcb-randr0|1.15-1ubuntu2|96|18|||
libxcb-render-util0|0.3.9-1build4|50|10||libxcb-render0|utility libraries for X C Binding -- render-util
libxcb-render0|1.15-1ubuntu2|80|16|||
libxcb-shape0|1.15-1ubuntu2|31|6|||
libxcb-shm0|1.15-1ubuntu2|30|6|||
libxcb-sync1|1.15-1ubuntu2|53|9|||
libxcb-util1|0.4.0-1build3|47|11|||utility libraries for X C Binding -- atom, aux and event
libxcb-xfixes0|1.15-1ubuntu2|55|10|||
libxcb-xinerama0|1.15-1ubuntu2|31|6|||X C Binding, xinerama extension
libxcb-xinput0|1.15-1ubuntu2|153|34|||X C Binding, xinput extension
libxcb-xkb1|1.15-1ubuntu2|151|32|||
libxcb1|1.15-1ubuntu2|196|48|b||
libxcb1-dev|1.15-1ubuntu2|677|86||libpthread-stubs0-dev libxau-dev libxdmcp-dev|
libxcomposite1|1:0.4.5-1build3|30|6|||
libxcursor1|1:1.2.1-1build1|58|21||libxfixes3 libxrender1|
libxdamage1|1:1.1.6-1build1|29|6|||
libxdmcp-dev|1:1.1.3-0ubuntu6|65|27||x11proto-core-dev|
libxdmcp6|1:1.1.3-0ubuntu6|41|10|b||
libxerces-c3.2t64|3.2.4+debian-1.2ubuntu2|3436|920|u||validating XML parser library for C++
libxext-dev|2:1.3.4-1build2|306|83||x11proto-dev libx11-dev|
libxext6|2:1.3.4-1build2|103|30|b||X11 miscellaneous extension library
libxfixes3|1:6.0.0-2build1|44|11|||
libxfont2|1:2.0.6-1+deb13u1build0.24.04.2|205|94||libfontenc1 libfreetype6|
libxft-dev|2.3.6-1build1|274|64||libxft2 libc6-dev libfontconfig1-dev libfreetype-dev libx11-dev libxrender-dev zlib1g-dev|
libxft2|2.3.6-1build1|118|45||libfontconfig1 libfreetype6 libxrender1|
libxi6|2:1.8.1-1ubuntu0.2|100|34|||
libxinerama1|2:1.1.4-3build1|31|6|||
libxkbcommon-x11-0|1.6.0-1build1|57|15||libxcb-xkb1|
libxkbcommon0|1.6.0-1build1|309|122|b||
libxkbfile1|1:1.1.0-1build4|172|70|||
libxml2|2.9.14+dfsg-1.3ubuntu3.10|2080|764|b||
libxml2-dev|2.9.14+dfsg-1.3ubuntu3.10|3269|781||libicu-dev|GNOME XML library - development files
libxmlb2|0.3.24-1~ubuntu0.24.04.1|192|68|b||
libxmlsec1-dev|1.2.39-5build2|3021|435||libc6-dev libgcrypt20-dev libgnutls28-dev libnss3-dev libssl-dev libxml2-dev libxmlsec1t64-gcrypt libxmlsec1t64-gnutls libxmlsec1t64-nss libxslt1-dev|Development files for the XML security library
libxmlsec1t64|1.2.39-5build2|483|153|b||
libxmlsec1t64-gcrypt|1.2.39-5build2|165|43|||
libxmlsec1t64-gnutls|1.2.39-5build2|132|35||libxmlsec1t64-gcrypt|
libxmlsec1t64-nss|1.2.39-5build2|228|63|||
libxmlsec1t64-openssl|1.2.39-5build2|310|84|b||
libxmu6|2:1.1.3-3build2|125|48||libxt6t64|
libxmuu1|2:1.1.3-3build2|39|9|b||
libxnvctrl0|510.47.03-0ubuntu4.24.04.1|57|13|||
libxpm4|1:3.5.17-1ubuntu0.24.04.2|92|37|||
libxrandr2|2:1.5.2-2build1|66|20||libxrender1|
libxrender-dev|1:0.9.10-1.1ubuntu0.1|96|26||libxrender1 libx11-dev x11proto-render-dev x11proto-core-dev|
libxrender1|1:0.9.10-1.1ubuntu0.1|58|19|||X Rendering Extension client library
libxshmfence1|1.3-1build5|30|5|||
libxslt1-dev|1.1.39-0exp1ubuntu0.24.04.3|818|92||libxml2-dev|
libxslt1.1|1.1.39-0exp1ubuntu0.24.04.3|417|168|b||
libxss-dev|1:1.2.3-1build3|51|12||libxss1 libx11-dev libxext-dev x11proto-scrnsaver-dev|
libxss1|1:1.2.3-1build3|31|7||x11-common|
libxt6t64|1:1.2.1-1.2build1|459|171||libice6 libsm6|
libxtables12|1.8.10-3ubuntu2|103|36|b||
libxtst6|2:1.2.3-1.1ubuntu0.1|46|13||x11-common|
libxv1|2:1.0.11-1.1build1|38|11|||
libxvidcore4|2:1.3.7-1build1|673|219|u||
libxxf86vm1|1:1.1.4-1build4|37|9|||
libxxhash0|0.8.2-2build1|90|24|b||
libyajl2|2.1.0-5build1|62|20|||
libyaml-0-2|0.2.5-1build1|143|51|b||
libyaml-dev|0.2.5-1build1|249|62|||Fast YAML 1.1 parser and emitter library (development)
libzfs4linux|2.2.2-0ubuntu9.5|648|226||libnvpair3linux libuutil3linux|
libzimg2|3.0.5+ds1-1build1|827|254|u||
libzix-0-0|0.4.2-2build1|71|24|u||
libzmq5|4.3.5-1build2|698|260|u|libnorm1t64 libpgm-5.3-0t64|
libzpool5linux|2.2.2-0ubuntu9.5|4206|1397||libnvpair3linux|
libzstd-dev|1.5.5+dfsg2-2ubuntu0.1|1239|364|||
libzstd1|1.5.5+dfsg2-2ubuntu0.1|762|300|b||
libzvbi-common|0.2.42-2|161|42|u||
libzvbi0t64|0.2.42-2|689|261|u|libzvbi-common|
libzzip-0-13t64|0.13.72+dfsg.1-1.2build1|126|28|u||
links|2.29-1build6|2326|754|u|liblz1|Web browser running in text mode
linux-base|4.5ubuntu9+24.04.2|345|20|b||
linux-headers-6.8.0-163|6.8.0-163.163|84769|13841|||
linux-headers-6.8.0-163-generic|6.8.0-163.163|29188|3935||linux-headers-6.8.0-163|
linux-headers-generic|6.8.0-163.163|18|12||linux-headers-6.8.0-163-generic|Generic Linux kernel headers
linux-libc-dev|6.8.0-163.163|7900|1717|||
linux-tools-6.8.0-163|6.8.0-163.163|19745|5460||linux-tools-common|
linux-tools-6.8.0-163-generic|6.8.0-163.163|942|2||linux-tools-6.8.0-163|
linux-tools-common|6.8.0-163.163|1257|557||hwdata|Linux kernel version specific tools for version 6.8.0
linux-tools-generic|6.8.0-163.163|18|12||linux-tools-6.8.0-163-generic|Generic Linux kernel tools
lld|1:18.0-59~exp2|20|5|u|lld-18|LLVM-based linker
lld-18|1:18.1.3-1ubuntu1|5148|1372|u|libllvm18|
llvm|1:18.0-59~exp2|110|4|u|llvm-runtime llvm-18|Low-Level Virtual Machine (LLVM)
llvm-16-linker-tools|1:16.0.6-23ubuntu4|4105|1301|u|libllvm16t64|
llvm-18|1:18.1.3-1ubuntu1|117229|25291|u|llvm-18-runtime llvm-18-linker-tools libllvm18 libpfm4|
llvm-18-linker-tools|1:18.1.3-1ubuntu1|4104|1314|u|libllvm18|
llvm-18-runtime|1:18.1.3-1ubuntu1|1643|538|u|libllvm18|
llvm-runtime|1:18.0-59~exp2|16|5|u|llvm-18-runtime|
lm-sensors|1:3.6.0-9build1|378|90|u||utilities to read temperature/voltage/fan sensors
lmod|8.6.19-1|1373|207|u|lua-filesystem lua-json lua-posix lua-term lua5.3|Lua based environment modules
locales|2.39-0ubuntu8.13|16716|4232|b||GNU C Library: National Language (locale) data [support]
login|1:4.13+dfsg1-4ubuntu3.4|884|203|b||
logrotate|3.21.0-2build1|145|52|b||Log rotation utility
logsave|1.47.0-2.4~exp1ubuntu4.1|51|23|b||
lolcat|100.0.1-3|44|8|u|ruby ruby-paint ruby-optimist|colorful 'cat'
lsb-base|11.6|12|5|b||
lsb-release|12.0-2|17|7|b||Linux Standard Base version reporting utility (minimal implementation)
lshw|02.19.git.2021.06.19.996aaad9c7-2ubuntu0.24.04.1|974|334|b||information about hardware configuration
lsof|4.95.0-1build3|475|247|b||utility to list open files
lsscsi|0.32-1build1|116|48|||list all SCSI devices (or hosts) currently on system
lto-disabled-list|47|41|12|||
ltrace|0.7.3-6.4ubuntu3|382|134|u||Tracks runtime library calls in dynamically linked programs
lua-bit32|5.3.0-4|48|11|u||
lua-filesystem|1.8.0-3|118|13|u||
lua-json|1.3.4-2|157|29|u|lua-lpeg|
lua-lpeg|1.0.2-2|250|39|u||
lua-luv|1.48.0-2-2build1|812|137|u||
lua-posix|36.2.1-2|2667|170|u|lua-bit32|
lua-term|0.07-1|122|7|u||
lua5.3|5.3.6-2build2|416|145|u||
lua5.4|5.4.6-3build2|458|159|u||Simple, extensible, embeddable programming language
lvm2|2.03.16-3ubuntu3.2|4005|1186|b||Linux Logical Volume Manager
lxd-agent-loader|0.7ubuntu0.1|25|5|b||
lxd-installer|4ubuntu0.1|22|4|b||
lynx|2.9.0rel.0-2build2|1984|715|u|lynx-common|classic non-graphical (text-mode) web browser
lynx-common|2.9.0rel.0-2build2|3617|1006|u||
lz4|1.9.4-1build1.1|232|94|u||Fast LZ compression algorithm library - tool
lzop|1.04-2build3|157|82|||fast compression program
m4|1.4.19-4build1|624|244|||
make|4.3-4.1build2|404|180|||utility for directing compilation
man-db|2.12.0-4build2|2928|1237|b||tools for reading manual pages
manpages|6.7-2|1672|1384|b||
mawk|1.3.4.20240123-1build1|273|127|b||Pattern scanning and text processing language
mc|3:4.8.30-1ubuntu0.1|1555|559|u|libssh2-1t64 mc-data|Midnight Commander - a powerful file manager
mc-data|3:4.8.30-1ubuntu0.1|6278|1397|u||
mdadm|4.3-1ubuntu2.1|1130|464|b||tool for managing Linux MD devices (software RAID)
media-types|10.1.0|93|27|b||
memcached|1.6.24-1ubuntu0.3|592|214||libevent-2.1-7t64|High-performance in-memory object caching system
memtester|4.6.0-1|52|17|u||Utility for testing the memory subsystem
mesa-libgallium|25.2.8-0ubuntu0.24.04.5|42585|10789||libdrm-intel1 libllvm20 libx11-xcb1 libxcb-dri3-0 libxcb-present0 libxcb-randr0 libxcb-sync1 libxcb-xfixes0 libxshmfence1|
mesa-utils|9.0.0-2|2150|1051|u|mesa-utils-bin|Miscellaneous Mesa utilities -- symlinks
mesa-utils-bin|9.0.0-2|866|164|u|libdecor-0-0 libegl1 libgl1 libgles2 libvulkan1 libwayland-client0 libwayland-egl1 libxkbcommon-x11-0|
meson|1.3.2-1ubuntu1|3759|604|u|ninja-build|high-productivity build system
modemmanager|1.23.4-0ubuntu2|4640|1065|b||
moreutils|0.69-1|231|56|u|libipc-run-perl libtime-duration-perl libtimedate-perl|additional Unix utilities
mosh|1.4.0-1ubuntu3|625|200||libprotobuf32t64|Mobile shell that supports roaming and intelligent local echo
motd-news-config|13ubuntu10.5|49|4|b||
mount|2.39.3-9ubuntu6.7|349|118|b||
mpi-default-bin|1.15build1|8|2|u|openmpi-bin|
mpi-default-dev|1.15build1|11|3|u|libopenmpi-dev|
mpich|4.2.0-5build3|655|202|u|hwloc-nox libmpich12 libhwloc15 libslurm40t64|Implementation of the MPI Message Passing Interface standard
mtr-tiny|0.95-1.1ubuntu0.1|153|54|b||Full screen ncurses traceroute tool
multipath-tools|0.9.4-5ubuntu8.2|1147|310|b||maintain multipath block device access
munge|0.5.15-4ubuntu0.1|332|102|u|libmunge2|authentication service to create and validate credentials
mysql-client|8.0.46-0ubuntu0.24.04.6|42|9||mysql-client-8.0|MySQL database client (metapackage depending on the latest version)
mysql-client-8.0|8.0.46-0ubuntu0.24.04.6|98|22||mysql-client-core-8.0 mysql-common|
mysql-client-core-8.0|8.0.46-0ubuntu0.24.04.6|60214|2642|||
mysql-common|5.8+1.1.0build1|33|7|||
mysql-server|8.0.46-0ubuntu0.24.04.6|42|10||mysql-server-8.0|MySQL database server (metapackage depending on the latest version)
mysql-server-8.0|8.0.46-0ubuntu0.24.04.6|1557|1444||mysql-common mysql-client-8.0 mysql-server-core-8.0|
mysql-server-core-8.0|8.0.46-0ubuntu0.24.04.6|118393|17620||libevent-pthreads-2.1-7t64 libmecab2 libprotobuf-lite32t64|
nano|7.2-2ubuntu0.2|836|282|b||small, friendly text editor inspired by Pico
nasm|2.16.01-1build1|3327|459|u||General-purpose x86 assembler
ncdu|1.19-0.1|114|51|u||ncurses disk usage viewer
ncurses-base|6.4+20240113-1ubuntu2.2|384|26|b||
ncurses-bin|6.4+20240113-1ubuntu2.2|647|188|b||
ncurses-term|6.4+20240113-1ubuntu2.2|4341|275|b||
needrestart|3.6-7ubuntu4.6|508|49|b||check which daemons need to be restarted after library upgrades
neofetch|7.1.0-4|352|84|u||Shows Linux System Information with Distribution Logo
neovim|0.9.5-6ubuntu2|6775|2233|u|neovim-runtime libluajit-5.1-2 libmsgpackc2 libtermkey1 libtree-sitter0 libunibilium4 libvterm0 lua-luv|heavily refactored vim fork
neovim-runtime|0.9.5-6ubuntu2|21815|4390|u||
net-tools|2.10-0.1ubuntu4.4|792|204|||NET-3 networking toolkit
netbase|6.4|36|13|b||
netcat-openbsd|1.226-1ubuntu2|106|44|b||TCP/IP swiss army knife
netcat-traditional|1.10-48|135|61|u||TCP/IP swiss army knife
netfilter-persistent|1.0.20|40|7|u||
nethogs|0.8.7-2build2|89|35|u||Net top tool grouping bandwidth per process
netplan-generator|1.1.2-8ubuntu1~24.04.3|291|61|b||
netplan.io|1.1.2-8ubuntu1~24.04.3|342|70|b||Declarative network configuration for various backends at runtime
nettle-dev|3.9.1-2.2build1.1|3004|1154||libgmp-dev|
networkd-dispatcher|2.2.4-1|68|16|b||
nfs-common|1:2.6.4-3ubuntu5.1|884|248||libnfsidmap1 rpcbind keyutils|NFS support files common to client and server
nfs-kernel-server|1:2.6.4-3ubuntu5.1|592|169||nfs-common keyutils|support for NFS kernel server
nftables|1.0.9-1ubuntu0.2|181|70|b||
nginx|1.24.0-2ubuntu7.23|1324|526||nginx-common|small, powerful, scalable web/proxy server
nginx-common|1.24.0-2ubuntu7.23|242|46|||
ninja-build|1.11.1-2|355|129|u||small build system closest in spirit to Make
nload|0.7.4-2build3|169|55|u||realtime console network usage monitor
nmap|7.94+git20230807.3be01efb1+dfsg-3build2|4071|1694|u|nmap-common liblinear4 liblua5.4-0 libssh2-1t64|The Network Mapper
nmap-common|7.94+git20230807.3be01efb1+dfsg-3build2|21470|4192|u||
node-abbrev|1.1.1+~1.1.2-1|21|6|u||
node-acorn|8.8.1+ds+~cs25.17.7-2|911|115|u|node-xtend nodejs|
node-agent-base|7.1.0~0~2023071921-5|41|10|u|node-debug|
node-ajv|8.12.0~ds+~2.1.1-4|1368|185|u|node-fast-deep-equal node-json-schema-traverse node-json-stable-stringify node-uri-js nodejs|
node-ajv-keywords|5.1.0-4|226|33|u|node-ajv node-fast-deep-equal|
node-ampproject-remapping|2.2.0+~cs5.15.37-1|689|62|u||
node-ansi-escapes|5.0.0+really.4.3.1-1|26|9|u|nodejs|
node-ansi-regex|5.0.1-1|17|5|u||
node-ansi-styles|6.2.1-2|34|9|u|node-color-convert|
node-anymatch|3.1.3+~cs4.6.1-2|119|31|u|node-normalize-path|
node-aproba|2.0.0-3|19|6|u||
node-archy|1.0.0-6|19|5|u|nodejs|
node-are-we-there-yet|3.0.1+~1.1.0-1|34|9|u|node-delegates node-readable-stream|
node-argparse|2.0.1-2|163|33|u|node-sprintf-js nodejs|
node-arrify|2.0.1-3|15|4|u||
node-assert|2.0.0+~cs3.9.8-2|134|26|u|node-object-assign node-util|
node-async|0.8.0-6|14|3|u|libjs-async|
node-async-each|1.0.3-3|17|4|u||
node-babel-helper-define-polyfill-provider|0.3.3~0~20220913+ds1-1|230|28|u|node-babel7 node-debug node-lodash-packages node-resolve node-semver|
node-babel-plugin-add-module-exports|1.0.4+dfsg1~cs5.8.0-4|33|9|u||
node-babel-plugin-lodash|3.3.4+~cs2.0.1-7|47|11|u|node-babel7 node-glob node-lodash|
node-babel-plugin-polyfill-corejs2|0.3.3~0~20220913+ds1-1|97|17|u|node-babel7 node-babel-helper-define-polyfill-provider node-semver|
node-babel-plugin-polyfill-corejs3|0.6.0~0~20220913+ds1-1|191|30|u|node-babel-helper-define-polyfill-provider node-core-js-compat|
node-babel-plugin-polyfill-regenerator|0.4.1~0~20220913+ds1-1|23|4|u|node-babel-helper-define-polyfill-provider|
node-babel7|7.20.15+ds1+~cs214.269.168-6build1|7257|627|u|node-ampproject-remapping node-babel-plugin-add-module-exports node-babel7-runtime node-babel-plugin-polyfill-corejs2 node-babel-plugin-polyfill-corejs3 node-babel-plugin-polyfill-regenerator node-browserslist node-chalk node-clone-deep node-commander node-convert-source-map node-core-js node-core-js-compat node-core-js-pure node-debug node-esutils node-find-cache-dir node-fs-readdir-recursive node-glob node-globals node-js-tokens node-jsesc node-json5 node-lodash node-lodash-packages node-make-dir node-quick-lru node-regenerator-transform node-regexpu-core node-resolve node-semver node-slash node-source-map node-source-map-support node-to-fast-properties node-v8flags nodejs|
node-babel7-runtime|7.20.15+ds1+~cs214.269.168-6build1|395|43|u|node-regenerator-runtime|
node-balanced-match|2.0.0-1|21|5|u||
node-base64-js|1.5.1+dfsg+~1.3.0-2|27|7|u||
node-binary-extensions|2.2.0-2|17|4|u||
node-brace-expansion|2.0.1+~1.1.0-1|26|8|u|node-balanced-match|
node-braces|3.0.2+~3.0.1-1|58|19|u|node-fill-range|
node-browserslist|4.22.1+~cs6.1.28-1|313|73|u|node-caniuse-lite node-electron-to-chromium node-picocolors nodejs|
node-builtins|5.0.1-1|15|4|u|node-semver|
node-busboy|1.6.0+~cs2.6.0-2|89|17|u||
node-cacache|17.0.3+~cs10.3.7-1|137|34|u|node-chownr node-glob node-graceful-fs node-lru-cache node-minipass node-mkdirp node-move-concurrently node-p-map node-promise-inflight node-rimraf node-semver node-ssri node-unique-filename|
node-camelcase|7.0.0-3|29|6|u||
node-caniuse-lite|1.0.30001571+dfsg+~1.0.5-1|2283|348|u||
node-chalk|5.3.0-1build1|79|19|u|node-ansi-styles node-escape-string-regexp node-supports-color nodejs|
node-chokidar|3.6.0-2|116|33|u|node-anymatch node-async-each node-braces node-glob-parent node-inherits node-is-binary-path node-is-glob node-normalize-path node-path-is-absolute node-readdirp nodejs|
node-chownr|2.0.0-2|18|4|u||
node-chrome-trace-event|1.0.3-2|28|7|u|node-tslib|
node-ci-info|4.0.0+~cs1.1.0-1build2|36|11|u||
node-cjs-module-lexer|1.2.3+dfsg-1|157|32|u||
node-cli-table|0.3.11+~cs0.13.4-3|117|23|u|node-colors node-string-width|
node-cliui|7.0.4+repack+~cs3.1.0-4|54|11|u|node-string-width node-strip-ansi node-wrap-ansi|
node-clone|2.1.2+~2.1.2-1|30|9|u||
node-clone-deep|4.0.1+~cs7.0.2-1|26|7|u|node-for-own node-is-extendable node-is-plain-object node-kind-of|
node-color-convert|2.0.1+~cs2.0.0-2|56|13|u|node-color-name|
node-color-name|1.1.4+~1.1.1-2|26|6|u||
node-colors|1.4.0-4|62|12|u||
node-columnify|1.6.0+~1.5.1-1|48|13|u|node-strip-ansi node-wcwidth.js|
node-commander|9.4.1-1|214|51|u||
node-commondir|1.0.1+~1.0.0-1|18|4|u||
node-concat-stream|2.0.0+~2.0.0-2|25|6|u|node-inherits node-readable-stream node-typedarray|
node-console-control-strings|1.1.0-3|17|6|u||
node-convert-source-map|1.9.0+~1.5.2-1|31|8|u||
node-copy-concurrently|1.0.5-9|24|7|u|node-aproba node-fs-write-stream-atomic node-iferr node-mkdirp node-rimraf node-run-queue|
node-core-js|3.33.2-1build2|4043|270|u||
node-core-js-compat|3.33.2-1build2|688|39|u|node-browserslist node-semver|
node-core-js-pure|3.33.2-1build2|3967|250|u||
node-core-util-is|1.0.3-1|17|4|u||
node-css-loader|6.8.1+~cs14.0.17-1|314|64|u|node-camelcase node-css-selector-tokenizer node-icss-utils node-postcss node-postcss-modules-extract-imports node-postcss-modules-values node-postcss-value-parser node-semver node-util-deprecate webpack|
node-css-selector-tokenizer|0.8.0+~cs4.8.3-1|63|13|u|nodejs|
node-data-uri-to-buffer|5.0.1~0~2023071921-5|26|7|u||
node-debbundle-es-to-primitive|1.2.1+~cs9.7.25-2|139|14|u|node-deep-equal node-define-properties|
node-debug|4.3.4+~cs4.1.7-1|49|18|u|node-ms|
node-decamelize|4.0.0-2|16|4|u|nodejs|
node-decompress-response|6.0.0-2|17|5|u|node-mimic-response|
node-deep-equal|2.2.3+~cs43.15.94-1|474|40|u|node-debbundle-es-to-primitive node-define-property node-define-properties node-es-abstract node-tape node-function-bind node-isarray node-object-inspect node-resolve|
node-deep-is|0.1.4-1|20|5|u||
node-defaults|1.0.4+~1.0.3-1|18|4|u|node-clone|
node-define-properties|1.2.1+~cs2.2.3-1|31|7|u|node-lodash-packages node-es-abstract node-resolve|
node-define-property|2.0.2+really+2.0.2-3|18|6|u|node-isobject node-is-descriptor|
node-defined|1.0.1+~1.0.0-1|23|5|u|nodejs|
node-del|7.0.0-5|30|7|u|node-globby node-graceful-fs node-is-glob node-is-path-cwd node-is-path-inside node-p-map node-rimraf node-slash|
node-delegates|1.0.0-3|19|4|u||
node-depd|2.0.0-2|34|10|u||
node-diff|5.0.0~dfsg+~5.0.1-4|415|77|u||
node-doctrine|3.0.0-4|89|18|u|node-esutils node-isarray nodejs|
node-electron-to-chromium|1.4.616-1|272|40|u||
node-encoding|0.1.13-2|18|4|u|node-iconv-lite|
node-end-of-stream|1.4.4+~1.4.1-1|21|5|u|node-once|
node-enhanced-resolve|5.15.0-1|214|37|u|node-graceful-fs node-memory-fs node-tapable|
node-err-code|2.0.3+dfsg-3|19|5|u||
node-errno|1.0.0-3|24|8|u|node-prr nodejs|
node-error-ex|1.3.2-4|17|6|u|node-is-arrayish|
node-es-abstract|1.20.4+~cs26.27.47-1|3047|139|u|node-debbundle-es-to-primitive node-deep-equal node-define-properties node-function-bind node-object-inspect nodejs|
node-es-module-lexer|1.1.0+dfsg-3|89|21|u||
node-es6-error|4.1.1-5|30|6|u|nodejs|
node-escape-string-regexp|4.0.0-2|16|4|u||
node-escodegen|2.1.0+dfsg+~0.0.8-1|141|23|u|node-esprima node-estraverse node-esutils node-optionator node-source-map nodejs|
node-eslint-scope|7.1.1+~3.7.4-1|299|32|u|nodejs node-esrecurse node-estraverse|
node-eslint-utils|3.0.0-3|81|16|u|node-eslint-visitor-keys|
node-eslint-visitor-keys|3.3.0+~1.0.0-1|88|14|u||
node-espree|9.4.1~dfsg-2|123|21|u|node-acorn node-eslint-visitor-keys|
node-esprima|4.0.1+ds+~4.0.3-2|473|69|u|nodejs|
node-esquery|1.4.2~ds-1|386|26|u|node-estraverse|
node-esrecurse|4.3.0-2|20|6|u|node-estraverse node-object-assign|
node-estraverse|5.3.0+ds+~5.1.1-1|50|12|u||
node-esutils|2.0.3+~2.0.0-1|67|13|u||
node-events|3.3.0+~3.0.0-3|21|3|u|libjs-events|
node-fancy-log|1.3.3+~cs1.3.1-2|40|8|u|node-time-stamp|
node-fast-deep-equal|3.1.3-3|31|6|u||
node-fast-levenshtein|2.0.6+ds-3|22|6|u||
node-fetch|3.3.2+~cs11.4.11-1|8260|559|u|node-data-uri-to-buffer|
node-file-entry-cache|6.0.1+~3.0.4+~2.0.0+~1.0.0+~2.0.1-1|46|12|u|node-flat-cache nodejs|
node-fill-range|7.0.1+~7.0.0-1|29|9|u|node-to-regex-range|
node-find-cache-dir|3.3.2+~3.2.1-1|24|6|u|node-commondir node-del node-make-dir node-pkg-dir|
node-find-up|6.3.0-7|37|9|u|node-locate-path node-path-exists|
node-flat-cache|3.0.4~6.0.1+~3.0.4+~2.0.0+~1.0.0+~2.0.1-1|52|9|u|node-flatted node-rimraf node-write nodejs|
node-flatted|3.2.7~ds-1|45|10|u||
node-for-in|1.0.2-4|18|5|u|nodejs|
node-for-own|1.0.0-3|18|5|u|node-for-in|
node-foreground-child|3.1.1-2|91|12|u|node-signal-exit|
node-fs-readdir-recursive|1.1.0+~1.1.0-1|20|5|u||
node-fs-write-stream-atomic|1.0.10-6|20|5|u|node-graceful-fs node-iferr node-imurmurhash node-readable-stream|
node-fs.realpath|1.0.0-3|25|6|u||
node-function-bind|1.1.2+~cs2.1.14-1|84|20|u||
node-functional-red-black-tree|1.0.1+20181105-7|57|14|u|nodejs|
node-gauge|4.0.4-2|54|16|u|node-ansi-regex node-aproba node-console-control-strings node-fancy-log node-has-unicode node-signal-exit node-string-width node-strip-ansi node-wide-align|
node-get-caller-file|2.0.5+~cs1.1.1-4|24|6|u||
node-get-stream|6.0.1-1|21|7|u|node-pump|
node-glob|8.1.0+~cs8.5.15-1|219|137|u|node-fs.realpath node-inflight node-inherits node-minimatch node-once|
node-glob-parent|6.0.2+~5.1.1-2|23|7|u|node-is-glob node-path-dirname|
node-globals|13.23.0-1|64|12|u||
node-globby|13.1.3+~cs16.25.40-2|290|41|u|node-glob-parent node-ignore node-micromatch node-path-type node-n3 node-slash nodejs|
node-got|11.8.5+~cs58.13.36-3|546|122|u|node-decompress-response node-get-stream node-lowercase-keys node-json-buffer node-mimic-response node-p-cancelable node-quick-lru|
node-graceful-fs|4.2.10-1|49|14|u||
node-gyp|9.3.0-3|134|36|u|gyp libnode-dev node-glob node-graceful-fs node-https-proxy-agent node-mkdirp node-fetch node-nopt node-npmlog node-osenv node-rimraf node-semver node-tar node-which nodejs|
node-has-flag|4.0.0-3|16|4|u||
node-has-unicode|2.0.1-5|15|4|u||
node-hosted-git-info|6.1.1-2|38|10|u|node-lru-cache|
node-http-proxy-agent|7.0.0~0~2023071921-5|37|9|u|node-agent-base|
node-https-proxy-agent|7.0.1~0~2023071921-5|49|11|u|node-agent-base|
node-iconv-lite|0.6.3-3|356|158|u|node-safe-buffer|
node-icss-utils|5.1.0+~5.1.0-1|29|7|u|node-postcss|
node-ieee754|1.2.1-3|20|5|u||
node-iferr|1.0.2+~1.0.2-1|19|5|u||
node-ignore|5.2.1-1|96|24|u|nodejs|
node-imurmurhash|0.1.4+dfsg+~0.1.1-2|28|9|u||
node-indent-string|4.0.0-2|16|4|u||
node-inflight|1.0.6-2|15|4|u|node-once node-wrappy|
node-inherits|2.0.4-6|16|3|u|libjs-inherits|
node-ini|3.0.1-2|23|6|u||
node-interpret|2.2.0-3|21|7|u||
node-ip|2.0.0+~1.1.0-1ubuntu1|35|9|u||
node-ip-regex|4.3.0+~4.1.1-1|22|5|u||
node-is-arrayish|0.3.2-3|15|4|u||
node-is-binary-path|2.1.0-5|15|4|u|node-binary-extensions|
node-is-buffer|2.0.5-2|17|4|u||
node-is-descriptor|3.0.0-2|17|6|u||
node-is-extendable|1.0.1-3|17|5|u|node-is-plain-object nodejs|
node-is-extglob|2.1.1-5|18|5|u||
node-is-glob|4.0.3-2|20|7|u|nodejs node-is-extglob|
node-is-number|7.0.0-4|17|6|u|node-kind-of nodejs|
node-is-path-cwd|2.2.0-2|15|4|u||
node-is-path-inside|3.0.3-2|16|4|u|node-path-is-inside nodejs|
node-is-plain-obj|3.0.0-2|16|4|u||
node-is-plain-object|5.0.0-7|21|6|u||
node-is-stream|3.0.0-4|21|5|u||
node-is-typedarray|1.0.0-4|13|2|u|libjs-is-typedarray|
node-is-windows|1.0.2+~cs1.0.0-1|20|6|u||
node-isarray|2.0.5-4|15|4|u||
node-isexe|2.0.0+~2.0.1-5|24|6|u||
node-isobject|4.0.0-2|18|5|u||
node-istanbul|0.4.5+repack10+~cs98.25.59-2|1146|211|u|handlebars libjs-prettify node-abbrev node-archy node-async node-convert-source-map node-decamelize node-es6-error node-escodegen node-esprima node-find-cache-dir node-find-up node-foreground-child node-glob node-graceful-fs node-is-stream node-is-windows node-ampproject-remapping node-js-yaml node-lodash-packages node-make-dir node-mkdirp node-nopt node-once node-p-map node-npm-run-path node-resolve node-resolve-from node-rimraf node-shebang-command node-signal-exit node-strip-bom node-supports-color node-read-pkg node-uuid node-which node-wordwrap node-write-file-atomic node-yargs nodejs|
node-jest-debbundle|29.6.2~ds1+~cs73.45.28-5|340|55|u|node-ansi-escapes node-babel-plugin-lodash node-ci-info node-has-flag node-pkg-dir node-resolve-cwd node-strip-ansi node-supports-color|
node-jest-worker|29.6.2~ds1+~cs73.45.28-5|255|42|u|node-chalk node-ci-info node-graceful-fs node-merge-stream node-anymatch node-supports-color nodejs|
node-js-tokens|8.0.0-2|34|12|u||
node-js-yaml|4.1.0+dfsg+~4.0.5-7|444|62|u|node-argparse node-esprima nodejs|
node-jsesc|3.0.2+~3.0.1-1|64|18|u|nodejs|
node-json-buffer|3.0.1+~3.0.0-1|19|5|u||
node-json-parse-better-errors|1.0.2+~cs3.3.1-2|28|7|u||
node-json-schema|0.4.0+~7.0.11-1|66|13|u||
node-json-schema-traverse|1.0.0-3|27|6|u||
node-json-stable-stringify|1.0.2+repack1+~cs1.0.34-2|32|7|u|node-jsonify|
node-json5|2.2.3+dfsg-1build1|90|22|u|nodejs|
node-jsonify|0.0.1-1|27|7|u||
node-jsonparse|1.3.1-10|42|8|u||
node-kind-of|6.0.3+dfsg-2|21|9|u|node-is-buffer|
node-levn|0.4.1+dfsg-2|30|10|u|node-prelude-ls node-type-check|
node-loader-runner|4.3.0-1|31|8|u||
node-locate-path|7.1.1-2|21|5|u|node-p-locate|
node-lodash|4.17.21+dfsg+~cs8.31.198.20210220-9|5393|469|u|nodejs|
node-lodash-packages|4.17.21+dfsg+~cs8.31.198.20210220-9|10190|176|u||
node-lowercase-keys|2.0.0-2|15|4|u||
node-lru-cache|7.14.1-1|70|24|u|node-yallist|
node-make-dir|3.1.0-3|23|6|u|node-semver|
node-memfs|3.4.12+~cs1.0.3-1|235|41|u||
node-memory-fs|0.5.0+~0.3.3-2|38|8|u|node-errno node-readable-stream|
node-merge-stream|2.0.0+~1.1.2-2|20|5|u||
node-micromatch|4.0.5+~4.0.2-1|74|23|u|node-braces node-anymatch|
node-mime|3.0.0+dfsg+~cs6.97.2-1|270|38|u|nodejs|
node-mime-types|2.1.35-2|29|7|u|node-mime|
node-mimic-response|3.1.0-8|21|6|u||
node-minimatch|9.0.3-4build5|456|51|u|node-brace-expansion|
node-minimist|1.2.8+~cs5.3.5-1|41|10|u|node-arrify node-is-plain-obj node-kind-of|
node-minipass|3.3.6+~cs9.4.19-1|165|42|u|node-encoding node-jsonparse node-yallist|
node-mkdirp|1.0.4+~1.0.2-4|36|11|u|nodejs|
node-move-concurrently|1.0.1-5|18|5|u|node-aproba node-copy-concurrently node-fs-write-stream-atomic node-mkdirp node-rimraf node-run-queue|
node-ms|2.1.3+~cs0.7.31-3|21|6|u|nodejs|
node-mute-stream|0.0.8+~0.0.1-3|25|6|u||
node-n3|1.16.3+~1.2.3+~1.10.4-1|177|38|u|node-readable-stream|
node-negotiator|0.6.3+~0.6.1-1|51|10|u||
node-neo-async|2.6.2+~cs3.0.0-3|978|43|u|nodejs|
node-nopt|5.0.0-4|35|11|u|node-abbrev nodejs|
node-normalize-package-data|4.0.1+~2.4.1-1|46|13|u|node-hosted-git-info node-resolve node-semver node-validate-npm-package-license|
node-normalize-path|3.0.0+~3.0.0-1|20|7|u|nodejs|
node-npm-bundled|2.0.1-2|23|6|u|node-read-package-json|
node-npm-package-arg|10.0.0+~3.0.0-2|38|10|u|node-hosted-git-info node-osenv node-semver node-validate-npm-package-name|
node-npm-run-path|5.1.0+~4.0.0-8|30|6|u||
node-npmlog|7.0.1+~4.1.4-1|33|10|u|node-are-we-there-yet node-console-control-strings node-gauge node-set-blocking|
node-object-assign|4.1.1-7|17|5|u|nodejs|
node-object-inspect|1.12.2+~cs1.8.1-1|51|11|u||
node-once|1.4.1-1|16|5|u|node-wrappy|
node-optimist|0.6.1+~0.0.30-2|49|14|u|node-minimist node-wordwrap|
node-optionator|0.9.1+dfsg+~cs1.2.3-1|57|17|u|node-deep-is node-fast-levenshtein node-levn node-prelude-ls node-type-check|
node-osenv|0.1.5+~0.1.1-1|22|6|u||
node-p-cancelable|2.1.1-1|22|7|u||
node-p-limit|4.0.0+~cs4.0.0-5|35|8|u||
node-p-locate|6.0.0-12|23|5|u|node-p-limit|
node-p-map|4.0.0+~3.1.0+~3.0.1-1|31|8|u|node-escape-string-regexp node-indent-string|
node-parse-json|5.2.0+~cs5.1.7-1|31|8|u|node-assert node-babel7 node-chalk node-error-ex node-esutils node-js-tokens node-json-parse-better-errors|
node-path-dirname|1.0.2-2|18|4|u||
node-path-exists|5.0.0-8|18|5|u||
node-path-is-absolute|2.0.0-2|15|4|u||
node-path-is-inside|1.0.2+~1.0.0-1|20|5|u||
node-path-type|4.0.0-3|18|4|u|node-pify|
node-picocolors|1.0.0-4|21|6|u|nodejs|
node-pify|5.0.0+~cs5.0.1-1|23|7|u||
node-pkg-dir|5.0.0-2|16|4|u|node-find-up|
node-postcss|8.4.31+~cs8.0.26-1|677|180|u|node-isarray node-isobject node-picocolors nodejs|
node-postcss-modules-extract-imports|3.0.0-2|24|6|u|node-postcss|
node-postcss-modules-values|4.0.0+~4.0.0-1|27|7|u|node-icss-utils node-postcss|
node-postcss-value-parser|4.2.0-1|38|11|u||
node-prelude-ls|1.2.1+dfsg-3|49|10|u||
node-process-nextick-args|2.0.1-3|15|4|u||
node-progress|2.0.3-2|26|7|u|nodejs|
node-promise-inflight|1.0.1+~1.0.0-1|19|5|u||
node-promise-retry|2.0.1-4|18|5|u|node-err-code node-retry|
node-promzard|0.3.0-2|20|7|u|node-read|
node-prr|1.0.1-3|16|4|u||
node-pump|3.0.0-5|18|5|u|node-end-of-stream node-once|
node-punycode|2.2.3-2|46|10|u||
node-quick-lru|6.1.1-4|32|8|u||
node-randombytes|2.1.0+~2.0.0-2|20|5|u|node-safe-buffer|
node-read|1.0.7-5|20|5|u|node-mute-stream|
node-read-package-json|5.0.2+~2.0.0-1|37|11|u|node-glob node-json-parse-better-errors node-normalize-package-data node-slash|
node-read-pkg|5.2.0-2|103|24|u|node-parse-json node-normalize-package-data|
node-readable-stream|3.6.0+~cs3.0.0-4build1|149|32|u|node-inherits node-core-util-is node-string-decoder node-safe-buffer node-process-nextick-args node-util-deprecate node-isarray|
node-readdirp|3.6.0-1|36|12|u|node-anymatch node-graceful-fs node-set-immediate-shim|
node-rechoir|0.8.0+~0.6.1-2|27|6|u|node-resolve|
node-regenerate|1.4.2-3|17|2|u|nodejs libjs-regenerate|
node-regenerate-unicode-properties|10.1.0+ds-1|910|55|u|node-regenerate|
node-regenerator-runtime|0.15.2+~0.10.8-1|40|11|u||
node-regenerator-transform|0.15.2+~0.10.8-1|153|26|u|node-babel7-runtime|
node-regexpp|3.2.0-5|313|28|u||
node-regexpu-core|5.2.2-3|56|15|u|node-regenerate node-regenerate-unicode-properties node-regjsgen node-regjsparser node-unicode-match-property-ecmascript node-unicode-match-property-value-ecmascript|
node-regjsgen|0.7.1+ds-1|28|7|u||
node-regjsparser|0.9.1+ds-2|93|22|u|nodejs node-jsesc|
node-repeat-string|1.6.1+repack-1|17|6|u||
node-require-directory|2.1.1+~2.1.2-1|24|7|u||
node-resolve|1.22.8+~cs5.34.15-2|132|23|u||
node-resolve-cwd|3.0.0-2|17|4|u|node-resolve-from|
node-resolve-from|5.0.0+~3.1.0+~3.3.0+~2.0.0-1|35|7|u||
node-resumer|0.0.0-6|18|4|u|node-through|
node-retry|0.13.1+~0.12.1-1|39|12|u||
node-rimraf|3.0.2-2|40|10|u|node-glob nodejs|
node-run-queue|2.0.0-3|18|5|u|node-aproba|
node-safe-buffer|5.2.1+~cs2.1.2-3|53|16|u||
node-schema-utils|4.2.0~ds-3build3|95|19|u|node-ajv node-ajv-keywords|
node-semver|7.5.4+~7.5.0-2|193|44|u|node-lru-cache nodejs|
node-serialize-javascript|6.0.1-1|45|13|u|node-randombytes|
node-set-blocking|2.0.0-2|15|4|u||
node-set-immediate-shim|2.0.0-2|14|4|u||
node-shebang-command|2.0.0-1|14|3|u|node-shebang-regex|
node-shebang-regex|3.0.0-2|15|4|u||
node-signal-exit|4.1.0-6|108|14|u||
node-slash|4.0.0-3|17|4|u||
node-slice-ansi|5.0.0+~cs9.0.0-5|34|9|u|node-ansi-styles|
node-source-list-map|2.0.1+dfsg+~0.1.2-1|49|10|u||
node-source-map|0.7.0++dfsg2+really.0.6.1-15|247|43|u|libjs-source-map|
node-source-map-support|0.5.21+ds+~0.5.4-1|48|14|u|nodejs node-source-map|
node-spdx-correct|3.1.1-2|24|5|u|node-spdx-license-ids node-spdx-expression-parse|
node-spdx-exceptions|2.3.0-2|15|4|u||
node-spdx-expression-parse|3.0.1+~3.0.1-1|30|8|u|node-spdx-exceptions node-spdx-license-ids|
node-spdx-license-ids|3.0.12-1|23|6|u||
node-sprintf-js|1.1.2+ds1+~1.1.2-1|29|4|u|libjs-sprintf-js|
node-ssri|9.0.1-2|36|15|u|node-minipass|
node-string-decoder|1.3.0-6|26|7|u|node-safe-buffer|
node-string-width|4.2.3+~cs13.2.3-1|122|11|u|node-slice-ansi node-strip-ansi node-wcwidth.js|
node-strip-ansi|6.0.1-2|16|4|u|nodejs node-ansi-regex|
node-strip-bom|4.0.0-2|16|4|u||
node-strip-json-comments|4.0.0-4|23|6|u|nodejs|
node-supports-color|8.1.1+~8.1.1-1|26|7|u|node-has-flag|
node-tapable|2.2.1-3|60|14|u||
node-tape|5.6.1+~cs8.20.19-1|146|31|u|node-debbundle-es-to-primitive node-deep-equal node-define-properties node-defined node-es-abstract node-function-bind node-glob node-inherits node-istanbul node-minimatch node-minimist node-resolve node-object-inspect node-resumer node-through nodejs|
node-tar|6.1.13+~cs7.0.5-3|201|51|u|node-chownr node-mkdirp node-minipass node-safe-buffer node-yallist|
node-terser|5.19.2-1|2087|202|u|node-ampproject-remapping|
node-text-table|0.2.0-4|19|5|u||
node-through|2.3.8+~cs0.0.30-1|21|5|u||
node-time-stamp|2.2.0-2|18|6|u||
node-to-fast-properties|3.0.1-3|16|4|u||
node-to-regex-range|5.0.1-4|26|11|u|node-is-number node-repeat-string nodejs|
node-tslib|2.4.1-1|76|20|u||
node-type-check|0.4.0+dfsg-3|27|9|u|node-prelude-ls|
node-typedarray|0.0.7-1|39|10|u||
node-typedarray-to-buffer|4.0.0-2|14|2|u|libjs-typedarray-to-buffer node-is-typedarray|
node-undici|5.26.3+dfsg1+~cs23.10.12-2|1597|325|u|node-busboy|
node-unicode-canonical-property-names-ecmascript|2.0.0-2|16|5|u||
node-unicode-match-property-ecmascript|2.0.0-2|17|4|u|node-unicode-canonical-property-names-ecmascript node-unicode-property-aliases-ecmascript nodejs|
node-unicode-match-property-value-ecmascript|2.1.0+ds-1|38|7|u||
node-unicode-property-aliases-ecmascript|2.1.0+ds-1|18|5|u||
node-unique-filename|1.1.1+ds-2|19|4|u|nodejs node-imurmurhash|
node-uri-js|4.4.0+dfsg-8|302|53|u|node-punycode|
node-util|0.12.5+~1.0.10-1|20|4|u|libjs-util|
node-util-deprecate|1.0.2-3|19|4|u||
node-uuid|8.3.2+~8.3.3-4|212|36|u||
node-v8-compile-cache|2.4.0-2|27|8|u|nodejs|
node-v8flags|3.2.0+~3.1.1-1|27|8|u||
node-validate-npm-package-license|3.0.4-2|17|4|u|node-spdx-correct node-spdx-expression-parse|
node-validate-npm-package-name|5.0.0+~4.0.0-1|27|6|u|node-builtins|
node-watchpack|2.4.0+~cs2.8.1-1|87|21|u|node-chokidar node-graceful-fs node-neo-async|
node-wcwidth.js|1.0.2-2|21|7|u|node-defaults|
node-webassemblyjs|1.11.4+dfsg+~cs10.11.17-2|1689|143|u|node-es-abstract node-glob|
node-webpack-sources|3.2.3+~3.2.0-2|133|24|u|node-source-list-map node-source-map|
node-which|2.0.2+~cs1.3.2-3|29|7|u|node-isexe nodejs|
node-wide-align|1.1.3-4|16|4|u|node-string-width|
node-wordwrap|1.0.0-4|20|5|u||
node-wrap-ansi|8.0.1+~8.0.1-3|49|12|u|node-ansi-styles node-string-width node-strip-ansi|
node-wrappy|1.0.2-3|14|4|u||
node-write|2.0.0~6.0.1+~3.0.4+~2.0.0+~1.0.0+~2.0.1-1|74|16|u|nodejs|
node-write-file-atomic|4.0.2+~4.0.0-2|34|9|u|node-imurmurhash node-is-typedarray node-signal-exit node-typedarray-to-buffer|
node-xtend|4.0.2-3|16|4|u||
node-y18n|5.0.8+~5.0.0-3|49|9|u||
node-yallist|4.0.0+~4.0.1-1|31|8|u||
node-yargs|16.2.0+~16.0.4-7|526|123|u|node-browserslist node-cliui node-get-caller-file node-require-directory node-string-width node-y18n node-yargs-parser|
node-yargs-parser|21.1.1+~21.0.0-4|155|24|u|node-camelcase node-decamelize|
nodejs|18.19.1+dfsg-6ubuntu5|3926|306|u|libnode109|evented I/O for V8 javascript - runtime executable
npm|9.2.0~ds1-2|2931|631|u|node-abbrev node-agent-base node-aproba node-archy node-base64-js node-binary-extensions node-cacache node-chalk node-chownr node-ci-info node-cli-table node-colors node-columnify node-css-selector-tokenizer node-debug node-depd node-diff node-string-width node-encoding node-events node-glob node-got node-graceful-fs node-gyp node-hosted-git-info node-http-proxy-agent node-https-proxy-agent node-ieee754 node-ini node-ip node-ip-regex node-json-parse-better-errors node-jsonparse node-lru-cache node-minimatch node-minipass node-mkdirp node-ms node-negotiator node-nopt node-normalize-package-data node-npm-bundled node-read-package-json node-npm-package-arg node-npmlog node-once node-p-map node-css-loader node-promise-retry node-promzard node-read node-rimraf node-semver node-ssri node-strip-ansi node-tar node-text-table node-validate-npm-package-license node-validate-npm-package-name node-which node-wrappy node-write-file-atomic node-yallist nodejs|package manager for Node.js
ntfs-3g|1:2022.10.3-1.2ubuntu3.2|1288|406|b||
ntp|1:4.2.8p15+dfsg-2~1.2.2+dfsg1-4build2|68|16|u|ntpsec|Network Time Protocol daemon/utilities (transitional package)
ntpsec|1.2.2+dfsg1-4build2|862|343|u|python3-ntp|
numactl|2.0.18-1ubuntu0.24.04.1|142|39|b||NUMA scheduling and memory placement tool
numad|0.5+20150602-8|93|32|u||User-level daemon that monitors NUMA topology and usage
nvme-cli|2.8-1ubuntu0.1|1688|680|||NVMe management tool
ocl-icd-libopencl1|2.3.2-1build1|140|39|||
open-iscsi|2.1.9-3ubuntu5.6|1173|329|b||iSCSI initiator tools
open-vm-tools|2:13.0.10-0ubuntu0.24.04.2|3016|724|b||
openjdk-17-jdk|17.0.21.1+2-1~24.04.1|2517|2495||openjdk-17-jre openjdk-17-jdk-headless|OpenJDK Development Kit (JDK)
openjdk-17-jdk-headless|17.0.21.1+2-1~24.04.1|77249|71708||openjdk-17-jre-headless|
openjdk-17-jre|17.0.21.1+2-1~24.04.1|728|235||openjdk-17-jre-headless libgtk2.0-0t64 libxrandr2 libxinerama1 libgl1 libharfbuzz0b libcups2t64 libfontconfig1 libfreetype6 libasound2t64 libgif7 libjpeg8 libxi6 libxrender1 libxtst6|
openjdk-17-jre-headless|17.0.21.1+2-1~24.04.1|189107|48201||ca-certificates-java java-common liblcms2-2 libjpeg8 libpcsclite1|
openjdk-21-jdk|21.0.13.1+2-1~24.04.1|1692|1674||openjdk-21-jre openjdk-21-jdk-headless|
openjdk-21-jdk-headless|21.0.13.1+2-1~24.04.1|94194|82960||openjdk-21-jre-headless|
openjdk-21-jre|21.0.13.1+2-1~24.04.1|724|232||openjdk-21-jre-headless libgtk-3-0t64 libxrandr2 libxinerama1 libgl1 libharfbuzz0b libcups2t64 libfontconfig1 libfreetype6 libasound2t64 libgif7 libjpeg8 libxi6 libxrender1 libxtst6|
openjdk-21-jre-headless|21.0.13.1+2-1~24.04.1|198645|46675||ca-certificates-java java-common liblcms2-2 libjpeg8 libpcsclite1|
openmpi-bin|4.1.6-7ubuntu2|543|114|u|libopenmpi3t64 openmpi-common|high performance message passing library -- binaries
openmpi-common|4.1.6-7ubuntu2|444|170|u||high performance message passing library -- common files
opensm|3.3.23-2|1239|453|u|infiniband-diags libopensm9 libosmcomp5 libosmvendor5|InfiniBand subnet manager
openssh-client|1:9.6p1-3ubuntu13.20|3539|909|b||secure shell (SSH) client, for secure access to remote machines
openssh-server|1:9.6p1-3ubuntu13.20|2101|512|b||secure shell (SSH) server, for secure access from remote machines
openssh-sftp-server|1:9.6p1-3ubuntu13.20|101|37|b||
openssl|3.0.13-0ubuntu3.18|1885|1002|b||
openvpn|2.6.19-0ubuntu0.24.04.5|1767|688||libpkcs11-helper1t64|virtual private network daemon
overlayroot|0.49~24.04.1|63|16|b||
p7zip|16.02+transitional.1|8|2|u|7zip|transitional package
p7zip-full|16.02+transitional.1|12|2|u|7zip|transitional package
packagekit|1.2.8-2ubuntu1.5|1556|434|b||
packagekit-tools|1.2.8-2ubuntu1.5|107|28|b||
pandoc|3.1.3+ds-2|194555|26854|u|pandoc-data liblua5.4-0|general markup converter
pandoc-data|3.1.3-1|554|92|u||
parallel|20231122+ds-1|2995|1944|u||build and execute command lines from standard input in parallel
parted|3.6-4ubuntu0.1|130|43|b||disk partition manipulator
passwd|1:4.13+dfsg1-4ubuntu3.4|2414|845|b||
pastebinit|1.6.2-1|140|14|b||
patch|2.7.6-7ubuntu0.24.04.2|219|104|b||
patchelf|0.18.0-1.1build1|273|106|u||modify properties of ELF executables
pbzip2|1.1.13-1build1|101|40|u||parallel bzip2 implementation
pci.ids|0.0~2024.03.31-1ubuntu0.1|1424|275|b||
pciutils|1:3.10.0-2build1|182|70|b||PCI utilities
pcp|6.2.0-1.1build4|14403|2946|u|libpcp-archive1t64 libpcp-gui2t64 libpcp-import1t64 libpcp-mmv1t64 libpcp-pmda3t64 libpcp-trace2t64 libpcp-web1t64 libpcp3t64 libpfm4 python3-pcp|System level performance monitoring and performance management
pcp-conf|6.2.0-1.1build4|97|21|u||
pdsh|2.34-3build2|301|115|u|libgenders0 genders|Efficient rsh-like utility, for using hosts in parallel
perftest|24.01.0+0.38-1build2|2362|345|u|libibumad3 librdmacm1t64|Infiniband verbs performance tests
perl|5.38.2-3.2ubuntu0.9|674|231|b||Larry Wall's Practical Extraction and Report Language
perl-base|5.38.2-3.2ubuntu0.9|7922|1830|b||
perl-modules-5.38|5.38.2-3.2ubuntu0.9|19171|3111|b||
php-cli|2:8.3+93ubuntu2|22|5||php8.3-cli|command-line interpreter for the PHP scripting language (default)
php-common|2:93ubuntu2|71|14|||
php8.3-cli|8.3.6-0ubuntu0.24.04.15|5756|1933||php8.3-common php8.3-opcache php8.3-readline|
php8.3-common|8.3.6-0ubuntu0.24.04.15|9398|749||php-common|
php8.3-opcache|8.3.6-0ubuntu0.24.04.15|1040|373||php-common php8.3-common|
php8.3-readline|8.3.6-0ubuntu0.24.04.15|68|14||php-common php8.3-common|
pigz|2.8-1|153|66|u||Parallel Implementation of GZip
pinentry-curses|1.2.1-3ubuntu5|89|35|b||
pipx|1.4.3-1|3314|787|u|python3-venv python3-argcomplete python3-platformdirs python3-tomli python3-userpath|execute binaries from Python packages in isolated environments
pkg-config|1.8.1-2build1|29|7||pkgconf|manage compile and link flags for libraries (transitional package)
pkgconf|1.8.1-2build1|65|17||pkgconf-bin|
pkgconf-bin|1.8.1-2build1|81|21||libpkgconf3|
plymouth|24.004.60-1ubuntu7.2|892|134|b||
plymouth-theme-ubuntu-text|24.004.60-1ubuntu7.2|53|10|b||
pocl-opencl-icd|5.0-2.1build3|30|7|u|libpocl2t64|
podman|4.9.3+ds1-1ubuntu0.2|42601|13409|u|conmon crun golang-github-containers-common libsubid4|tool to manage containers and pods
polkitd|124-2ubuntu1.24.04.4|528|96|b||
pollinate|4.33-3.1ubuntu1.3|43|10|b||
poppler-data|0.4.12-1|13086|2060|||
poppler-utils|24.02.0-1ubuntu9.11|718|212||libpoppler134 libcairo2 libfreetype6 liblcms2-2|PDF utilities (based on Poppler)
postgresql|16+257build1.1|17|12||postgresql-16|object-relational SQL database (supported version)
postgresql-16|16.16-0ubuntu0.24.04.1|44508|15678||postgresql-client-16 postgresql-common ssl-cert libllvm17t64 libpq5|
postgresql-client|16+257build1.1|17|12||postgresql-client-16|front-end programs for PostgreSQL (supported version)
postgresql-client-16|16.16-0ubuntu0.24.04.1|4280|1303||libpq5 postgresql-client-common|
postgresql-client-common|257build1.1|131|36|||
postgresql-common|257build1.1|649|161||libjson-perl postgresql-client-common ssl-cert|
powermgmt-base|1.37ubuntu0.1|25|8|b||
procps|2:4.0.4-4ubuntu3.3|1800|707|b||/proc file system utilities
proj-data|9.4.0-1build2|23515|7886|u||Cartographic projection filter and library (datum package)
protobuf-compiler|3.21.12-8.2ubuntu0.4|113|29|u|libprotoc32t64|compiler for protocol buffer definition files
psmisc|23.7-1build1|596|179|b||utilities that use the proc file system
pssh|2.3.5-2|87|31|u|python3-psshlib|Parallel versions of SSH-based tools
publicsuffix|20231001.0357-0.1|375|129|b||
pv|1.8.5-2build1|184|74|||Shell pipeline element to meter data passing through
python-apt-common|2.7.7ubuntu5.3|152|20|b||
python-babel-localedata|2.10.3-3build1|29201|6357|b||
python-matplotlib-data|3.6.3-1ubuntu5|9067|2937|u|fonts-dejavu-core fonts-lyx|Python based plotting system (data package)
python3|3.12.3-0ubuntu2.1|81|23|b||interactive high-level object-oriented language (default python3 version)
python3-acme|2.9.0-1|257|49|u|python3-josepy python3-rfc3339|
python3-aiohttp|3.9.1-1ubuntu0.1|1369|283|u|python3-yarl python3-async-timeout python3-aiosignal python3-frozenlist python3-multidict|http client/server for asyncio
python3-aiosignal|1.3.1-1|29|6|u|python3-frozenlist|manage callbacks in asyncio projects
python3-anyio|4.2.0-1|358|57|u|python3-exceptiongroup python3-sniffio|Asynchronous compatibility layer (Python 3)
python3-appdirs|1.4.4-4|57|11|||determining appropriate platform-specific directories (Python 3)
python3-apport|2.28.3-0ubuntu0.1|488|94|b||
python3-apt|2.7.7ubuntu5.3|694|169|b||
python3-argcomplete|3.1.4-1ubuntu0.1|150|34|u||
python3-asgiref|3.7.2-1|97|25|||ASGI in-memory channel layer (Python3 version)
python3-asttokens|2.4.1-1|91|21|u||annotate Python asbtract syntax trees with code references (Python 3)
python3-async-timeout|4.0.3-1|36|7|u||timeout context manager for asyncio programs in Python
python3-attr|23.2.0-2|236|49|b||
python3-automat|22.10.0-2|124|27|b||
python3-babel|2.10.3-3build1|419|87|b||
python3-bcrypt|3.2.2-1build1|94|33|b||
python3-blinker|1.7.0-1|57|14|b||
python3-boto3|1.34.46+dfsg-1ubuntu1|1037|73||python3-botocore python3-s3transfer python3-jmespath|Python interface to Amazon's Web Services - Python 3.x
python3-botocore|1.34.46+repack-1ubuntu1|91883|6212||python3-dateutil python3-jmespath|Low-level, data-driven core of boto 3 (Python 3)
python3-bpfcc|0.29.1+ds-1ubuntu7|220|40||libbpfcc|
python3-brotli|1.1.0-2ubuntu0.1|833|333|u||lossless compression algorithm and format (Python 3 version)
python3-bs4|4.12.3-1|679|110||python3-soupsieve|error-tolerant HTML parser for Python 3
python3-cached-property|1.5.2-1|61|11|u||
python3-certbot|2.9.0-1ubuntu0.1|1564|267|u|python3-acme python3-configargparse python3-josepy python3-parsedatetime python3-rfc3339|
python3-certbot-nginx|2.9.0-1|367|66|u|certbot nginx python3-acme python3-certbot|Nginx plugin for Certbot
python3-certifi|2023.11.17-1|325|165|b||
python3-cffi|1.16.0-2build1|413|75||python3-pycparser|Foreign Function Interface for Python 3 calling C code
python3-cffi-backend|1.16.0-2build1|216|77|b||
python3-chardet|5.2.0+dfsg-1|1141|117|b||
python3-click|8.1.6-2|371|79|b||
python3-cloudpickle|3.0.0-2|84|22|u||Extended pickling support for Python 3 objects
python3-colorama|0.4.6-4|127|32|b||
python3-commandnotfound|23.04.0|51|11|b||
python3-compose|1.29.2-6ubuntu1|445|85|u|python3-cached-property python3-docker python3-dockerpty python3-docopt python3-dotenv python3-texttable python3-websocket|
python3-configargparse|1.7-1|114|32|u||
python3-configobj|5.0.8-3|162|34|b||
python3-constantly|23.10.4-1|78|14|b||
python3-contourpy|1.0.7-2build1|568|181|u|python3-numpy|Python library for calculating contours of 2D quadrilateral grids
python3-cryptography|41.0.7-4ubuntu0.4|3244|815|b||
python3-cycler|0.11.0-2|34|9|u||composable kwarg iterator (Python 3)
python3-dateutil|2.8.2-3ubuntu1|320|79|||
python3-dbus|1.3.2-5build3|408|100|b||
python3-debconf|1.5.86ubuntu1|19|4|b||
python3-debian|0.1.49ubuntu2|591|115|b||
python3-decorator|5.1.1-5|40|11|||simplify usage of Python decorators by programmers
python3-defusedxml|0.7.1-2|111|42|||
python3-deprecated|1.2.14-1|49|11|u|python3-wrapt|Python decorator for old classes, functions or methods
python3-dev|3.12.3-0ubuntu2.1|151|27||libpython3-dev python3.12-dev libjs-sphinxdoc|header files and a static library for Python (default)
python3-distlib|0.3.8-1|1156|318|u||
python3-distro|1.9.0-1|79|19|b||
python3-distro-info|1.7ubuntu0.1|36|7|b||
python3-distupgrade|1:24.04.29|611|125|b||
python3-django|3:4.2.11-1ubuntu1.18|25188|2924||python3-asgiref python3-sqlparse|High-level Python web development framework
python3-dnspython|2.6.1-1ubuntu1.1|1108|164|||
python3-docker|5.0.3-1ubuntu1.1|535|89|u|python3-websocket|
python3-dockerpty|0.4.1-5|51|11|u||
python3-docopt|0.6.2-6|89|26|u||
python3-dotenv|1.0.1-1|93|22|u||
python3-exceptiongroup|1.2.0-1|72|18|u||Backport of PEP 654 (exception groups)
python3-executing|2.0.1-0.1|102|24|u|python3-asttokens|Inspect Python AST node being executed
python3-fastapi|0.101.0-3|366|56|u|python3-pydantic python3-starlette python3-uvicorn|modern, fast, web framework for building APIs, based on type hints
python3-filelock|3.13.1-1|47|11|u||
python3-flask|3.0.2-1ubuntu1.1|435|84||python3-itsdangerous python3-werkzeug|micro web framework based on Werkzeug and Jinja2 - Python 3.x
python3-fonttools|4.46.0-1build2|10727|1436|u|python3-brotli python3-scipy python3-ufolib2 python3-sympy python3-fs python3-lxml python3-lz4 python3-unicodedata2 unicode-data|Converts OpenType and TrueType fonts to and from XML (Python 3 Library)
python3-frozenlist|1.4.0-1build2|139|42|u||list-like structure which implements collections.abc.MutableSequence
python3-fs|2.4.16-3|549|92|u|python3-appdirs|Python filesystem abstraction
python3-full|3.12.3-0ubuntu2.1|6|1|u|python3.12-full python3-venv 2to3 idle python3-lib2to3 python3-tk|Default Python Interpreter with complete class library
python3-gdbm|3.12.3-0ubuntu1|55|17|b||
python3-gi|3.48.2-1|742|232|b||
python3-git|3.1.37-3|653|139|u|python3-gitdb|Python library to interact with Git repositories
python3-gitdb|4.0.11-1|208|47|u|python3-smmap|pure-Python git object database (Python 3)
python3-greenlet|3.0.3-0ubuntu5.1|681|155|||Lightweight in-process concurrent programming (python3)
python3-gunicorn|20.1.0-6ubuntu0.1|282|59|u||Event-based HTTP/WSGI server (Python 3 libraries)
python3-h11|0.14.0-1ubuntu0.24.04.1|238|52|u||Pure-Python, bring-your-own-I/O implementation of HTTP/1.1 (Python 3)
python3-h5py|3.10.0-1ubuntu3|36|8|u|python3-h5py-serial python3-numpy|general-purpose Python interface to hdf5
python3-h5py-serial|3.10.0-1ubuntu3|4159|907|u|python3-numpy libhdf5-103-1t64 libhdf5-hl-100t64 liblzf1|general-purpose Python interface to hdf5 (Python 3 serial)
python3-hamcrest|2.1.0-1|174|28|b||
python3-httpcore|1.0.2-2|310|39|u|python3-h11|minimal low-level HTTP client
python3-httplib2|0.20.4-3ubuntu0.1|135|33|b||
python3-httpx|0.26.0-2|335|62|u|python3-anyio python3-httpcore python3-sniffio|next generation HTTP client
python3-hyperlink|21.0.0-5|229|68|b||
python3-idna|3.6-2ubuntu0.2|336|50|b||
python3-importlib-metadata|4.12.0-1|72|18|b||
python3-importlib-resources|6.0.1-1|128|22|b||
python3-incremental|22.10.0-1|103|18|b||
python3-iniconfig|1.1.1-2|30|7|u||brain-dead simple parsing of ini files
python3-ipython|8.20.0-1|2662|561|u|python3-decorator python3-exceptiongroup python3-jedi python3-matplotlib-inline python3-prompt-toolkit python3-stack-data python3-traitlets|Enhanced interactive Python shell (Python 3 version)
python3-itsdangerous|2.1.2-4|66|15|||Various helpers to pass trusted data to untrusted environment - Python 3.x
python3-jedi|0.19.1+ds1-1|5504|694|u|python3-parso python3-typeshed|autocompletion tool for Python 3
python3-jinja2|3.1.2-1ubuntu1.3|539|108|b||
python3-jmespath|1.0.1-1|95|22|||JSON Matching Expressions (Python 3)
python3-joblib|1.3.2-1|991|208|u||tools to provide lightweight pipelining in Python
python3-josepy|1.14.0-1|102|22|u||
python3-json-pointer|2.0-0ubuntu1|44|8|b||
python3-jsonpatch|1.32-3|58|12|b||
python3-jsonschema|4.10.3-2ubuntu1|483|63|b||
python3-jwt|2.7.0-1ubuntu0.6|117|24|b||
python3-kiwisolver|1.4.4-2build1|159|51|u||fast implementation of the Cassowary constraint solver - Python 3.X
python3-launchpadlib|1.11.0-6|1770|127|b||
python3-lazr.restfulclient|0.14.6-1|177|51|b||
python3-lazr.uri|1.0.6-3|73|13|b||
python3-lib2to3|3.12.3-0ubuntu1|366|78|u||
python3-linux-procfs|0.6.3-1.1build1|69|15|u||
python3-lxml|5.2.1-1ubuntu0.2|4768|1240|||pythonic binding for the libxml2 and libxslt libraries
python3-lz4|4.0.2+dfsg-1build4|138|27|u||Python interface to the lz4 compression library (Python 3)
python3-magic|2:0.4.27-3|54|13|b||
python3-markdown|3.5.2-1|352|73|||text-to-HTML conversion library/tool (Python 3 version)
python3-markdown-it|3.0.0-2|287|57|b||
python3-markupsafe|2.1.5-1build2|51|13|b||
python3-matplotlib|3.6.3-1ubuntu5|19249|6079|u|libjs-jquery libjs-jquery-ui python-matplotlib-data python3-dateutil python3-pil.imagetk python3-numpy python3-contourpy python3-cycler python3-fonttools python3-kiwisolver python3-pil libfreetype6 libqhull-r8.0|Python based plotting system in a style similar to Matlab (Python 3)
python3-matplotlib-inline|0.1.6-2|38|9|u|python3-traitlets|Matplotlib backend for inline use in IPython and Jupyter
python3-mdurl|0.1.2-1|42|10|b||
python3-minimal|3.12.3-0ubuntu2.1|112|27|b||
python3-more-itertools|10.2.0-1|260|53|b||
python3-mpmath|1.2.1-3|1962|422|u||library for arbitrary-precision floating-point arithmetic (Python3)
python3-msgpack|1.0.3-3build2|253|81|||Python 3 implementation of MessagePack format
python3-multidict|6.0.4-1.1build1|132|34|u||multidict implementation (Python library)
python3-nacl|1.5.0-4build1|407|58|||Python bindings to libsodium (Python 3)
python3-netaddr|0.8.0-2ubuntu1|1208|319||ieee-data|
python3-netifaces|0.11.0-2build3|57|18|b||
python3-netplan|1.1.2-8ubuntu1~24.04.3|149|24|b||
python3-networkx|2.8.8-1ubuntu1|9498|1468|||tool to create, manipulate and study complex networks (Python3)
python3-newt|0.52.24-2ubuntu2|95|21|b||
python3-nltk|3.8.1-1|5731|1003|u|python3-joblib python3-regex python3-tqdm|Python3 libraries for natural language processing
python3-ntp|1.2.2+dfsg1-4build2|347|91|u||
python3-numpy|1:1.26.4+ds-6ubuntu1|23316|4437||libblas3 liblapack3|Fast array facility to the Python language (Python 3)
python3-oauthlib|3.2.2-1ubuntu0.1|554|90|b||
python3-opencv|4.6.0+dfsg-13.1ubuntu1|8117|1826|u|python3-numpy libopencv-calib3d406t64 libopencv-contrib406t64 libopencv-core406t64 libopencv-dnn406t64 libopencv-features2d406t64 libopencv-flann406t64 libopencv-highgui406t64 libopencv-imgcodecs406t64 libopencv-imgproc406t64 libopencv-ml406t64 libopencv-objdetect406t64 libopencv-photo406t64 libopencv-shape406t64 libopencv-stitching406t64 libopencv-video406t64 libopencv-videoio406t64 libopencv-viz406t64|Python 3 bindings for the computer vision library
python3-openssl|23.2.0-1ubuntu0.1|253|48|b||
python3-packaging|24.0-1|185|41|b||
python3-pandas|2.1.4+dfsg-7|21514|3043|u|python3-dateutil python3-numpy python3-pandas-lib|data structures for "relational" or "labeled" data
python3-pandas-lib|2.1.4+dfsg-7|21631|4450|u|python3-numpy|low-level implementations and bindings for pandas
python3-paramiko|2.12.0-2ubuntu4.1|751|137||python3-nacl|Make ssh v2 connections (Python 3)
python3-parsedatetime|2.6-3|176|33|u||
python3-parso|0.8.3-1|359|68|u||Python parser that supports error recovery - Python 3.X
python3-patsy|0.5.6-1|780|181|u|python3-numpy|statistical models in Python using symbolic formulas
python3-pcp|6.2.0-1.1build4|429|77|u|libpcp-pmda3t64 libpcp3t64 libpcp-mmv1t64 libpcp-gui2t64 libpcp-import1t64|
python3-pexpect|4.9-2|212|48|b||
python3-pil|10.2.0-1ubuntu1.5|1781|456||libfreetype6 libimagequant0 libjpeg8 liblcms2-2 libopenjp2-7 libraqm0 libtiff6 libwebp7 libwebpdemux2 libwebpmux3|Python Imaging Library (Python3)
python3-pil.imagetk|10.2.0-1ubuntu1.5|108|10|u|python3-pil python3-tk|Python Imaging Library - ImageTk Module (Python3)
python3-pip|24.0+dfsg-1ubuntu1.3|6862|1320|ub||Python package installer
python3-pip-whl|24.0+dfsg-1ubuntu1.3|1809|1707|u||
python3-pkg-resources|68.1.2-2ubuntu1.3|742|168|b||
python3-platformdirs|4.2.0-1|103|16|||
python3-pluggy|1.4.0-1|99|21|u||plugin and hook calling mechanisms for Python - 3.x
python3-ply|3.11-6|249|47|||Lex and Yacc implementation for Python3
python3-problem-report|2.28.3-0ubuntu0.1|62|27|b||
python3-prompt-toolkit|3.0.43-1|1440|256|u|python3-wcwidth|library for building interactive command lines (Python 3)
python3-protobuf|3.21.12-8.2ubuntu0.4|1049|200|u|libprotobuf32t64|Python 3 bindings for protocol buffers
python3-psshlib|2.3.5-2|72|17|u||
python3-psutil|5.9.8-2build2|1139|195|||module providing convenience functions for managing processes (Python3)
python3-psycopg2|2.9.9-1build1|465|132||libpq5|Python 3 module for PostgreSQL
python3-ptyprocess|0.7.0-5|58|15|b||
python3-pure-eval|0.2.2-1|52|12|u||Safely evaluate Python AST nodes without side effects
python3-py|1.11.0-2|373|73|u||Advanced Python development support library (Python 3)
python3-pyasn1|0.4.8-4ubuntu0.4|391|53|b||
python3-pyasn1-modules|0.2.8-1|693|68|b||
python3-pyasyncore|1.0.2-2|43|10|||
python3-pycparser|2.21-1|613|77||python3-ply|C parser in Python 3
python3-pycryptodome|3.20.0+dfsg-1|3956|1090|u||cryptographic Python library (Python 3)
python3-pydantic|1.10.14-1|7456|1856|||Data validation and settings management using Python type hinting
python3-pygments|2.17.2+dfsg-1|4418|819|b||
python3-pymysql|1.0.2-2ubuntu1.1|165|39|||Pure-Python MySQL Driver - Python 3.x
python3-pyparsing|3.1.1-1|415|86|b||
python3-pyrsistent|0.20.0-1build2|256|56|b||
python3-pytest|7.4.4-1|1175|306|u|python3-exceptiongroup python3-iniconfig python3-pluggy python3-tomli|Simple, powerful testing in Python3
python3-pyudev|0.24.0-1|194|33|||
python3-redis|4.3.4-3|1083|166|u|python3-async-timeout python3-deprecated|Persistent key-value database with network interface (Python 3 library)
python3-regex|0.1.20221031-2build1|1377|285|u||alternative regular expression module (Python 3)
python3-requests|2.31.0+dfsg-1ubuntu1.2|233|51|b||elegant and simple HTTP library for Python3, built for human beings
python3-resolvelib|1.0.1-1|121|26|u||
python3-rfc3339|1.1-4|32|7|u||
python3-rich|13.7.1-1|1044|189|b||
python3-s3transfer|0.10.1-1ubuntu2|313|55||python3-botocore|Amazon S3 Transfer Manager for Python3
python3-scipy|1.11.4-6build1|60287|15517|u|python3-decorator python3-numpy libblas3 libgfortran5 liblapack3 liblbfgsb0|scientific tools for Python 3
python3-seaborn|0.13.2-3|1066|225|u|python3-matplotlib python3-numpy python3-pandas python3-scipy|statistical visualization library for Python3
python3-serial|3.5-2|458|79|b||
python3-service-identity|24.1.0-1|52|11|b||
python3-setuptools|68.1.2-2ubuntu1.3|2234|397|b||Python3 Distutils Enhancements
python3-setuptools-whl|68.1.2-2ubuntu1.3|876|717|u||
python3-simplejson|3.19.2-1build2|259|55|||simple, fast, extensible JSON encoder/decoder for Python 3.x
python3-six|1.16.0-4|59|12|b||
python3-sklearn|1.4.1.post1+dfsg-1build1|12325|2261|u|python3-joblib python3-numpy python3-scipy python3-threadpoolctl python3-sklearn-lib|Python modules for machine learning and data mining - Python 3
python3-sklearn-lib|1.4.1.post1+dfsg-1build1|21808|3795|u|libgomp1 python3-numpy|low-level implementations and bindings for scikit-learn - Python 3
python3-smmap|6.0.0-1|91|21|u||pure Python implementation of a sliding window memory map manager
python3-sniffio|1.3.0-2|34|8|u||detect which async Python library is in use (Python3 version)
python3-socks|1.7.1+dfsg-1|77|23|u||Python 3 SOCKS client module
python3-software-properties|0.99.49.4|130|30|b||manage the repositories that you install software from
python3-soupsieve|2.5-1|163|33|||modern CSS selector implementation for BeautifulSoup (Python 3)
python3-sqlalchemy|1.4.50+ds1-1build1|6275|1020||python3-greenlet|SQL toolkit and Object Relational Mapper for Python 3
python3-sqlparse|0.4.4-1ubuntu0.2|165|34|||non-validating SQL parser for Python 3
python3-stack-data|0.6.3-1|96|23|u|python3-asttokens python3-executing python3-pure-eval|Better tracebacks for Python
python3-starlette|0.31.1-1|283|50|u|python3-anyio|ASGI library ideal for building high performance asyncio services
python3-statsmodels|0.14.1+dfsg-2build1|24564|5016|u|python3-numpy python3-pandas python3-patsy python3-scipy python3-statsmodels-lib|Python3 module for the estimation of statistical models
python3-statsmodels-lib|0.14.1+dfsg-2build1|8367|1492|u|python3-numpy|Python3 low-level implementations and bindings for statsmodels
python3-structlog|24.1.0-1|218|47|u||structured logging for Python (3.x)
python3-sympy|1.12-7|24386|3967|u|python3-mpmath|Computer Algebra System (CAS) in Python (Python 3)
python3-systemd|235-1build4|211|42|b||
python3-tabulate|0.8.10-1|136|39|||pretty-print tabular data in Python3
python3-termcolor|1.1.0-4|28|6|u||ANSII Color formatting for output in terminal - Python 3.x
python3-texttable|1.6.7-1|51|11|u||
python3-threadpoolctl|3.1.0-1|78|22|u||Python helpers for common threading libraries (BLAS, OpenMP)
python3-tk|3.12.3-0ubuntu1|463|102||blt libtk8.6 tk8.6-blt2.5|Tkinter - Writing Tk applications with Python 3.x
python3-toml|0.10.2-1|77|16|u||
python3-tomli|2.0.1-2|60|16|u||
python3-tornado|6.4.0-1ubuntu0.8|1750|314|||scalable, non-blocking web server and tools - Python 3 package
python3-tqdm|4.66.2-2|311|92|u||fast, extensible progress bar for Python 3 and CLI tool
python3-traitlets|5.5.0-2|467|85|u||Lightweight Traits-like package for Python 3
python3-twisted|24.3.0-1ubuntu0.3|12961|2063|b||
python3-typeshed|0.0~git20231111.6764465-3|10582|1275|u||collection of library stubs for Python, with static types
python3-typing-extensions|4.10.0-1|361|61|b||
python3-tz|2024.1-2|103|31|b||
python3-ufolib2|0.16.0+dfsg1-1|185|34|u|python3-fonttools|Unified Font Object (UFO) fonts library
python3-ujson|5.9.0-1build1|80|25|u|libdouble-conversion3|
python3-unicodedata2|15.1.0+ds-1build1|1244|362|u||Python unicodedata backport/updates
python3-update-manager|1:24.04.12|189|43|b||
python3-urllib3|2.0.7-1ubuntu0.8|461|96|b||
python3-userpath|1.9.1-1|45|9|u||
python3-uvicorn|0.27.1-1|237|40|u|python3-wsproto python3-h11 python3-uvloop|ASGI server implementation, using uvloop and httptools (Python3 version)
python3-uvloop|0.19.0+ds1-2.1|1854|562|u||fast implementation of asyncio event loop on top of libuv
python3-venv|3.12.3-0ubuntu2.1|6|1|u|python3.12-venv|venv module for python3 (default python3 version)
python3-virtualenv|20.25.0+ds-2|356|71|u|python3-pip-whl python3-setuptools-whl python3-wheel-whl python3-distlib python3-filelock python3-platformdirs|Python virtual environment creator
python3-wadllib|1.3.6-5|331|36|b||
python3-wcwidth|0.2.5+dfsg1-1.1ubuntu1|698|23|||determine printable width of a string on a terminal
python3-websocket|1.7.0-1|228|38|u||
python3-werkzeug|3.0.1-3ubuntu0.2|832|170||libjs-jquery|collection of utilities for WSGI applications (Python 3.x)
python3-wheel|0.42.0-2|238|53|ub||built-package format for Python
python3-wheel-whl|0.42.0-2|79|68|u||
python3-wrapt|1.15.0-2build3|153|35|||decorators, wrappers and monkey patching. - Python 3.x
python3-wsproto|1.2.0-1|102|24|u|python3-h11|WebSockets state-machine based protocol implementation (Python3)
python3-xkit|0.5.0ubuntu6|110|17|b||
python3-xmltodict|0.13.0-1ubuntu0.24.04.1|49|14|||
python3-yaml|6.0.1-2build2|512|123|b||YAML parser and emitter for Python3
python3-yarl|1.8.2-3build2|192|59|u|python3-multidict|yet another URL library for Python
python3-zipp|1.0.0-6ubuntu0.1|28|7|b||
python3-zmq|24.0.1-5build1|1425|287|u|python3-py libzmq5|Python3 bindings for 0MQ library
python3-zope.interface|6.1-1build1|923|137|b||
python3.12|3.12.3-1ubuntu0.19|742|651|b||
python3.12-dev|3.12.3-1ubuntu0.19|502|498||libpython3.12-dev|
python3.12-full|3.12.3-1ubuntu0.19|6|1|u|libpython3.12-testsuite python3.12-venv idle-python3.12 python3-lib2to3 python3-tk|
python3.12-minimal|3.12.3-1ubuntu0.19|7925|2334|b||
python3.12-venv|3.12.3-1ubuntu0.19|28|6|u|python3-pip-whl python3-setuptools-whl|
qemu-system-common|1:8.2.2+ds-0ubuntu1.20|7094|1255||libasound2t64 libbrlapi0.8 libcacard0 libpixman-1-0 liburing2 libusbredirparser1t64|
qemu-system-data|1:8.2.2+ds-0ubuntu1.20|9082|1797|||
qemu-system-x86|1:8.2.2+ds-0ubuntu1.20|58558|11217||libfdt1 libjpeg8 libpixman-1-0 libpmem1 librdmacm1t64 libslirp0 liburing2 qemu-system-common qemu-system-data seabios ipxe-qemu|QEMU full system emulation binaries (x86)
qemu-utils|1:8.2.2+ds-0ubuntu1.20|11054|2222||liburing2|QEMU utilities
r-base-core|4.3.3-2build2|43397|27071|u|zip libpaper-utils xdg-utils libblas3 libcairo2 libgomp1 libjpeg8 liblapack3 libpango-1.0-0 libpangocairo-1.0-0 libtiff6 libtk8.6 libxt6t64|GNU R core of statistical computation and graphics system
rake|13.0.6-3|272|62||ruby|
ranger|1.9.3-5ubuntu0.24.04.1|1142|231|u||Console File Manager with VI Key Bindings
rclone|1.60.1+dfsg-3ubuntu0.24.04.6|61187|16486|u||rsync for commercial cloud storage
rdma-core|50.0-2ubuntu0.2|214|64|||RDMA core userspace infrastructure and documentation
rdmacm-utils|50.0-2ubuntu0.2|344|74|u|librdmacm1t64|Examples for the librdmacm library
readline-common|8.2-4build1|77|56|b||
redis-server|5:7.0.15-1ubuntu0.24.04.6|183|52|u|redis-tools|Persistent key-value database with network interface
redis-tools|5:7.0.15-1ubuntu0.24.04.6|6333|1168|u|libatomic1 libjemalloc2 liblzf1|Persistent key-value database with network interface (client)
rename|2.02-1|62|20|u||Perl extension for renaming multiple files
ripgrep|14.1.0-1|5210|1551|u||Recursively searches directories for a regex pattern
rng-tools5|5-4.1|79|20|u||Daemon to use a Hardware TRNG
rpcbind|1.2.6-7ubuntu2|151|46|||
rpcsvc-proto|1.4.2-0ubuntu7|245|67|||
rsync|3.2.8-0ubuntu0.24.04.2|888|482|b||fast, versatile, remote (and local) file-copying tool
rsyslog|8.2312.0-3ubuntu9.7|1776|515|b||reliable system and kernel logging daemon
rt-tests|2.5-1|552|139|u||Test programs for rt kernels
ruby|1:3.2~ubuntu1|28|3||ruby3.2 libruby ruby-rubygems|Interpreter of object-oriented scripting language Ruby (default version)
ruby-net-telnet|0.2.0-1|57|13|||
ruby-optimist|3.0.0-2|53|14|u||
ruby-paint|2.2.0-1|45|16|u||
ruby-rubygems|3.4.20-1|1225|238||ruby|
ruby-sdbm|1.0.0-5build4|59|16||libruby3.2 libruby|
ruby-webrick|1.8.1-1ubuntu0.2|241|53|||
ruby-xmlrpc|0.3.2-2|104|25||ruby-webrick|
ruby3.2|3.2.3-1ubuntu0.24.04.9|141|51||rubygems-integration libruby3.2|
rubygems-integration|1.18|26|5|||
run-one|1.17-0ubuntu2|29|6|b||
runc|1.3.4-0ubuntu1~24.04.1|36080|9574|||Open Container Project - runtime
rustc|1.75.0+dfsg0ubuntu1-0ubuntu7.4|9672|3372||libstd-rust-dev gcc libc6-dev binutils|Rust systems programming language
s3cmd|2.4.0-2|557|128|u|python3-dateutil|command-line Amazon S3 client
s3fs|1.93-1build3|609|249|u|fuse libfuse2t64|FUSE-based file system backed by Amazon S3
sbsigntool|0.9.4-3.1ubuntu7|215|52|b||
schedtool|1.3.0-4|51|22|u||Queries/alters process' scheduling policy and CPU affinity
screen|4.9.1-1ubuntu1|996|654|b||terminal multiplexer with VT100/ANSI terminal emulation
screenfetch|3.9.1+20210523-2|266|58|u||Bash Screenshot Information Tool
seabios|1.16.3-2|859|175|||
secureboot-db|1.9build1|42|19|b||
sed|4.9-2ubuntu0.24.04.1|340|194|b||
sensible-utils|0.0.22|63|22|b||
sg3-utils|1.46-3ubuntu4.1|2803|840|b||utilities for devices using the SCSI command set
sg3-utils-udev|1.46-3ubuntu4.1|31|6|b||
sgml-base|1.31|66|11|b||
shared-mime-info|2.4-4|2852|474|b||
silversearcher-ag|2.2.0+git20200805-1.1|127|42|u||very fast grep-like program, alternative to ack-grep
slurm-client|23.11.4-1.2ubuntu5|2161|848|u|liblua5.1-0 slurm-wlm-basic-plugins munge|
slurm-wlm|23.11.4-1.2ubuntu5|333|287|u|slurmd slurmctld slurm-client|Slurm Workload Manager
slurm-wlm-basic-plugins|23.11.4-1.2ubuntu5|8344|2103|u|libhwloc15 libjwt2 liblua5.1-0 libmunge2|
slurmctld|23.11.4-1.2ubuntu5|1460|540|u|slurm-client slurm-wlm-basic-plugins munge|
slurmd|23.11.4-1.2ubuntu5|667|211|u|libhwloc15 slurm-wlm-basic-plugins munge|
smartmontools|7.4-2build1|2159|643|||control and monitor storage systems using S.M.A.R.T.
snapd|2.78+ubuntu24.04|79756|23166|b||Daemon and tooling that enable snap packages
socat|1.8.0.0-4ubuntu0.1|1614|374|||multipurpose relay for bidirectional data transfer
software-properties-common|0.99.49.4|192|14|b||manage the repositories that you install software from (common)
sosreport|4.11.2-0ubuntu0~24.04.2|2389|408|b||Set of tools to gather troubleshooting data from a system
sox|14.4.2+git20190427-4build4|190|103|u|libsox-fmt-alsa libsox-fmt-base libsox3|Swiss army knife of sound processing
sqlite3|3.45.1-1ubuntu2.12|572|144|||Command line interface for SQLite 3
squashfs-tools|1:4.6.1-1build1|473|189|b||Tool to create and append to squashfs filesystems
ssh-import-id|5.11-0ubuntu2.24.04.1|50|10|b||
sshfs|3.7.3-1.1build3|122|45|u||filesystem client based on SSH File Transfer Protocol
sshguard|2.4.2-1|1723|407|u||Protects from brute force attacks against ssh
sshpass|1.09-1|35|12|u||Non-interactive ssh password authentication
ssl-cert|1.1.2ubuntu1|66|18|||
strace|6.8-0ubuntu2|2103|584|b||System call tracer
stress|1.0.7-1|51|18|u||tool to impose load on and stress test a computer system
stress-ng|0.17.06-1build1|8646|1744|u|libegl1 libgbm1 libgles2 libipsec-mb1 libjpeg8 libjudydebian1 libsctp1|tool to load and stress a computer
sudo|1.9.15p5-3ubuntu5.24.04.5|3496|955|b||Provide limited super user privileges to specific users
supervisor|4.2.5-1ubuntu0.1|1678|286|u||System for controlling process state
sysstat|12.6.1-2|1452|489|b||system performance tools for Linux
systemd|255.4-1ubuntu8.19|11752|3476|b||system and service manager
systemd-container|255.4-1ubuntu8.19|1397|417|||
systemd-dev|255.4-1ubuntu8.19|723|108|b||
systemd-hwe-hwdb|255.1.7|19|4|b||
systemd-resolved|255.4-1ubuntu8.19|891|297|b||
systemd-sysv|255.4-1ubuntu8.19|127|12|b||
systemd-timesyncd|255.4-1ubuntu8.19|204|35|b||
sysvinit-utils|3.08-6ubuntu3|107|34|b||
t1utils|1.41-4build3|275|61|||
tar|1.35+dfsg-3ubuntu0.5|720|259|b||GNU version of the tar archiving utility
tcl|8.6.14build1|20|4|b||
tcl-dev|8.6.14build1|39|6||tcl8.6-dev|
tcl-expect|5.45.4-3|237|110|u||
tcl8.6|8.6.14+dfsg-1build1|42|15|b||
tcl8.6-dev|8.6.14+dfsg-1build1|4635|1000||dpkg-dev zlib1g-dev|
tcpdump|4.99.4-3ubuntu4.24.04.1|1313|479|b||command-line network traffic analyzer
telnet|0.17+2.5-3ubuntu4.2|47|4|b||transitional dummy package for inetutils-telnet default switch
terser|5.19.2-1|23|4|u|node-commander node-terser nodejs|
tesseract-ocr|5.3.4-1build5|1103|328|u|libcairo2 libfontconfig1 libharfbuzz0b liblept5 libpango-1.0-0 libpangocairo-1.0-0 libtesseract5 tesseract-ocr-eng tesseract-ocr-osd|Tesseract command line OCR tool
tesseract-ocr-eng|1:4.1.0-2|4031|1818|u||
tesseract-ocr-osd|1:4.1.0-2|10330|3841|u||
tex-common|6.18|144|33|u||
texlive-base|2023.20240207-1|43685|21747|u|tex-common libpaper-utils texlive-binaries xdg-utils|
texlive-binaries|2023.20230311.66589-9build3|32966|8529|u|libptexenc1 libkpathsea6 libsynctex2 libtexlua53-5 t1utils tex-common libcairo2 libfontconfig1 libfreetype6 libgraphite2-3 libharfbuzz0b libpaper1 libpixman-1-0 libpotrace0 libteckit0 libxaw7 libxi6 libxmu6 libxpm4 libxt6t64 libzzip-0-13t64|
texlive-latex-base|2023.20240207-1|13201|1238|u|tex-common fonts-lmodern texlive-base texlive-binaries|TeX Live: LaTeX fundamental packages
thin-provisioning-tools|0.9.0-2ubuntu5.1|1461|436|b||Tools for handling thinly provisioned device-mapper meta-data
time|1.9-0.2build1|126|45|b||GNU time program for measuring CPU resource usage
tini|0.19.0-1|815|276|u||tiny but valid init for containers
tk|8.6.14build1|20|3||tk8.6|
tk-dev|8.6.14build1|23|3||tk8.6-dev tk tcl-dev|Toolkit for Tcl and X11 (default version) - development files
tk8.6|8.6.14-1build1|41|13||libtk8.6|
tk8.6-blt2.5|2.5.3+dfsg-7build1|1965|630||libtk8.6|
tk8.6-dev|8.6.14-1build1|3309|788||dpkg-dev x11proto-core-dev libx11-dev libxss-dev libxext-dev libxft-dev tcl8.6-dev libtk8.6 tk8.6|
tldr|0.9.2-5|15|3|u|tldr-hs|transitional package
tldr-hs|0.9.2-5|26805|4623|u|libcmark0.30.2|
tmux|3.4-1ubuntu0.3|1160|481|b||terminal multiplexer
tnftp|20230507-2build3|233|103|b||
toilet|0.3-1.4build1|47|12|u|libcaca0 toilet-fonts|display large colourful characters in text mode
toilet-fonts|0.3-1.4build1|782|713|u||
tpm-udev|0.6ubuntu1|28|4|b||
trace-cmd|3.2-1ubuntu2|1419|336|b||
traceroute|1:2.1.5-1|158|61|ub||Traces the route taken by packets over an IPv4/IPv6 network
tree|2.1.1-2ubuntu3.24.04.2|108|47|u||displays an indented directory tree, in color
tuned|2.21.0-1ubuntu2|902|180|u|python3-linux-procfs python3-pyudev virt-what|daemon for monitoring and adaptive tuning of system devices
tzdata|2026f-0ubuntu0.24.04.1|1391|283|b||time zone and daylight-saving time data
tzdata-legacy|2026f-0ubuntu0.24.04.1|1154|95|||
ubuntu-drivers-common|1:0.9.7.6ubuntu3.7|285|66|b||Detect and install additional Ubuntu driver packages
ubuntu-keyring|2023.11.28.1|29|11|b||
ubuntu-minimal|1.539.2|17|11|b||
ubuntu-mono|24.04-0ubuntu1|5567|151||adwaita-icon-theme hicolor-icon-theme humanity-icon-theme|
ubuntu-pro-client|38ubuntu0~24.04|1372|259|b||
ubuntu-pro-client-l10n|38ubuntu0~24.04|97|20|b||
ubuntu-release-upgrader-core|1:24.04.29|268|27|b||
ubuntu-server|1.539.2|17|11|b||
ubuntu-server-minimal|1.539.2|17|11|b||
ubuntu-standard|1.539.2|17|11|b||
ucf|3.0043+nmu1|214|57|b||
udev|255.4-1ubuntu8.19|10854|1875|b||
udisks2|2.10.1-6ubuntu1.5|1264|298|b||
ufw|0.36.2-6|849|169|b||program for managing a Netfilter firewall
unattended-upgrades|2.9.1+nmu4ubuntu1|412|51|b||automatic installation of security upgrades
unicode-data|15.1.0-1|39485|8879|u||Property data for the Unicode character set
unixodbc-common|2.3.12-1ubuntu0.24.04.1|25|9|||Common ODBC configuration files
unminimize|0.2.1|16|4|b||
unrar-free|1:0.1.3-1build2|56|15|u||Unarchiver for .rar files
unzip|6.0-28ubuntu4.1|375|174|b||De-archiver for .zip files
update-manager-core|1:24.04.12|124|12|b||
update-notifier-common|3.192.68.2|1515|207|b||
usb-modeswitch|2.6.1-3ubuntu3|130|44|b||
usb-modeswitch-data|20191128-6|84|30|b||
usb.ids|2024.03.18-1|724|223|b||
usbutils|1:017-3build1|321|85|b||Linux USB utilities
util-linux|2.39.3-9ubuntu6.7|3439|1128|b||miscellaneous system utilities
uuid-dev|2.39.3-9ubuntu6.7|123|34||libc6-dev|Universally Unique ID library - headers and static libraries
uuid-runtime|2.39.3-9ubuntu6.7|152|33|b||
valgrind|1:3.22.0-0ubuntu3|76943|14911||libc6-dbg|instrumentation framework for building dynamic analysis tools
vim|2:9.1.0016-1ubuntu7.22|4137|1881|b||Vi IMproved - enhanced vi editor
vim-common|2:9.1.0016-1ubuntu7.22|1855|389|b||
vim-nox|2:9.1.0016-1ubuntu7.22|4736|2102|u|liblua5.1-0 libruby3.2|Vi IMproved - enhanced vi editor - with scripting languages support
vim-runtime|2:9.1.0016-1ubuntu7.22|36541|7274|b||
vim-tiny|2:9.1.0016-1ubuntu7.22|1809|807|b||
virt-what|1.25-2|52|16|u||
w3m|0.5.3+git20230121-2ubuntu5|2652|1117||libgc1|WWW browsable pager with excellent tables/frames support
webpack|5.76.1+dfsg1+~cs17.16.16-1|5165|726|u|node-acorn node-browserslist node-chrome-trace-event node-postcss node-commander node-enhanced-resolve node-es-module-lexer node-eslint-scope node-eslint-visitor-keys node-events node-graceful-fs node-jest-debbundle node-interpret node-jest-worker node-json-parse-better-errors node-loader-runner node-mime-types node-neo-async node-p-limit node-rechoir node-schema-utils node-serialize-javascript node-source-map node-tapable eslint node-watchpack node-webassemblyjs node-webpack-sources nodejs terser|
wget|1.21.4-1ubuntu4.6|920|335|b||retrieves files from the web
whiptail|0.52.24-2ubuntu2|56|18|b||Displays user-friendly dialog boxes from shell scripts
whois|5.5.22|272|52|||intelligent WHOIS client
wireguard|1.0.20210914-1ubuntu4|15|3|u|wireguard-tools|fast, modern, secure kernel VPN tunnel (metapackage)
wireguard-tools|1.0.20210914-1ubuntu4|322|89|||
x11-apps|7.7+11build3|2434|709||libsm6 libx11-xcb1 libxaw7 libxcb-damage0 libxcb-present0 libxcb-xfixes0 libxcursor1 libxft2 libxi6 libxkbfile1 libxmu6 libxrender1 libxt6t64|X applications
x11-common|1:7.7+23ubuntu3|277|22|||
x11-xkb-utils|7.7+8build2|488|170||libxaw7 libxkbfile1 libxrandr2 libxt6t64|
x11proto-core-dev|2023.2-1|11|2||x11proto-dev|
x11proto-dev|2023.2-1|1685|602||xorg-sgml-doctools|
x11proto-render-dev|2:2023.2-1|11|2||x11proto-dev|
x11proto-scrnsaver-dev|2023.2-1|11|2||x11proto-dev|
xauth|1:1.1.2-1build1|72|26|b||
xdg-user-dirs|0.18-1build1|152|18|b||
xdg-utils|1.1.3-4.1ubuntu3|323|62|||
xfonts-encodings|1:1.0.5-0ubuntu2|664|578||x11-common|
xfonts-utils|1:7.7+6build3|431|94||libfontenc1 libfreetype6 x11-common xfonts-encodings|
xfsprogs|6.6.0-1ubuntu2.1|2996|901|b||Utilities for managing the XFS filesystem
xkb-data|2.41-2ubuntu1.1|4156|397|b||
xml-core|0.19|114|20|b||
xorg-sgml-doctools|1:1.11-1.1|78|11|||
xserver-common|2:21.1.12-1ubuntu1.9|151|35||x11-common x11-xkb-utils|
xtrans-dev|1.4.0-1|302|69|||
xvfb|2:21.1.12-1ubuntu1.9|2141|877|u|xserver-common libgl1 libpixman-1-0 libxfont2 x11-xkb-utils|Virtual Framebuffer 'fake' X server
xxd|2:9.1.0016-1ubuntu7.22|155|66|b||tool to make (or reverse) a hex dump
xz-utils|5.6.1+really5.4.5-1ubuntu0.4|732|267|b||XZ-format compression utilities
yasm|1.3.0-4|2100|483|u||modular assembler with multiple syntaxes support
yq|3.1.0-3|69|17|u|python3-argcomplete python3-toml python3-xmltodict|Command-line YAML processor - jq wrapper for YAML documents
zerofree|1.1.1-1build5|29|8|b||
zfsutils-linux|2.2.2-0ubuntu9.5|1761|551||libnvpair3linux libuutil3linux libzfs4linux libzpool5linux|command-line tools to manage OpenZFS filesystems
zip|3.0-13ubuntu0.3|536|176|||Archiver for .zip files
zlib1g|1:1.3.dfsg-3.1ubuntu2.3|163|63|b||
zlib1g-dev|1:1.3.dfsg-3.1ubuntu2.3|1322|894||libc6-dev|compression library - development
zsh|5.9-6ubuntu2|2431|812||zsh-common|shell with lots of features
zsh-common|5.9-6ubuntu2|16248|4173|||
zstd|1.5.5+dfsg2-2ubuntu0.1|1799|645|b||fast lossless compression algorithm -- CLI tool`;
