import { describe, expect, it } from 'vitest';
import { testShell } from '../harness';

/** What bash 5.2 with GNU coreutils prints for each line, and its exit code. */
const CASES: Record<string, [line: string, out: string, status: number][]> = {
  words: [
    ['echo "a  b" \'c $HOME\' d\\ e $\'x\\ty\' "q\\"q" \\$5', 'a  b c $HOME d e x\ty q"q $5\n', 0],
    ['a=1; echo "$a${a}b" ${b:-x} ${b:=y} $b ${a:+set} "${#b}"', '11b x y y set 1\n', 0],
    [
      'f=/x/y.tar.gz; echo ${f##*/} ${f%.*} ${f%%.*} ${f#/x} ${f/x/z} ${f//[xy]/-}',
      'y.tar.gz /x/y.tar /x/y /y.tar.gz /z/y.tar.gz /-/-.tar.gz\n',
      0
    ],
    ['s=hello; echo ${s:1:3} ${s: -2} ${s^} ${s^^} ${s:0:-1}', 'ell lo Hello HELLO hell\n', 0],
    ['echo a{1..3}{x,y} {01..03} {a..e..2} {,x}', 'a1x a1y a2x a2y a3x a3y 01 02 03 a c e x\n', 0],
    ['echo $(echo $(echo deep)) `echo tick` "$(printf \'two\\n\\n\')"', 'deep tick two\n', 0],
    ['echo $((2**10 + 7 % 3)) $((1 ? 0x1f : 2)) $(( (1+2) * 3 ))', '1025 31 9\n', 0],
    ['i=5; echo $((i++)) $i $((i+=2)) $((~i)) $((2#101))', '5 6 8 -9 5\n', 0],
    [
      'a=(one "two three" four); echo ${#a[@]} "${a[1]}" ${a[-1]}; for x in "${a[@]:1}"; do echo "<$x>"; done',
      '3 two three four\n<two three>\n<four>\n',
      0
    ],
    [
      "declare -A m=([k]=v [z]=1); m[n]=2; echo ${m[k]} ${#m[@]}; for k in $(echo ${!m[@]} | tr ' ' '\\n' | sort); do echo $k; done",
      'v 3\nk\nn\nz\n',
      0
    ],
    ['IFS=:; p="a:b::c"; set -- $p; echo $# "$3" "$4"; echo "$*"', '4  c\na:b::c\n', 0],
    [
      'set -- 1 "2 3"; for x in "$@"; do echo "[$x]"; done; for x in $*; do echo "($x)"; done',
      '[1]\n[2 3]\n(1)\n(2)\n(3)\n',
      0
    ]
  ],
  flow: [
    ['false && echo no || echo yes; ! true; echo $?', 'yes\n1\n', 0],
    ['for i in 1 2 3 4; do [ $i = 2 ] && continue; [ $i = 4 ] && break; echo $i; done', '1\n3\n', 0],
    [
      'n=0; while (( n < 3 )); do echo $n; ((n++)); done; until [ $n -le 0 ]; do n=$((n-1)); done; echo $n',
      '0\n1\n2\n0\n',
      0
    ],
    ['case report.txt in *.md|*.rst) echo doc;; r*.txt) echo report;; *) echo other;; esac', 'report\n', 0],
    ['f() { local x=in; echo "$1 $x $#"; return 3; }; x=out; f a b; echo $? $x', 'a in 2\n3 out\n', 0],
    ['fact() { (( $1 < 2 )) && echo 1 || echo $(( $1 * $(fact $(($1 - 1))) )); }; fact 6', '720\n', 0],
    ['(exit 4); echo $?; (cd /; x=1); echo "x=$x"', '4\nx=\n', 0],
    ['set -e; true; false || true; if false; then :; fi; echo here; false; echo never', 'here\n', 1],
    ["trap 'echo bye' EXIT; echo hi; exit 5", 'hi\nbye\n', 5],
    [
      '[[ abc == a* && abc =~ ^a(.)c$ ]] && echo ${BASH_REMATCH[1]}; [[ 10 -gt 9 ]] && echo num; [ -z "" -a 1 -eq 1 ] && echo t',
      'b\nnum\nt\n',
      0
    ],
    ['if [ -d /nope ]; then echo a; elif [ -e / ]; then echo b; else echo c; fi', 'b\n', 0],
    ["for ((i=0;i<3;i++)); do printf '%02d ' $i; done; echo", '00 01 02 \n', 0],
    ['true | false; echo $?; set -o pipefail; false | true; echo $? ${PIPESTATUS[@]}', '1\n1 1 0\n', 0]
  ],
  pipes: [
    [
      "printf 'b 2\\na 10\\nc 1\\n' | sort -k2 -n | head -2; printf 'x\\nx\\ny\\n' | uniq -c | awk '{print $2\"=\"$1}'",
      'c 1\nb 2\nx=2\ny=1\n',
      0
    ],
    [
      "printf 'a:b:c\\n1:2:3\\n' | cut -d: -f1,3; echo hello | tr a-y b-z; echo 'a b' | wc -w | tr -d ' '",
      'a:c\n1:3\nifmmp\n2\n',
      0
    ],
    ['while read -r a b; do echo "$b-$a"; done <<< "1 2 3"', '2 3-1\n', 0],
    ["cat <<EOF | sed 's/world/bash/'\nhello $((1+1)) world\nEOF", 'hello 2 bash\n', 0],
    ["cat <<'EOF'\nraw $HOME\nEOF", 'raw $HOME\n', 0],
    [
      'cd $(mktemp -d); echo one > f; echo two >> f; cat < f; ls nope 2>/dev/null; echo $?; { echo o; echo e >&2; } > both 2>&1; cat both; echo x &> b2; cat b2',
      'one\ntwo\n2\no\ne\nx\n',
      0
    ],
    [
      'cd $(mktemp -d); exec 3> log; echo to3 >&3; exec 3>&-; cat log; echo gone 1>&2 2>/dev/null',
      'to3\n',
      0
    ],
    [
      'seq 3 | xargs -I{} echo n{}; seq 4 | xargs -n2 echo; diff <(echo a) <(echo b)',
      'n1\nn2\nn3\n1 2\n3 4\n1c1\n< a\n---\n> b\n',
      1
    ],
    ['seq 100000 | head -1; yes | head -2; seq 5 | tee /dev/null | tail -n +4', '1\ny\ny\n4\n5\n', 0]
  ],
  globs: [
    [
      'cd $(mktemp -d); mkdir -p a/b; touch a/1.py a/b/2.py x.txt y.txt .hid; echo *; echo *.txt a/*.py; echo *.none; echo [x]*; echo ?.txt "*.txt"; shopt -s globstar; echo **/*.py',
      'a x.txt y.txt\nx.txt y.txt a/1.py\n*.none\nx.txt\nx.txt y.txt *.txt\na/1.py a/b/2.py\n',
      0
    ],
    [
      'cd $(mktemp -d); touch a1 b1 c1; shopt -s extglob\necho @(a|b)1 !(a1); shopt -s nullglob; echo z*',
      'a1 b1 b1 c1\n\n',
      0
    ]
  ],
  tools: [
    [
      "printf 'a\\nb\\nc\\nd\\n' | sed -n '2,3p;$='; echo aXbX | sed -E 's/(.)X/<\\1>/g'; printf '1\\n2\\n3\\n' | sed '2d;s/3/three/;1a after'",
      'b\nc\n4\n<a><b>\n1\nafter\nthree\n',
      0
    ],
    [
      "printf 'n v\\nx 1\\ny 2\\nx 3\\n' | awk 'NR>1 {s[$1]+=$2} END {for (k in s) print k, s[k]}' | sort; echo 'a,b' | awk -F, -v OFS=- '{$1=$1; print toupper($0), NF}'",
      'x 4\ny 2\nA-B-2\n',
      0
    ],
    [
      "printf 'foo\\nbar\\nFoo\\n' > /tmp/mw_g; grep -in foo /tmp/mw_g; grep -c o /tmp/mw_g; grep -v o /tmp/mw_g; grep -oE '[a-c]+' /tmp/mw_g; echo x | grep -q y; echo $?",
      '1:foo\n3:Foo\n2\nbar\nba\n1\n',
      0
    ],
    [
      "printf 'a\\nb\\nc\\n' > /tmp/mw_1; printf 'a\\nB\\nc\\nd\\n' > /tmp/mw_2; diff /tmp/mw_1 /tmp/mw_2; diff -u --label a --label b /tmp/mw_1 /tmp/mw_2",
      '2c2\n< b\n---\n> B\n3a4\n> d\n--- a\n+++ b\n@@ -1,3 +1,4 @@\n a\n-b\n+B\n c\n+d\n',
      1
    ],
    [
      'echo hi | base64; echo aGkK | base64 -d; printf abc | md5sum; printf abc | sha256sum | cut -c1-16',
      'aGkK\nhi\n900150983cd24fb0d6963f7d28e17f72  -\nba7816bf8f01cfea\n',
      0
    ],
    [
      "cd $(mktemp -d); mkdir -p s/t; echo hello > s/t/f; tar czf s.tgz s; rm -r s; tar xzf s.tgz; cat s/t/f; tar tzf s.tgz; gzip -k s/t/f; zcat s/t/f.gz; find s -type f -name 'f*' | sort",
      'hello\ns/\ns/t/\ns/t/f\nhello\ns/t/f\ns/t/f.gz\n',
      0
    ],
    [
      'cd $(mktemp -d); printf \'#!/bin/bash\\necho "$0 $1" | sed "s/.*\\\\///"\\n\' > r.sh; ./r.sh 2>/dev/null; echo $?; chmod +x r.sh; ./r.sh arg',
      '126\nr.sh arg\n',
      0
    ],
    [
      "date -u -d @0 +%Y-%m-%dT%H:%M:%S; basename /a/b.c .c; dirname /a/b.c; printf '%5.2f|%-4s|%s\\n' 3.14159 ab z",
      '1970-01-01T00:00:00\nb\n/a\n 3.14|ab  |z\n',
      0
    ]
  ]
};

for (const [group, cases] of Object.entries(CASES))
  describe(group, () => {
    it.each(cases)('%s', async (line, out, status) => {
      const result = await testShell().$(line);
      expect({ out: result.out, status: result.status }).toEqual({ out, status });
    });
  });

it('counts as computing only what is not waiting', async () => {
  const { err } = await testShell().$('TIMEFORMAT="%R %U"; time sleep 0.4');
  const [real, user] = err.trim().split(' ').map(Number);
  expect(real).toBeGreaterThan(0.39);
  expect(user).toBeLessThan(real / 2);
});
