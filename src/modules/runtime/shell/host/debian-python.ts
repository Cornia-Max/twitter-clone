/** Packages of Ubuntu that are called otherwise on PyPI than after "python3-". '' brings nothing one could import. */
const OTHERWISE: Readonly<Record<string, string>> = {
  attr: 'attrs',
  bs4: 'beautifulsoup4',
  'cffi-backend': '',
  commandnotfound: 'command-not-found',
  compose: 'docker-compose',
  dateutil: 'python-dateutil',
  dbus: 'dbus-python',
  debconf: '',
  debian: 'python-debian',
  distupgrade: '',
  dotenv: 'python-dotenv',
  editor: 'python-editor',
  gdbm: '',
  gi: 'pygobject',
  git: 'gitpython',
  hamcrest: 'pyhamcrest',
  'json-pointer': 'jsonpointer',
  jwt: 'pyjwt',
  'jupyter-core': 'jupyter-core',
  kiwisolver: 'kiwisolver',
  lib2to3: '',
  'linux-procfs': 'python-linux-procfs',
  magic: 'python-magic',
  'markdown-it': 'markdown-it-py',
  'mpltoolkits.basemap': 'basemap',
  nacl: 'pynacl',
  newt: '',
  ntp: '',
  openssl: 'pyopenssl',
  opencv: 'opencv-python',
  pil: 'pillow',
  pip: '',
  'pkg-resources': '',
  'problem-report': '',
  psshlib: 'pssh',
  pyaudio: 'pyaudio',
  rfc3339: 'pyrfc3339',
  serial: 'pyserial',
  sklearn: 'scikit-learn',
  slugify: 'python-slugify',
  socks: 'pysocks',
  'software-properties': '',
  sphinx: 'sphinx',
  systemd: 'systemd-python',
  tables: 'tables',
  tk: '',
  typeshed: '',
  tz: 'pytz',
  'update-manager': '',
  websocket: 'websocket-client',
  yaml: 'pyyaml',
  zmq: 'pyzmq'
};
/** Parts, headers and documentation: the package itself brings the name into Python. */
const PART =
  /^(?:\d.*|dev|full|minimal|venv|dbg|doc|examples|all|all-dev|apport|apt)$|[-.](?:dev|lib|libs|whl|doc|data|common|serial|mpi|imagetk|tests?|examples|ext)$/;

/** "1:1.26.4+ds-6ubuntu1" is 1.26.4. */
const plain = (version: string): string =>
  version.replace(/^\d+:/, '').replace(/(?:[-+~]|ubuntu|build).*$/, '');

/** What packages of the system bring into Python: name on PyPI and version. */
export const debianPython = (installed: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(installed).flatMap(([name, version]) => {
      const own = /^python3-(.+)$/.exec(name)?.[1];
      const known = own === undefined || PART.test(own) ? '' : (OTHERWISE[own] ?? own);
      return known ? [[known.replace(/[-_.]+/g, '-').toLowerCase(), plain(version)]] : [];
    })
  );

/** Part of every server with Ubuntu 24.04: cloud-init, certbot's friends and the tools of the system need them. */
export const UBUNTU_SERVER: Readonly<Record<string, string>> = Object.fromEntries(
  'apport=2.28.3-0ubuntu0.1 apt=2.7.7ubuntu5.3 attr=23.2.0-2 automat=22.10.0-2 babel=2.10.3-3build1 bcrypt=3.2.2-1build1 blinker=1.7.0-1 certifi=2023.11.17-1 cffi-backend=1.16.0-2build1 chardet=5.2.0+dfsg-1 click=8.1.6-2 colorama=0.4.6-4 commandnotfound=23.04.0 configobj=5.0.8-3 constantly=23.10.4-1 cryptography=41.0.7-4ubuntu0.4 dbus=1.3.2-5build3 debconf=1.5.86ubuntu1 debian=0.1.49ubuntu2 distro=1.9.0-1 distro-info=1.7ubuntu0.1 distupgrade=1:24.04.29 gdbm=3.12.3-0ubuntu1 gi=3.48.2-1 hamcrest=2.1.0-1 httplib2=0.20.4-3ubuntu0.1 hyperlink=21.0.0-5 idna=3.6-2ubuntu0.2 importlib-metadata=4.12.0-1 importlib-resources=6.0.1-1 incremental=22.10.0-1 jinja2=3.1.2-1ubuntu1.3 json-pointer=2.0-0ubuntu1 jsonpatch=1.32-3 jsonschema=4.10.3-2ubuntu1 jwt=2.7.0-1ubuntu0.6 launchpadlib=1.11.0-6 lazr.restfulclient=0.14.6-1 lazr.uri=1.0.6-3 magic=2:0.4.27-3 markdown-it=3.0.0-2 markupsafe=2.1.5-1build2 mdurl=0.1.2-1 minimal=3.12.3-0ubuntu2.1 more-itertools=10.2.0-1 netifaces=0.11.0-2build3 netplan=1.1.2-8ubuntu1~24.04.3 newt=0.52.24-2ubuntu2 oauthlib=3.2.2-1ubuntu0.1 openssl=23.2.0-1ubuntu0.1 packaging=24.0-1 pexpect=4.9-2 pip=24.0+dfsg-1ubuntu1.3 pkg-resources=68.1.2-2ubuntu1.3 problem-report=2.28.3-0ubuntu0.1 ptyprocess=0.7.0-5 pyasn1=0.4.8-4ubuntu0.4 pyasn1-modules=0.2.8-1 pygments=2.17.2+dfsg-1 pyparsing=3.1.1-1 pyrsistent=0.20.0-1build2 requests=2.31.0+dfsg-1ubuntu1.2 rich=13.7.1-1 serial=3.5-2 service-identity=24.1.0-1 setuptools=68.1.2-2ubuntu1.3 six=1.16.0-4 software-properties=0.99.49.4 systemd=235-1build4 twisted=24.3.0-1ubuntu0.3 typing-extensions=4.10.0-1 tz=2024.1-2 update-manager=1:24.04.12 urllib3=2.0.7-1ubuntu0.8 wadllib=1.3.6-5 wheel=0.42.0-2 xkit=0.5.0ubuntu6 yaml=6.0.1-2build2 zipp=1.0.0-6ubuntu0.1 zope.interface=6.1-1build1'
    .split(' ')
    .map((entry) => entry.split('='))
    .map(([name, version]) => [`python3-${name}`, version])
);
