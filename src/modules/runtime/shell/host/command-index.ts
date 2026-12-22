/**
 * What the packages of the index in apt-index.ts put into /usr/bin and /usr/sbin, from the archive's own list of files
 * (Contents-amd64.gz of noble). *part of every server image|commands|commands for administrators
 */
export const COMMAND_INDEX = `2to3|2to3
7zip|7z 7za 7zr p7zip
*acl|chacl getfacl setfacl
*adduser||addgroup adduser delgroup deluser
ansible|ansible-community
ansible-core|ansible ansible-config ansible-connection ansible-console ansible-doc ansible-galaxy ansible-inventory ansible-playbook ansible-pull ansible-test ansible-vault
apache2||a2disconf a2dismod a2dissite a2enconf a2enmod a2ensite a2query apache2ctl apachectl
apache2-bin||apache2
apache2-utils|ab checkgid fcgistarter htcacheclean htdbm htdigest htpasswd logresolve rotatelogs|check_forensic httxt2dbm split-logfile
*apparmor|aa-enabled aa-exec aa-features-abi|aa-load aa-remove-unknown aa-status aa-teardown apparmor_parser apparmor_status
*apport|apport-bug apport-cli apport-collect apport-unpack oem-getlogs ubuntu-bug
*appstream|appstreamcli
*apt|apt apt-cache apt-cdrom apt-config apt-get apt-key apt-mark
apt-file|apt-file
*apt-utils|apt-extracttemplates apt-ftparchive apt-sortpkgs
aptitude|aptitude-curses
aptitude-common|aptitude-changelog-parser aptitude-create-state-bundle aptitude-run-state-bundle
aria2|aria2c
at|at atq atrm batch|atd
auditd|aulast aulastlog ausyscall auvirt|audisp-af_unix audisp-syslog auditctl auditd augenrules aureport ausearch autrace
autoconf|autoconf autoheader autom4te autoreconf autoscan autoupdate ifnames
autojump|autojump
automake|aclocal-1.16 automake-1.16
autossh|autossh autossh-argv0 rscreen rtmux ruscreen
autotools-dev|dh_autotools-dev_restoreconfig dh_autotools-dev_updateconfig
axel|axel
*base-files|locale-check
*base-passwd||update-passwd
*bash|bash bashbug clear_console rbash
*bash-completion|dh_bash-completion
bat|batcat
*bc|bc
*bcache-tools||bcache-super-show make-bcache
*bind9-dnsutils|delv dig mdig nslookup nsupdate
*bind9-host|host
binutils|addr2line ar as c++filt dwp elfedit gold gp-archive gp-collect-app gp-display-html gp-display-src gp-display-text gprof gprofng ld ld.bfd ld.gold nm objcopy objdump ranlib readelf size strings strip
binutils-x86-64-linux-gnu|x86_64-linux-gnu-addr2line x86_64-linux-gnu-ar x86_64-linux-gnu-as x86_64-linux-gnu-c++filt x86_64-linux-gnu-dwp x86_64-linux-gnu-elfedit x86_64-linux-gnu-gold x86_64-linux-gnu-gp-archive x86_64-linux-gnu-gp-collect-app x86_64-linux-gnu-gp-display-html x86_64-linux-gnu-gp-display-src x86_64-linux-gnu-gp-display-text x86_64-linux-gnu-gprof x86_64-linux-gnu-gprofng x86_64-linux-gnu-ld x86_64-linux-gnu-ld.bfd x86_64-linux-gnu-ld.gold x86_64-linux-gnu-nm x86_64-linux-gnu-objcopy x86_64-linux-gnu-objdump x86_64-linux-gnu-ranlib x86_64-linux-gnu-readelf x86_64-linux-gnu-size x86_64-linux-gnu-strings x86_64-linux-gnu-strip
bison|bison bison.yacc
*bolt|boltctl
bpfcc-tools||argdist-bpfcc bashreadline-bpfcc bindsnoop-bpfcc biolatency-bpfcc biolatpcts-bpfcc biopattern-bpfcc biosnoop-bpfcc biotop-bpfcc bitesize-bpfcc bpflist-bpfcc btrfsdist-bpfcc btrfsslower-bpfcc cachestat-bpfcc cachetop-bpfcc capable-bpfcc cobjnew-bpfcc compactsnoop-bpfcc cpudist-bpfcc cpuunclaimed-bpfcc criticalstat-bpfcc dbslower-bpfcc dbstat-bpfcc dcsnoop-bpfcc dcstat-bpfcc deadlock-bpfcc dirtop-bpfcc drsnoop-bpfcc execsnoop-bpfcc exitsnoop-bpfcc ext4dist-bpfcc ext4slower-bpfcc filegone-bpfcc filelife-bpfcc fileslower-bpfcc filetop-bpfcc funccount-bpfcc funcinterval-bpfcc funclatency-bpfcc funcslower-bpfcc gethostlatency-bpfcc hardirqs-bpfcc inject-bpfcc javacalls-bpfcc javaflow-bpfcc javagc-bpfcc javaobjnew-bpfcc javastat-bpfcc javathreads-bpfcc killsnoop-bpfcc klockstat-bpfcc kvmexit-bpfcc llcstat-bpfcc mdflush-bpfcc memleak-bpfcc mountsnoop-bpfcc mysqld_qslower-bpfcc netqtop-bpfcc nfsdist-bpfcc nfsslower-bpfcc nodegc-bpfcc nodestat-bpfcc offcputime-bpfcc offwaketime-bpfcc oomkill-bpfcc opensnoop-bpfcc perlcalls-bpfcc perlflow-bpfcc perlstat-bpfcc phpcalls-bpfcc phpflow-bpfcc phpstat-bpfcc pidpersec-bpfcc ppchcalls-bpfcc profile-bpfcc pythoncalls-bpfcc pythonflow-bpfcc pythongc-bpfcc pythonstat-bpfcc rdmaucma-bpfcc readahead-bpfcc reset-trace-bpfcc rubycalls-bpfcc rubyflow-bpfcc rubygc-bpfcc rubyobjnew-bpfcc rubystat-bpfcc runqlat-bpfcc runqlen-bpfcc runqslower-bpfcc shmsnoop-bpfcc slabratetop-bpfcc sofdsnoop-bpfcc softirqs-bpfcc solisten-bpfcc sslsniff-bpfcc stackcount-bpfcc statsnoop-bpfcc syncsnoop-bpfcc syscount-bpfcc tclcalls-bpfcc tclflow-bpfcc tclobjnew-bpfcc tclstat-bpfcc tcpaccept-bpfcc tcpcong-bpfcc tcpconnect-bpfcc tcpconnlat-bpfcc tcpdrop-bpfcc tcplife-bpfcc tcpretrans-bpfcc tcprtt-bpfcc tcpstates-bpfcc tcpsubnet-bpfcc tcpsynbl-bpfcc tcptop-bpfcc tcptracer-bpfcc threadsnoop-bpfcc tplist-bpfcc trace-bpfcc ttysnoop-bpfcc ucalls uflow ugc uobjnew ustat uthreads vfscount-bpfcc vfsstat-bpfcc virtiostat-bpfcc wakeuptime-bpfcc xfsdist-bpfcc xfsslower-bpfcc zfsdist-bpfcc zfsslower-bpfcc
bpftrace|bpftrace bpftrace-aotrt|bashreadline.bt biolatency-kp.bt biolatency.bt biosnoop.bt biostacks.bt bitesize.bt capable.bt cpuwalk.bt dcsnoop.bt execsnoop.bt gethostlatency.bt killsnoop.bt loads.bt mdflush.bt naptime.bt oomkill.bt opensnoop.bt pidpersec.bt runqlat.bt runqlen.bt setuids.bt ssllatency.bt sslsnoop.bt statsnoop.bt swapin.bt syncsnoop.bt syscount.bt tcpaccept.bt tcpconnect.bt tcpdrop.bt tcplife.bt tcpretrans.bt tcpsynbl.bt threadsnoop.bt undump.bt vfscount.bt vfsstat.bt writeback.bt xfsdist.bt
*bsdextrautils|col colcrt colrm column hd hexdump look ul write
*bsdutils|logger renice script scriptlive scriptreplay wall
btop|btop
*btrfs-progs|btrfs btrfs-convert btrfs-find-root btrfs-image btrfs-map-logical btrfs-select-super btrfsck btrfstune|fsck.btrfs mkfs.btrfs
bubblewrap|bwrap
*busybox-static|busybox static-sh
*byobu|byobu byobu-config byobu-ctrl-a byobu-disable byobu-disable-prompt byobu-enable byobu-enable-prompt byobu-export byobu-janitor byobu-keybindings byobu-launch byobu-launcher byobu-launcher-install byobu-launcher-uninstall byobu-layout byobu-prompt byobu-quiet byobu-reconnect-sockets byobu-screen byobu-select-backend byobu-select-profile byobu-select-session byobu-shell byobu-silent byobu-status byobu-status-detail byobu-tmux byobu-ugraph byobu-ulevel purge-old-kernels
*bzip2|bunzip2 bzcat bzcmp bzdiff bzegrep bzexe bzfgrep bzgrep bzip2 bzip2recover bzless bzmore
*ca-certificates||update-ca-certificates
cargo|cargo
ccache|ccache|update-ccache-symlinks
certbot|certbot letsencrypt
cgroup-tools|cgclassify cgcreate cgdelete cgexec cgget cgset cgsnapshot lscgroup lssubsys|cgclear cgconfigparser cgrulesengd
chrony|chronyc|chronyd
cifs-utils|cifscreds getcifsacl setcifsacl smb2-quota smbinfo|cifs.idmap cifs.upcall mount.cifs mount.smb3
clang|asan_symbolize clang clang++
clang-16|asan_symbolize-16 clang++-16 clang-16 clang-cpp-16
clang-18|asan_symbolize-18 clang++-18 clang-18 clang-cpp-18
*cloud-guest-utils|ec2metadata growpart vcs-run
*cloud-init|cloud-id cloud-init cloud-init-per
cmake|cmake cpack ctest
conmon|conmon
*console-setup|ckbcomp setupcon
containerd|containerd containerd-shim containerd-shim-runc-v1 containerd-shim-runc-v2 containerd-stress ctr
*coreutils|[ arch b2sum base32 base64 basename basenc cat chcon chgrp chmod chown cksum comm cp csplit cut date dd df dir dircolors dirname du echo env expand expr factor false fmt fold groups head hostid id install join link ln logname ls md5sum md5sum.textutils mkdir mkfifo mknod mktemp mv nice nl nohup nproc numfmt od paste pathchk pinky pr printenv printf ptx pwd readlink realpath rm rmdir runcon seq sha1sum sha224sum sha256sum sha384sum sha512sum shred shuf sleep sort split stat stdbuf stty sum sync tac tail tee test timeout touch tr true truncate tsort tty uname unexpand uniq unlink users vdir wc who whoami yes|chroot
cowsay|cowsay cowthink
*cpio|cpio mt-gnu
cpp|cpp
cpp-13|cpp-13
cpp-13-x86-64-linux-gnu|x86_64-linux-gnu-cpp-13
cpp-x86-64-linux-gnu|x86_64-linux-gnu-cpp
cpufrequtils|cpufreq-aperf cpufreq-info cpufreq-set
*cron|crontab|cron
crun|crun
*cryptsetup||cryptdisks_start cryptdisks_stop luksformat
*cryptsetup-bin||cryptsetup integritysetup veritysetup
*curl|curl
*dash|dash sh
*dbus-bin|dbus-cleanup-sockets dbus-monitor dbus-send dbus-update-activation-environment dbus-uuidgen
*dbus-daemon|dbus-daemon dbus-run-session
*debconf|debconf debconf-apt-progress debconf-communicate debconf-copydb debconf-escape debconf-set-selections debconf-show|dpkg-preconfigure dpkg-reconfigure
debconf-utils|debconf-get-selections debconf-getlang debconf-loadtemplate debconf-mergetemplate
*debianutils|ischroot run-parts savelog tempfile which.debianutils|add-shell installkernel remove-shell update-shells
*dhcpcd-base||dhcpcd
dialog|dialog
*diffutils|cmp diff diff3 sdiff
direnv|direnv
*dirmngr|dirmngr dirmngr-client
*distro-info|debian-distro-info distro-info ubuntu-distro-info
dkms||dkms
*dmeventd||dmeventd
*dmidecode||biosdecode dmidecode ownership vpddecode
*dmsetup||blkdeactivate dmsetup dmstats
docker-compose|docker-compose
docker.io|docker docker-init docker-proxy dockerd
dos2unix|dos2unix mac2unix unix2dos unix2mac
*dosfstools||dosfsck dosfslabel fatlabel fsck.fat fsck.msdos fsck.vfat mkdosfs mkfs.fat mkfs.msdos mkfs.vfat
*dpkg|dpkg dpkg-deb dpkg-divert dpkg-maintscript-helper dpkg-query dpkg-realpath dpkg-split dpkg-statoverride dpkg-trigger update-alternatives|start-stop-daemon
dpkg-dev|dpkg-architecture dpkg-buildapi dpkg-buildflags dpkg-buildpackage dpkg-buildtree dpkg-checkbuilddeps dpkg-distaddfile dpkg-genbuildinfo dpkg-genchanges dpkg-gencontrol dpkg-gensymbols dpkg-mergechangelogs dpkg-name dpkg-parsechangelog dpkg-scanpackages dpkg-scansources dpkg-shlibdeps dpkg-source dpkg-vendor
*e2fsprogs|chattr lsattr|badblocks debugfs dumpe2fs e2freefrag e2fsck e2image e2label e2mmpstatus e2scrub e2scrub_all e2undo e4crypt e4defrag filefrag fsck.ext2 fsck.ext3 fsck.ext4 mke2fs mkfs.ext2 mkfs.ext3 mkfs.ext4 mklost+found resize2fs tune2fs
*eatmydata|eatmydata
*ed|ed red
*eject|eject
emacs-bin-common|ctags.emacs ebrowse.emacs etags.emacs
emacs-nox|emacs-nox emacsclient.emacs
entr|entr
environment-modules|add.modules envml mkroot modulecmd
eslint|eslint
*ethtool||ethtool
expect|autoexpect autopasswd cryptdir decryptdir dislocate expect expect_autoexpect expect_autopasswd expect_cryptdir expect_decryptdir expect_dislocate expect_ftp-rfc expect_kibitz expect_lpunlock expect_mkpasswd expect_multixterm expect_passmass expect_rftp expect_rlogin-cwd expect_timed-read expect_timed-run expect_tknewsbiff expect_tkpasswd expect_unbuffer expect_weather expect_xkibitz expect_xpstat ftp-rfc kibitz lpunlock multixterm passmass rlogin-cwd timed-read timed-run tknewsbiff tkpasswd unbuffer xkibitz xpstat
fail2ban|fail2ban-client fail2ban-python fail2ban-regex fail2ban-server fail2ban-testcases
fd-find|fdfind
*fdisk||cfdisk fdisk sfdisk
ffmpeg|ffmpeg ffplay ffprobe qt-faststart
figlet|chkfont figlet-figlet figlist showfigfonts
*file|file
*finalrd|finalrd
*findutils|find xargs
fio|fio fio-btrace2fio fio-dedupe fio-genzipf fio-verify-state fio2gnuplot fio_generate_plots fio_jsonplus_clat2csv genfio
fish|fish fish_indent fish_key_reader
flex|flex flex++ lex
fontconfig|fc-cache fc-cat fc-conflist fc-list fc-match fc-pattern fc-query fc-scan fc-validate
fuse|fusermount ulockmgr_server|mount.fuse
*fuse3|fusermount fusermount3|mount.fuse mount.fuse3
*fwupd|dbxtool fwupdmgr fwupdtool
fzf|fzf fzf-tmux
g++|g++
g++-13|g++-13
g++-13-x86-64-linux-gnu|x86_64-linux-gnu-g++-13
g++-x86-64-linux-gnu|x86_64-linux-gnu-g++
*gawk|gawk gawkbug
gcc|c89-gcc c99-gcc gcc gcc-ar gcc-nm gcc-ranlib gcov gcov-dump gcov-tool lto-dump
gcc-13|gcc-13 gcc-ar-13 gcc-nm-13 gcc-ranlib-13 gcov-13 gcov-dump-13 gcov-tool-13 lto-dump-13
gcc-13-x86-64-linux-gnu|x86_64-linux-gnu-gcc-13 x86_64-linux-gnu-gcc-ar-13 x86_64-linux-gnu-gcc-nm-13 x86_64-linux-gnu-gcc-ranlib-13 x86_64-linux-gnu-gcov-13 x86_64-linux-gnu-gcov-dump-13 x86_64-linux-gnu-gcov-tool-13 x86_64-linux-gnu-lto-dump-13
gcc-x86-64-linux-gnu|x86_64-linux-gnu-gcc x86_64-linux-gnu-gcc-ar x86_64-linux-gnu-gcc-nm x86_64-linux-gnu-gcc-ranlib x86_64-linux-gnu-gcov x86_64-linux-gnu-gcov-dump x86_64-linux-gnu-gcov-tool x86_64-linux-gnu-lto-dump
gdb|gcore gdb gdb-add-index gdbtui
*gdisk||cgdisk fixparts gdisk sgdisk
genders|nodeattr
*gettext-base|envsubst gettext gettext.sh ngettext
gfortran|gfortran
gfortran-13|gfortran-13
gfortran-13-x86-64-linux-gnu|x86_64-linux-gnu-gfortran-13
gfortran-x86-64-linux-gnu|x86_64-linux-gnu-gfortran
ghostscript|dvipdf eps2eps ghostscript gs gsbj gsdj gsdj500 gslj gslp gsnd pdf2dsc pdf2ps pf2afm pfbtopfa pphs printafm ps2ascii ps2epsi ps2pdf ps2pdf12 ps2pdf13 ps2pdf14 ps2pdfwr ps2ps ps2ps2 ps2txt|update-gsfontmap
*git|git git-receive-pack git-shell git-upload-archive git-upload-pack scalar
git-lfs|git-lfs
glances|glances
*gnupg-utils|gpgparsemail gpgsplit gpgtar kbxutil lspgpot migrate-pubring-from-classic-gpg watchgnupg|addgnupghome applygnupgdefaults
golang-go|go gofmt
google-perftools|google-pprof pprof-symbolize
gosu||gosu
*gpg|gpg
*gpg-agent|gpg-agent
*gpg-wks-client|gpg-wks-client
*gpgconf|gpg-connect-agent gpgconf
*gpgsm|gpgsm
*gpgv|gpgv
graphviz|acyclic bcomps ccomps circo cluster diffimg dijkstra dot dot2gxl dot_builtins dotty edgepaint fdp gc gml2gv graphml2gv gv2gml gv2gxl gvcolor gvgen gvmap gvmap.sh gvpack gvpr gxl2dot gxl2gv lefty lneato mingle mm2gv neato nop osage patchwork prune sccmap sfdp tred twopi unflatten vimdot
*grep|egrep fgrep grep rgrep
*groff-base|eqn geqn gpic groff grog grops grotty gtbl neqn nroff pic preconv soelim tbl troff
gtk-update-icon-cache|gtk-update-icon-cache|update-icon-caches
gyp|gyp
*gzip|gunzip gzexe gzip uncompress zcat zcmp zdiff zegrep zfgrep zforce zgrep zless zmore znew
handlebars|handlebars
haproxy|halog|halog haproxy
hashcat|hashcat
haveged||haveged
hdf5-helpers|h5c++ h5cc h5fc
*hdparm||hdparm
*hostname|dnsdomainname domainname hostname nisdomainname ypdomainname
*htop|htop
hwloc|hwloc-annotate hwloc-bind hwloc-calc hwloc-compress-dir hwloc-diff hwloc-distrib hwloc-gather-cpuid hwloc-gather-topology hwloc-info hwloc-ls hwloc-patch hwloc-ps lstopo lstopo-no-graphics|hwloc-dump-hwdata
hwloc-nox|hwloc-annotate hwloc-bind hwloc-calc hwloc-compress-dir hwloc-diff hwloc-distrib hwloc-gather-cpuid hwloc-gather-topology hwloc-info hwloc-ls hwloc-patch hwloc-ps lstopo lstopo-no-graphics|hwloc-dump-hwdata
hyperfine|hyperfine
ibverbs-utils|ibv_asyncwatch ibv_devices ibv_devinfo ibv_rc_pingpong ibv_srq_pingpong ibv_uc_pingpong ibv_ud_pingpong ibv_xsrq_pingpong
icu-devtools|derb genbrk gencfu gencnval gendict genrb icuexportdata icuinfo makeconv pkgdata uconv|escapesrc genccode gencmn gennorm2 gensprep icupkg
idle|idle
idle-python3.12|idle-python3.12
ieee-data||update-ieee-data
iftop||iftop
imagemagick-6.q16|animate-im6.q16 compare-im6.q16 composite-im6.q16 conjure-im6.q16 convert-im6.q16 display-im6.q16 identify-im6.q16 import-im6.q16 mogrify-im6.q16 montage-im6.q16 stream-im6.q16
*inetutils-telnet|inetutils-telnet
infiniband-diags||check_lft_balance dump_fts dump_lfts dump_mfts ibaddr ibcacheedit ibccconfig ibccquery ibfindnodesusing ibhosts ibidsverify iblinkinfo ibnetdiscover ibnodes ibping ibportstate ibqueryerrors ibroute ibrouters ibstat ibstatus ibswitches ibsysstat ibtracert perfquery saquery sminfo smpdump smpquery vendstat
*info|info
*init-system-helpers|deb-systemd-helper deb-systemd-invoke|invoke-rc.d service update-rc.d
*initramfs-tools||update-initramfs
*initramfs-tools-core|lsinitramfs unmkinitramfs|mkinitramfs
inotify-tools|fsnotifywait fsnotifywatch inotifywait inotifywatch
*install-info|ginstall-info install-info|update-info-dir
inxi|inxi
iotop||iotop-py
iperf3|iperf3
ipmitool|ipmitool|ipmievd
*iproute2|ctstat ip lnstat nstat rdma routel rtstat ss|arpd bridge dcb devlink genl ip rtacct rtmon tc tipc vdpa
ipset||ipset ipset-translate
*iptables|iptables-xml|arptables-nft arptables-nft-restore arptables-nft-save ebtables-nft ebtables-nft-restore ebtables-nft-save ebtables-translate ip6tables-apply ip6tables-legacy ip6tables-legacy-restore ip6tables-legacy-save ip6tables-nft ip6tables-nft-restore ip6tables-nft-save ip6tables-restore-translate ip6tables-translate iptables-apply iptables-legacy iptables-legacy-restore iptables-legacy-save iptables-nft iptables-nft-restore iptables-nft-save iptables-restore-translate iptables-translate nfnl_osf xtables-legacy-multi xtables-monitor xtables-nft-multi
*iputils-ping|ping ping4 ping6
*iputils-tracepath|tracepath
irqbalance||irqbalance irqbalance-ui
java-common||update-java-alternatives
jnettop||jnettop
john||john mailer unafs unique unshadow
*jq|jq
*kbd|chvt codepage deallocvt dumpkeys fgconsole getkeycodes kbd_mode kbdinfo loadkeys loadunimap mapscrn mk_modmap openvt psfaddtable psfgettable psfstriptable psfxtable resizecons screendump setfont setkeycodes setleds setlogcons setmetamode showconsolefont showkey splitfont unicode_start unicode_stop|kbdrate setvesablank setvtrgb vcstime
keyutils|keyctl|key.dns_resolver request-key
*kmod|kmod lsmod|depmod insmod lsmod modinfo modprobe rmmod
*kpartx||kpartx
*landscape-common|landscape-sysinfo
*less|less lessecho lessfile lesskey lesspipe
libboost1.83-tools-dev|b2 bcp bjam inspect quickbook
*libc-bin|getconf getent iconv ld.so ldd locale localedef pldd tzselect zdump|iconvconfig ldconfig ldconfig.real zic
libc-dev-bin|gencat
*libcap2-bin||capsh getcap getpcaps setcap
libcurl4-openssl-dev|curl-config
libgcrypt20-dev|dumpsexp hmac256 libgcrypt-config mpicalc
*libglib2.0-bin|gapplication gdbus gio gio-querymodules glib-compile-schemas gresource gsettings
libgpg-error-dev|gpgrt-config
libgvc6||libgvc6-config-update
libjemalloc-dev|jeprof
*libmbim-utils|mbim-network mbimcli
*libmodule-scandeps-perl|scandeps
libmysqlclient-dev|mysql_config
libncurses-dev|ncurses6-config ncursesw6-config
libnspr4-dev|nspr-config
libnss3-dev|nss-config
libomp-18-dev|llvm-omp-device-info-18 llvm-omp-kernel-replay-18
*libpam-modules-bin||faillock mkhomedir_helper pam_extrausers_chkpwd pam_extrausers_update pam_namespace_helper pam_timestamp_check pwhistory_helper unix_chkpwd unix_update
*libpam-runtime||pam-auth-update pam_getenv
libpaper-utils|paperconf|paperconfig
*libperl5.38t64|cpan5.38-x86_64-linux-gnu perl5.38-x86_64-linux-gnu
libpng-dev|libpng-config libpng16-config
libpq-dev|pg_config
libpython3-dev|x86_64-linux-gnu-python3-config
libpython3.12-dev|x86_64-linux-gnu-python3.12-config
*libqmi-utils|qmi-firmware-update qmi-network qmicli
libregexp-assemble-perl|regexp-assemble
libtool|libtoolize
libvirt-clients|virsh virt-admin virt-host-validate virt-pki-query-dn virt-pki-validate virt-xml-validate
libvirt-daemon|virt-ssh-helper|libvirtd virtlockd virtlogd
libvirt-daemon-driver-qemu|virt-qemu-run
libxml2-dev|xml2-config
libxmlsec1-dev|xmlsec1-config
libxslt1-dev|xslt-config
links|links
*linux-base|linux-check-removal linux-update-symlinks linux-version
linux-tools-common|acpidbg cpupower perf turbostat usbip usbipd x86_energy_perf_policy|bpftool
lld|ld.lld lld lld-link wasm-ld
lld-18|ld.lld-18 ld64.lld-18 lld-18 lld-link-18 wasm-ld-18
llvm|bugpoint dsymutil llc llvm-PerfectShuffle llvm-addr2line llvm-ar llvm-as llvm-bcanalyzer llvm-c-test llvm-cat llvm-cfi-verify llvm-config llvm-cov llvm-cvtres llvm-cxxdump llvm-cxxfilt llvm-diff llvm-dis llvm-dlltool llvm-dwarfdump llvm-dwp llvm-exegesis llvm-extract llvm-lib llvm-link llvm-lto llvm-lto2 llvm-mc llvm-mca llvm-modextract llvm-mt llvm-nm llvm-objcopy llvm-objdump llvm-opt-report llvm-pdbutil llvm-profdata llvm-ranlib llvm-rc llvm-readelf llvm-readobj llvm-reduce llvm-rtdyld llvm-size llvm-split llvm-stress llvm-strings llvm-strip llvm-symbolizer llvm-tblgen llvm-undname llvm-xray obj2yaml opt sanstats verify-uselistorder yaml2obj
llvm-18|bugpoint-18 dsymutil-18 llc-18 llvm-PerfectShuffle-18 llvm-addr2line-18 llvm-ar-18 llvm-as-18 llvm-bcanalyzer-18 llvm-bitcode-strip-18 llvm-c-test-18 llvm-cat-18 llvm-cfi-verify-18 llvm-config-18 llvm-cov-18 llvm-cvtres-18 llvm-cxxdump-18 llvm-cxxfilt-18 llvm-cxxmap-18 llvm-debuginfo-analyzer-18 llvm-debuginfod-18 llvm-debuginfod-find-18 llvm-diff-18 llvm-dis-18 llvm-dlltool-18 llvm-dwarfdump-18 llvm-dwarfutil-18 llvm-dwp-18 llvm-exegesis-18 llvm-extract-18 llvm-gsymutil-18 llvm-ifs-18 llvm-install-name-tool-18 llvm-jitlink-18 llvm-jitlink-executor-18 llvm-lib-18 llvm-libtool-darwin-18 llvm-link-18 llvm-lipo-18 llvm-lto-18 llvm-lto2-18 llvm-mc-18 llvm-mca-18 llvm-ml-18 llvm-modextract-18 llvm-mt-18 llvm-nm-18 llvm-objcopy-18 llvm-objdump-18 llvm-opt-report-18 llvm-otool-18 llvm-pdbutil-18 llvm-profdata-18 llvm-profgen-18 llvm-ranlib-18 llvm-rc-18 llvm-readelf-18 llvm-readobj-18 llvm-readtapi-18 llvm-reduce-18 llvm-remarkutil-18 llvm-rtdyld-18 llvm-sim-18 llvm-size-18 llvm-split-18 llvm-stress-18 llvm-strings-18 llvm-strip-18 llvm-symbolizer-18 llvm-tblgen-18 llvm-tli-checker-18 llvm-undname-18 llvm-windres-18 llvm-xray-18 obj2yaml-18 opt-18 sanstats-18 verify-uselistorder-18 yaml2obj-18
llvm-18-runtime|lli-18 lli-child-target-18
llvm-runtime|lli
lm-sensors|sensors sensors-conf-convert|isadump isaset sensors-detect
*locales||locale-gen update-locale validlocale
*login|faillog lastlog login newgrp sg|nologin
*logrotate||logrotate
*logsave||logsave
lolcat|lolcat
*lsb-release|lsb_release
*lshw|lshw
*lsof|lsof
lsscsi|lsscsi
ltrace|ltrace
lua5.3|lua5.3 luac5.3
lua5.4|lua5.4 luac5.4
*lvm2||fsadm lvchange lvconvert lvcreate lvdisplay lvextend lvm lvmconfig lvmdiskscan lvmdump lvmpolld lvmsadc lvmsar lvreduce lvremove lvrename lvresize lvs lvscan pvchange pvck pvcreate pvdisplay pvmove pvremove pvresize pvs pvscan vgcfgbackup vgcfgrestore vgchange vgck vgconvert vgcreate vgdisplay vgexport vgextend vgimport vgimportclone vgmerge vgmknodes vgreduce vgremove vgrename vgs vgscan vgsplit
*lxd-installer||lxc lxd
lynx|lynx
lz4|lz4 lz4c lz4cat unlz4
lzop|lzop
m4|m4
make|gmake make make-first-existing-target
*man-db|apropos catman lexgrog man man-recode mandb manpath whatis|accessdb
*mawk|mawk
mc|mc mcdiff mcedit mcview
*mdadm||mdadm mdmon
memcached|memcached
memtester||memtester
mesa-utils|eglgears_wayland eglgears_x11 eglinfo egltri_wayland egltri_x11 es2_info es2gears_wayland es2gears_x11 es2tri glxdemo glxgears glxheads glxinfo peglgears vkgears xeglgears xeglthreads
mesa-utils-bin|eglgears_wayland.x86_64-linux-gnu eglgears_x11.x86_64-linux-gnu eglinfo.x86_64-linux-gnu egltri_wayland.x86_64-linux-gnu egltri_x11.x86_64-linux-gnu es2_info.x86_64-linux-gnu es2gears_wayland.x86_64-linux-gnu es2gears_x11.x86_64-linux-gnu es2tri.x86_64-linux-gnu glxdemo.x86_64-linux-gnu glxgears.x86_64-linux-gnu glxheads.x86_64-linux-gnu glxinfo.x86_64-linux-gnu peglgears.x86_64-linux-gnu vkgears.x86_64-linux-gnu xeglgears.x86_64-linux-gnu xeglthreads.x86_64-linux-gnu
meson|meson
*modemmanager|mmcli|ModemManager
moreutils|chronic combine errno ifdata ifne isutf8 lckdo mispipe parallel pee sponge ts vidir vipe zrun
mosh|mosh mosh-client mosh-server
*mount|mount umount|losetup swapoff swapon
mpich|hydra_nameserver hydra_persist hydra_pmi_proxy mpicc.mpich mpichversion mpicxx.mpich mpiexec.hydra mpiexec.mpich mpif77.mpich mpif90.mpich mpifort.mpich mpirun.mpich mpivars parkill
*mtr-tiny|mtr mtr-packet
*multipath-tools||mpathpersist multipath multipathc multipathd
munge|munge remunge unmunge|munged mungekey
mysql-client-8.0|mysqlanalyze mysqloptimize mysqlrepair mysqlreport
mysql-client-core-8.0|myisam_ftdump mysql mysql_config_editor mysqladmin mysqlcheck mysqldump mysqldumpslow mysqlimport mysqlpump mysqlshow mysqlslap
mysql-server-core-8.0|ibd2sdi innochecksum my_print_defaults myisamchk myisamlog myisampack mysql_migrate_keyring mysql_secure_installation mysql_ssl_rsa_setup mysql_tzinfo_to_sql mysql_upgrade mysqlbinlog mysqld_multi mysqld_safe perror|mysqld
*nano|nano rnano
nasm|nasm ndisasm
ncdu|ncdu
*ncurses-bin|captoinfo clear infocmp infotocap reset tabs tic toe tput tset
*needrestart||needrestart
neofetch|neofetch
neovim|nvim
net-tools|netstat|arp ifconfig ipmaddr iptunnel mii-tool nameif plipconfig rarp route slattach
*netcat-openbsd|nc.openbsd
netcat-traditional|nc.traditional
netfilter-persistent||netfilter-persistent
nethogs||nethogs
*netplan.io||netplan
*networkd-dispatcher|networkd-dispatcher
nfs-common||blkmapd mount.nfs mount.nfs4 mountstats nfsconf nfsidmap nfsiostat nfsstat rpc.gssd rpc.idmapd rpc.statd rpc.svcgssd rpcctl rpcdebug showmount sm-notify start-statd umount.nfs umount.nfs4
nfs-kernel-server||exportfs fsidd nfsdcld nfsdclddb nfsdclnts nfsdcltrack nfsref rpc.mountd rpc.nfsd
*nftables||nft
nginx||nginx
ninja-build|ninja
nload|nload
nmap|nmap nping
node-acorn|acorn
node-babel7|babeljs-7 babeljs-7-external-helpers babeljs-7-node babeljs-7-parser
node-browserslist|browserslist
node-escodegen|escodegen esgenerate
node-esprima|esparse esvalidate
node-gyp|node-gyp
node-istanbul|istanbul nyc
node-js-yaml|js-yaml
node-jsesc|jsesc
node-json5|json5
node-postcss|nanoid
node-regjsparser|regjsparser
node-rimraf|rimraf
node-semver|semver
node-tape|tape
nodejs|node nodejs
npm|arborist npm npm-arborist npx pacote qrcode-terminal
*ntfs-3g|lowntfs-3g ntfs-3g ntfs-3g.probe ntfscat ntfscluster ntfscmp ntfsdecrypt ntfsfallocate ntfsfix ntfsinfo ntfsls ntfsmove ntfsrecover ntfssecaudit ntfstruncate ntfsusermap ntfswipe|mkfs.ntfs mkntfs mount.lowntfs-3g mount.ntfs mount.ntfs-3g ntfsclone ntfscp ntfslabel ntfsresize ntfsundelete
ntpsec|ntpmon ntpq ntptrace|ntpd ntpkeygen ntpleapfetch ntptime ntpwait
*numactl|memhog migratepages migspeed numactl numastat
numad|numad
nvme-cli||nvme
*open-iscsi|iscsiadm|iscsi-iname iscsi_discovery iscsiadm iscsid iscsistart
*open-vm-tools|VGAuthService vm-support vmhgfs-fuse vmtoolsd vmware-alias-import vmware-checkvm vmware-hgfsclient vmware-namespace-cmd vmware-rpctool vmware-toolbox-cmd vmware-vgauth-cmd vmware-vmblock-fuse vmware-xferlogs
openmpi-bin|aggregate_profile mpiCC.openmpi mpic++.openmpi mpicc.openmpi mpicxx.openmpi mpiexec.openmpi mpif77.openmpi mpif90.openmpi mpifort.openmpi mpijavac mpijavac.pl mpirun.openmpi ompi-clean ompi-server ompi_info opal_wrapper opalc++ opalcc orte-clean orte-info orte-server ortecc orted orterun oshCC oshc++ oshcc oshcxx oshfort oshmem_info oshrun profile2mat shmemCC shmemc++ shmemcc shmemcxx shmemfort shmemrun
opensm||opensm osmtest
*openssh-client|scp sftp slogin ssh ssh-add ssh-agent ssh-argv0 ssh-copy-id ssh-keygen ssh-keyscan
*openssh-server||sshd
*openssl|c_rehash openssl
openvpn||openvpn
*overlayroot||overlayroot-chroot
*packagekit-tools|pkcon pkmon
pandoc|pandoc
parallel|env_parallel env_parallel.bash env_parallel.csh env_parallel.dash env_parallel.fish env_parallel.ksh env_parallel.mksh env_parallel.sh env_parallel.tcsh env_parallel.zsh niceload parallel parcat parset parsort sem sql
*parted||parted partprobe
*passwd|chage chfn chsh expiry gpasswd passwd|chgpasswd chpasswd cpgr cppw groupadd groupdel groupmems groupmod grpck grpconv grpunconv newusers pwck pwconv pwunconv shadowconfig useradd userdel usermod vigr vipw
*pastebinit|pastebinit pbget pbput pbputs
*patch|patch
patchelf|patchelf
pbzip2|pbzip2
*pciutils|lspci setpci|update-pciids
pcp|dbpmda dstat genpmda pcp pcp2csv pmafm pmclient pmclient_fg pmdate pmdbg pmdiff pmdumplog pmerr pmevent pmfind pmgenmap pmie pmie2col pmieconf pmiectl pminfo pmiostat pmjson pmlc pmlogcheck pmlogconf pmlogctl pmlogdump pmlogextract pmlogger pmloglabel pmlogmv pmlogpaste pmlogredact pmlogreduce pmlogrewrite pmlogsize pmlogsummary pmprobe pmpython pmrep pmrepconf pmsearch pmseries pmsocks pmstat pmstore pmtrace pmval
pdsh|dshbak pdcp pdsh pdsh.bin rpdcp
perftest|ib_atomic_bw ib_atomic_lat ib_read_bw ib_read_lat ib_send_bw ib_send_lat ib_write_bw ib_write_lat raw_ethernet_burst_lat raw_ethernet_bw raw_ethernet_fs_rate raw_ethernet_lat run_perftest_loopback run_perftest_multi_devices
*perl|corelist cpan enc2xs encguess h2ph h2xs instmodsh json_pp libnetcfg perlbug perldoc perlivp perlthanks piconv pl2pm pod2html pod2man pod2text pod2usage podchecker prove ptar ptardiff ptargrep shasum splain streamzip xsubpp zipdetails
*perl-base|perl perl5.38.2
php-cli|phar.default phar.phar.default php.default
php-common||phpdismod phpenmod phpquery
php8.3-cli|phar.phar8.3 phar8.3 phar8.3.phar php8.3
pigz|pigz unpigz
*pinentry-curses|pinentry-curses
pipx|pipx
pkgconf|pkg-config x86_64-linux-gnu-pkg-config x86_64-linux-gnu-pkgconf
pkgconf-bin|pkgconf
*plymouth|plymouth|plymouthd
podman|podman podmansh
*polkitd|pkaction pkcheck pkttyagent
*pollinate|pollinate
poppler-utils|pdfattach pdfdetach pdffonts pdfimages pdfinfo pdfseparate pdfsig pdftocairo pdftohtml pdftoppm pdftops pdftotext pdfunite
postgresql-client-common|clusterdb createdb createlang createuser dropdb droplang dropuser pg_basebackup pg_dump pg_dumpall pg_isready pg_receivewal pg_receivexlog pg_recvlogical pg_restore pgbench psql reindexdb vacuumdb vacuumlo
postgresql-common|pg_archivecleanup pg_backupcluster pg_buildext pg_config pg_conftool pg_createcluster pg_ctlcluster pg_dropcluster pg_lsclusters pg_renamecluster pg_restorecluster pg_upgradecluster pg_virtualenv|pg_updatedicts
*powermgmt-base|lspower on_ac_power|on_ac_power
*procps|free kill pgrep pidwait pkill pmap ps pwdx skill slabtop snice tload top uptime vmstat w watch|sysctl
protobuf-compiler|protoc
*psmisc|fuser killall peekfd prtstat pslog pstree pstree.x11
pssh|parallel-nuke parallel-rsync parallel-scp parallel-slurp parallel-ssh
pv|pv
*python3|pdb3 pydoc3 pygettext3
python3-argcomplete|activate-global-python-argcomplete python-argcomplete-check-easy-install-script register-python-argcomplete
*python3-automat|automat-visualize3
*python3-babel|pybabel-python3
*python3-chardet|chardet chardetect
python3-dev|python3-config
python3-dotenv|python-dotenv
*python3-json-pointer|jsonpointer
*python3-jsonpatch|json-patch-jsondiff jsonpatch
*python3-jsonschema|jsonschema
python3-linux-procfs|pflags
*python3-markdown-it|markdown-it
*python3-minimal|py3clean py3compile py3versions python3
python3-netaddr|netaddr
python3-numpy|dh_numpy3 f2py f2py3 f2py3.12
*python3-pip|pip pip3 pip3.12
*python3-pygments|pygmentize
*python3-serial|pyserial-miniterm pyserial-ports
*python3-twisted|cftp3 ckeygen3 conch3 mailmail3 pyhtmlizer3 tkconch3 trial3 twist3 twistd3
python3-virtualenv|virtualenv
python3-websocket|wsdump
*python3.12|pdb3.12 pydoc3.12 pygettext3.12
python3.12-dev|python3.12-config
*python3.12-minimal|python3.12
qemu-system-common|qemu-pr-helper
qemu-system-x86|kvm kvm-spice qemu-system-amd64 qemu-system-i386 qemu-system-x86_64 qemu-system-x86_64-microvm qemu-system-x86_64-spice
qemu-utils|qemu-img qemu-io qemu-nbd qemu-storage-daemon
r-base-core|R Rscript
rake|rake
ranger|ranger rifle
rclone|rclone
rdma-core||iwpmd rdma-ndd
rdmacm-utils|cmtime mckey rcopy rdma_client rdma_server rdma_xclient rdma_xserver riostream rping rstream ucmatose udaddy udpong
redis-server|redis-server
redis-tools|redis-benchmark redis-check-aof redis-check-rdb redis-cli
rename|file-rename prename
ripgrep|rg
rng-tools5|rngtest|rngd
rpcbind|rpcinfo|rpcbind rpcinfo
rpcsvc-proto|rpcgen
*rsync|rrsync rsync rsync-ssl
*rsyslog||rsyslogd
rt-tests|cyclicdeadline cyclictest deadline_test determine_maximum_mpps hackbench oslat pi_stress pip_stress pmqtest ptsematest queuelat rt-migrate-test signaltest sigwaittest ssdd svsematest|get_cyclictest_snapshot hwlatdetect
ruby|erb irb rdoc ri ruby
ruby-rubygems|gem update_rubygems
ruby3.2|bundle3.2 bundler3.2 erb3.2 gem3.2 irb3.2 racc3.2 rake3.2 rbs3.2 rdbg3.2 rdoc3.2 ri3.2 ruby3.2 syntax_suggest3.2 typeprof3.2
*run-one|keep-one-running run-one run-one-constantly run-one-until-failure run-one-until-success run-this-one
runc|recvtty runc sd-helper seccompagent|recvtty runc sd-helper seccompagent
rustc|rust-clang rust-lld rust-llvm-dwp rustc rustdoc
s3cmd|s3cmd
s3fs|s3fs
*sbsigntool|kmodsign sbattach sbkeysync sbsiglist sbsign sbvarsign sbverify
schedtool|schedtool
*screen|screen
screenfetch|screenfetch
*sed|sed
*sensible-utils|select-editor sensible-browser sensible-editor sensible-pager sensible-terminal
*sg3-utils|rescan-scsi-bus.sh scsi_logging_level scsi_mandat scsi_readcap scsi_ready scsi_satl scsi_start scsi_stop scsi_temperature sg_bg_ctl sg_compare_and_write sg_copy_results sg_dd sg_decode_sense sg_emc_trespass sg_format sg_get_config sg_get_elem_status sg_get_lba_status sg_ident sg_inq sg_logs sg_luns sg_map sg_map26 sg_modes sg_opcodes sg_persist sg_prevent sg_raw sg_rbuf sg_rdac sg_read sg_read_attr sg_read_block_limits sg_read_buffer sg_read_long sg_readcap sg_reassign sg_referrals sg_rep_pip sg_rep_zones sg_requests sg_reset sg_reset_wp sg_rmsn sg_rtpg sg_safte sg_sanitize sg_sat_identify sg_sat_phy_event sg_sat_read_gplog sg_sat_set_features sg_scan sg_seek sg_senddiag sg_ses sg_ses_microcode sg_start sg_stpg sg_stream_ctl sg_sync sg_test_rwbuf sg_timestamp sg_turs sg_unmap sg_verify sg_vpd sg_wr_mode sg_write_buffer sg_write_long sg_write_same sg_write_verify sg_write_x sg_xcopy sg_zone sginfo sgm_dd sgp_dd
*sgml-base||install-sgmlcatalog update-catalog
*shared-mime-info|update-mime-database
silversearcher-ag|ag
slurm-client|sacct sacctmgr salloc sattach sbatch sbcast scancel scontrol scrontab scrun sdiag sinfo sprio squeue sreport srun sshare sstat strigger
slurmctld||slurmctld-wlm
slurmd||slurmd-wlm slurmstepd-wlm
smartmontools||smartctl smartd update-smart-drivedb
*snapd|snap snapctl snapfuse ubuntu-core-launcher
socat|filan procan socat socat-broker.sh socat-chain.sh socat-mux.sh socat1
*software-properties-common|add-apt-repository apt-add-repository
*sosreport|sos sos-collector sosreport
sox|play rec sox soxi
sqlite3|sqlite3
*squashfs-tools|mksquashfs sqfscat sqfstar unsquashfs
*ssh-import-id|ssh-import-id ssh-import-id-gh ssh-import-id-lp
sshfs|sshfs|mount.fuse.sshfs mount.sshfs
sshguard||sshguard
sshpass|sshpass
ssl-cert||make-ssl-cert
*strace|strace strace-log-merge
stress|stress
stress-ng|stress-ng
*sudo|cvtsudoers sudo sudoedit sudoreplay|sudo_logsrvd sudo_sendlog visudo
supervisor|echo_supervisord_conf pidproxy supervisorctl supervisord
*sysstat|cifsiostat iostat mpstat pidstat sadf sar.sysstat tapestat
*systemd|busctl hostnamectl journalctl kernel-install localectl loginctl networkctl systemctl systemd systemd-ac-power systemd-analyze systemd-ask-password systemd-cat systemd-cgls systemd-cgtop systemd-confext systemd-creds systemd-cryptenroll systemd-cryptsetup systemd-delta systemd-detect-virt systemd-escape systemd-firstboot systemd-id128 systemd-inhibit systemd-machine-id-setup systemd-mount systemd-notify systemd-path systemd-repart systemd-run systemd-socket-activate systemd-stdio-bridge systemd-sysext systemd-sysusers systemd-tmpfiles systemd-tty-ask-password-agent systemd-umount timedatectl varlinkctl
systemd-container|machinectl portablectl systemd-dissect systemd-nspawn|mount.ddi
*systemd-resolved|resolvectl|resolvconf
*systemd-sysv||halt init poweroff reboot runlevel shutdown telinit
*sysvinit-utils|pidof|fstab-decode killall5
t1utils|t1ascii t1asm t1binary t1disasm t1mac t1unmac
*tar|tar|rmt-tar tarcat
*tcl|tclsh
tcl-dev|tcltk-depends
*tcl8.6|tclsh8.6
*tcpdump|tcpdump
terser|terser
tesseract-ocr|ambiguous_words classifier_tester cntraining combine_lang_model combine_tessdata dawg2wordlist lstmeval lstmtraining merge_unicharsets mftraining set_unicharset_properties shapeclustering tesseract text2image unicharset_extractor wordlist2dawg
tex-common|dh_installtex|update-fmtutil update-language update-language-dat update-language-def update-language-lua update-texmf update-texmf-config update-tl-stacked-conffile update-updmap
texlive-base|dviluatex fmtutil fmtutil-sys fmtutil-user mktexfmt mktexlsr mktexmf mktexpk mktextfm simpdftex texdoc texdoctk texhash tl-paper tlmgr updmap updmap-sys updmap-user
texlive-binaries|afm2pl afm2tfm aleph autosp axohelp bibtex.original bibtex8 bibtexu chkdvifont ctangle ctie ctwill ctwill-refsort ctwill-twinx cweave detex devnag disdvi dt2dv dv2dt dvi2tty dvibook dviconcat dvicopy dvihp dvilj dvilj2p dvilj4 dvilj4l dvilj6 dvipdfm dvipdfmx dvipdft dvipos dvips dviselect dvispc dvitodvi dvitomp dvitype ebb eptex etex euptex extractbb gftodvi gftopk gftype gregorio gsftopk hishrink histretch hitex inimf initex kpseaccess kpsereadlink kpsestat kpsewhich luahbtex luatex mag makeindex makejvf mendex mf mf-nowin mflua mflua-nowin mfplain mft mkindex mkocp mkofm mpost msxlint odvicopy odvitype ofm2opl omfonts opl2ofm otangle otp2ocp outocp ovf2ovp ovp2ovf patgen pbibtex pdfclose pdfetex pdfopen pdftex pdftosrc pdvitomp pdvitype pfb2pfa pk2bm pktogf pktype pltotf pmpost pmxab pooltype ppltotf prepmx ps2pk ptex ptftopl r-mpost r-pmpost r-upmpost scor2prt synctex t4ht tangle tex tex2aspc tex4ht texlua texluac tftopl tie tpic2pdftex ttf2afm ttf2pk ttf2tfm ttfdump twill upbibtex updvitomp updvitype upmendex upmpost uppltotf uptex uptftopl vftovp vlna vptovf weave wofm2opl wopl2ofm wovf2ovp wovp2ovf xdvi xdvi-xaw xdvipdfmx xetex xml2pmx
texlive-latex-base|dvilualatex latex lualatex mptopdf pdflatex
*thin-provisioning-tools||cache_check cache_dump cache_metadata_size cache_repair cache_restore cache_writeback era_check era_dump era_invalidate era_restore pdata_tools thin_check thin_delta thin_dump thin_ls thin_metadata_size thin_repair thin_restore thin_rmap thin_trim
*time|time
tini|tini tini-static
tk|wish
tk8.6|wish8.6
tldr-hs|tldr-hs
*tmux|tmux
*tnftp|tnftp
toilet|figlet-toilet toilet
*trace-cmd|trace-cmd
*traceroute|lft.db traceproto.db traceroute-nanog traceroute.db traceroute6.db|tcptraceroute.db
tree|tree
tuned||tuned tuned-adm
*ubuntu-drivers-common|gpu-manager nvidia-detector quirks-handler ubuntu-drivers|u-d-c-print-pci-ids
*ubuntu-pro-client|pro ua ubuntu-advantage
*ubuntu-release-upgrader-core|do-release-upgrade
*ucf|lcf ucf ucfq ucfr
*udev|systemd-hwdb udevadm
*udisks2|udisksctl|umount.udisks2
*ufw||ufw
*unattended-upgrades|unattended-upgrade unattended-upgrades
*unminimize|unminimize
unrar-free|unrar-free
*unzip|funzip unzip unzipsfx zipgrep zipinfo
*update-manager-core|hwe-support-status ubuntu-security-status
*usb-modeswitch||usb_modeswitch usb_modeswitch_dispatcher
*usbutils|lsusb usb-devices usbhid-dump usbreset
*util-linux|addpart choom chrt delpart dmesg fallocate findmnt flock getopt hardlink i386 ionice ipcmk ipcrm ipcs last lastb linux32 linux64 lsblk lscpu lsipc lslocks lslogins lsmem lsns mcookie mesg more mountpoint namei nsenter partx prlimit rename.ul resizepart rev setarch setpriv setsid setterm su taskset uclampset unshare utmpdump wdctl whereis x86_64|agetty blkdiscard blkid blkzone blockdev chcpu chmem ctrlaltdel findfs fsck fsck.cramfs fsck.minix fsfreeze fstrim getty isosize ldattach mkfs mkfs.bfs mkfs.cramfs mkfs.minix mkswap pivot_root readprofile rtcwake runuser sulogin swaplabel switch_root wipefs zramctl
*uuid-runtime|uuidgen uuidparse|uuidd
valgrind|callgrind_annotate callgrind_control cg_annotate cg_diff cg_merge ms_print valgrind valgrind-di-server valgrind-listener valgrind.bin vgdb
*vim|vim.basic
*vim-common|helpztags
vim-nox|vim.nox
*vim-runtime|vimtutor
*vim-tiny|vim.tiny
virt-what||virt-what
w3m|w3m w3mman
webpack|webpack webpack-cli
*wget|wget
*whiptail|whiptail
whois|mkpasswd whois
wireguard-tools|wg wg-quick
x11-apps|atobm bitmap bmtoa ico oclock rendercheck transset x11perf x11perfcomp xbiff xcalc xclipboard xclock xconsole xcursorgen xcutsel xditview xedit xeyes xgc xload xlogo xmag xman xmore xwd xwud
x11-common|X11
x11-xkb-utils|setxkbmap xkbbell xkbcomp xkbevd xkbprint xkbvleds xkbwatch
*xauth|xauth
*xdg-user-dirs|xdg-user-dir xdg-user-dirs-update
xdg-utils|browse xdg-desktop-icon xdg-desktop-menu xdg-email xdg-icon-resource xdg-mime xdg-open xdg-screensaver xdg-settings
xfonts-utils|bdftopcf bdftruncate fonttosfnt mkfontdir mkfontscale ucs2any|update-fonts-alias update-fonts-dir update-fonts-scale
*xfsprogs||fsck.xfs mkfs.xfs xfs_admin xfs_bmap xfs_copy xfs_db xfs_estimate xfs_freeze xfs_fsr xfs_growfs xfs_info xfs_io xfs_logprint xfs_mdrestore xfs_metadump xfs_mkfile xfs_ncheck xfs_quota xfs_repair xfs_rtcp xfs_scrub xfs_scrub_all xfs_spaceman
*xml-core|dh_installxmlcatalogs|update-xmlcatalog
xvfb|Xvfb xvfb-run
*xxd|xxd
*xz-utils|lzmainfo unxz xz xzcat xzcmp xzdiff xzegrep xzfgrep xzgrep xzless xzmore
yasm|tasm yasm ytasm
yq|tomlq xq-python yq
*zerofree||zerofree
zfsutils-linux|zfs zilstat zpool zpool_influxdb|arc_summary arcstat dbufstat fsck.zfs mount.zfs zdb zfs zfs_ids_to_path zgenhostid zhack zpool zstream zstreamdump zvol_wait
zip|zip zipcloak zipnote zipsplit
zsh|rzsh zsh zsh5
*zstd|pzstd unzstd zstd zstdcat zstdgrep zstdless zstdmt`;
