import { shelf } from './make';

const server = shelf('Computers', 'Servers');
const rack = shelf('Industrial & Scientific', 'Racks & Cabinets', 'Server Racks');
const ups = shelf('Electronics', 'Power Accessories', 'Uninterruptible Power Supply (UPS)');
const net = shelf('Computers', 'Networking Products', 'Switches');
const cable = shelf('Computers', 'Computer Accessories & Peripherals', 'Cables');
const climate = shelf('Home & Kitchen', 'Heating, Cooling & Air Quality', 'Air Conditioners');
const power = shelf('Tools & Home Improvement', 'Electrical', 'Electrical Equipment');

const freight = { freight: true, fulfilled: false } as const;

export const DATACENTER = [
  server(
    'Supermicro',
    'Supermicro AS-4125GS-TNRT 4U Barebone GPU Server, Dual AMD EPYC 9004, 8x PCIe 5.0 x16 Double-Width Slots, 24x DDR5, 4x 2000W Titanium PSU',
    9899,
    { kind: 'server4u' },
    {
      ...freight,
      seller: 'Harbor Workstation Supply',
      kg: 44,
      photo: 'Supermicro GPU server',
      words: 'gpu server chassis barebone 8 gpu rack ai training',
      tags: ['4U', '8 GPUs', 'Barebone', 'EPYC'],
      about: [
        'Holds eight double-width PCIe cards such as the L40S, A100 or H100',
        'Two SP5 sockets for EPYC 9004 processors, 24 slots for registered DDR5',
        'Four 2000W Titanium supplies, 2+2 redundant at 200-240V',
        'Barebone: processors, memory, drives and graphics cards are sold separately',
        'Very loud and needs a rack, 200-240V power and cooling'
      ],
      specs: [
        ['Form Factor', '4U Rackmount'],
        ['CPU Socket', '2x Socket SP5'],
        ['Expansion Slots', '8x PCIe 5.0 x16'],
        ['Wattage', '4x 2000 watts'],
        ['Item Weight', '97 Pounds']
      ]
    }
  ),
  server(
    'Dell',
    'Dell PowerEdge R750xa 2U GPU Server, 2x Intel Xeon Gold 6338 32-Core, 512GB DDR4 RAM, 2x 3.84TB SSD, 2x 2400W PSU, 4x Double-Width GPU Ready (Renewed)',
    7499,
    { kind: 'server2u' },
    {
      ...freight,
      renewed: true,
      seller: 'Datacore Surplus',
      kg: 32,
      photo: 'Dell PowerEdge',
      words: 'gpu server rack ai',
      tags: ['2U', '4 GPUs', 'Xeon'],
      about: [
        'Room for four double-width 300W cards',
        'Two 32-core Xeon processors and 512GB of memory included',
        'iDRAC9 Enterprise remote management',
        'Inspected and tested, 90-day Amazon Renewed Guarantee'
      ],
      specs: [
        ['Form Factor', '2U Rackmount'],
        ['Processor', '2x Intel Xeon Gold 6338'],
        ['RAM', '512 GB DDR4'],
        ['Hard Drive', '2x 3.84 TB SSD'],
        ['Condition', 'Renewed']
      ]
    }
  ),
  server(
    'HPE',
    'HPE ProLiant DL360 Gen10 1U Server, 2x Xeon Gold 6230 20-Core, 256GB RAM, 4x 1.2TB SAS, P408i-a, Rails Included (Renewed)',
    1189,
    { kind: 'server1u' },
    {
      ...freight,
      freight: false,
      renewed: true,
      seller: 'Datacore Surplus',
      kg: 18,
      words: 'server rack homelab virtualization',
      tags: ['1U', 'Xeon', 'Homelab'],
      about: [
        'Forty cores for virtual machines, databases and build jobs',
        'No room for large graphics cards',
        'Rails and power cords included',
        '90-day Amazon Renewed Guarantee'
      ],
      specs: [
        ['Form Factor', '1U Rackmount'],
        ['Processor', '2x Intel Xeon Gold 6230'],
        ['RAM', '256 GB DDR4'],
        ['Condition', 'Renewed']
      ]
    }
  ),
  rack(
    'Tripp Lite',
    'Tripp Lite 42U Server Rack Enclosure Cabinet, 1200mm Depth, 30-in Wide, 3000-lb. Capacity, Locking Doors, SR42UBDPWD',
    2149,
    { kind: 'rack', n: 42 },
    {
      ...freight,
      seller: 'Eaton Store',
      kg: 158,
      photo: 'server rack',
      words: 'rack cabinet data center 42u',
      tags: ['42U', 'Enclosed', 'Data center'],
      about: [
        '42U with 1200mm of depth for GPU servers and their cables',
        'Perforated doors with 65% open area for front-to-rear airflow',
        'Carries 3,000 lb when it stands on its feet',
        'Arrives assembled on a pallet; the truck stops at the curb'
      ],
      specs: [
        ['Item Dimensions', '47.25"D x 29.5"W x 78.5"H'],
        ['Item Weight', '348 Pounds'],
        ['Material', 'Alloy Steel'],
        ['Maximum Weight Recommendation', '3000 Pounds']
      ]
    }
  ),
  rack(
    'StarTech.com',
    'StarTech.com 25U Open Frame 4-Post Server Rack, Adjustable Depth 22"-40", Casters Included, 1200 lb Capacity, 4POSTRACK25U',
    379.99,
    { kind: 'openrack', n: 25 },
    {
      kg: 38,
      words: 'rack open frame homelab',
      tags: ['25U', 'Open frame', 'Homelab'],
      about: [
        'Adjustable mounting depth from 22 to 40 inches',
        'Casters, leveling feet and cable hooks included',
        'Flat-packed with tools and cage nuts'
      ],
      specs: [
        ['Item Weight', '84 Pounds'],
        ['Material', 'Steel'],
        ['Maximum Weight Recommendation', '1200 Pounds']
      ]
    }
  ),
  rack(
    'NavePoint',
    'NavePoint 12U Wall Mount Network Rack Enclosure Cabinet, 17.7" Deep, Glass Door Lock, Removable Side Panels',
    169.99,
    { kind: 'wallrack', n: 12 },
    {
      kg: 21,
      seller: 'NavePoint',
      words: 'rack wall network cabinet',
      tags: ['12U', 'Wall mount'],
      about: [
        'For switches, patch panels and short servers',
        'Glass door with lock and removable sides',
        'Holds 132 lb on a solid wall'
      ],
      specs: [
        ['Item Weight', '46 Pounds'],
        ['Material', 'Steel']
      ]
    }
  ),
  ups(
    'APC',
    'APC Smart-UPS 1500VA UPS Battery Backup with SmartConnect, Pure Sine Wave, 1000W, 8 Outlets, LCD, SMT1500C',
    729.99,
    { kind: 'ups' },
    {
      kg: 24,
      photo: 'APC Smart-UPS',
      words: 'ups battery backup power outage',
      tags: ['1500 VA', 'Pure sine wave'],
      about: [
        '1000W of pure sine wave power for a workstation',
        'About 7 minutes at full load, 20 at half',
        'Line-interactive with automatic voltage regulation',
        'Hot-swappable battery RBC7'
      ],
      specs: [
        ['Wattage', '1000 watts'],
        ['Output', '120 Volts'],
        ['Total Power Outlets', '8'],
        ['Item Weight', '53 Pounds']
      ]
    }
  ),
  ups(
    'CyberPower',
    'CyberPower CP1500PFCLCD PFC Sinewave UPS Battery Backup and Surge Protector, 1500VA/1000W, 12 Outlets, AVR, Mini Tower',
    239.95,
    { kind: 'upstower' },
    {
      kg: 11.4,
      photo: 'CyberPower UPS',
      words: 'ups battery backup power outage surge',
      tags: ['1500 VA', 'Pure sine wave'],
      about: [
        '12 outlets: six with battery and surge protection, six with surge protection only',
        'Color LCD shows load and runtime',
        'Works with active PFC power supplies',
        'Three-year warranty including the battery'
      ],
      specs: [
        ['Wattage', '1000 watts'],
        ['Output', '120 Volts'],
        ['Total Power Outlets', '12'],
        ['Item Weight', '25 Pounds']
      ]
    }
  ),
  ups(
    'Eaton',
    'Eaton 9PX 6000VA 5400W 3U Online Double-Conversion UPS, 208V, Rack/Tower, Hot-Swap Batteries, 9PX6K',
    6399,
    { kind: 'upsrack' },
    {
      ...freight,
      seller: 'Eaton Store',
      kg: 86,
      words: 'ups battery backup rack data center online',
      tags: ['6000 VA', 'Online', 'Rack'],
      about: [
        'Double conversion: the load never sees the grid',
        'Runs a loaded GPU server for a few minutes, enough to shut down cleanly',
        'Hardwired or L6-30P input, needs an electrician',
        'Network card slot for remote shutdown'
      ],
      specs: [
        ['Wattage', '5400 watts'],
        ['Output', '208 Volts'],
        ['Form Factor', '3U Rack/Tower'],
        ['Item Weight', '190 Pounds']
      ]
    }
  ),
  net(
    'NVIDIA',
    'NVIDIA Mellanox SN2700 32-Port 100GbE QSFP28 Open Ethernet Switch, MSN2700-CS2F (Renewed)',
    1699,
    { kind: 'switch', n: 32 },
    {
      fulfilled: false,
      renewed: true,
      seller: 'Datacore Surplus',
      kg: 11,
      photo: 'Mellanox switch',
      words: 'switch 100gbe qsfp28 roce rdma cluster network',
      tags: ['100 GbE', 'QSFP28', 'Managed', 'Data center'],
      about: [
        '32 ports of 100GbE for a small training cluster',
        'RoCE support for RDMA between GPU servers',
        'Two power supplies, front-to-rear airflow',
        '90-day Amazon Renewed Guarantee'
      ],
      specs: [
        ['Number of Ports', '32'],
        ['Data Transfer Rate', '100 Gigabits Per Second'],
        ['Interface Type', 'QSFP28']
      ]
    }
  ),
  net(
    'MikroTik',
    'MikroTik CRS504-4XQ-IN Cloud Router Switch, 4x 100G QSFP28 Ports, 1x Ethernet, L3, Desktop/Rack',
    699,
    { kind: 'switch', n: 4 },
    {
      fulfilled: true,
      seller: 'Baltic Networks',
      kg: 2.5,
      words: 'switch 100gbe qsfp28 homelab',
      tags: ['100 GbE', 'QSFP28', 'Managed', 'Homelab'],
      about: [
        'The cheapest way to connect four machines at 100Gbit/s',
        'Each port splits into four 25G links',
        'Two hot-swap power supplies, or 48V input',
        'RouterOS v7 included'
      ],
      specs: [
        ['Number of Ports', '4'],
        ['Data Transfer Rate', '100 Gigabits Per Second'],
        ['Interface Type', 'QSFP28'],
        ['Wattage', '35 watts']
      ]
    }
  ),
  net(
    'TP-Link',
    'TP-Link TL-SX1008 8 Port 10G/Multi-Gig Unmanaged Ethernet Switch, Desktop/Rackmount, Plug & Play',
    459.99,
    { kind: 'switch', n: 8 },
    {
      kg: 2.2,
      words: 'switch 10gbe ethernet',
      tags: ['10 GbE', 'RJ45', 'Unmanaged'],
      about: [
        'Eight 10Gbps ports that also run at 5, 2.5 and 1Gbps',
        'Works with Cat6a and most Cat6 cabling',
        'Smart fan, rack kit included',
        'Limited lifetime protection'
      ],
      specs: [
        ['Number of Ports', '8'],
        ['Data Transfer Rate', '10 Gigabits Per Second'],
        ['Interface Type', 'RJ45']
      ]
    }
  ),
  net(
    'NETGEAR',
    'NETGEAR 8-Port Gigabit Ethernet Unmanaged Switch (GS308) - Home Network Hub, Desktop or Wall Mount, Silent',
    19.99,
    { kind: 'switch', n: 8, colour: '#2f3339' },
    {
      kg: 0.5,
      photo: 'Netgear switch',
      words: 'switch gigabit ethernet',
      tags: ['1 GbE', 'RJ45', 'Unmanaged', 'Quiet'],
      about: [
        'Eight Gigabit ports, no setup',
        'Silent metal case without a fan',
        'Energy-efficient Ethernet'
      ],
      specs: [
        ['Number of Ports', '8'],
        ['Data Transfer Rate', '1 Gigabits Per Second'],
        ['Interface Type', 'RJ45']
      ]
    }
  ),
  cable(
    '10Gtek',
    '10Gtek 100G QSFP28 DAC Cable, 100GBASE-CR4 Passive Direct Attach Copper Twinax Cable for Mellanox MCP1600, Cisco, Arista',
    39,
    { kind: 'dac' },
    {
      kg: 0.3,
      seller: '10Gtek',
      words: 'dac cable 100gbe qsfp28 twinax',
      tags: ['100 GbE', 'QSFP28'],
      options: [
        {
          name: 'Length',
          values: [
            { label: '0.5 m' },
            { label: '1 m', plusCents: 300 },
            { label: '2 m', plusCents: 900 },
            { label: '3 m', plusCents: 1500 }
          ]
        }
      ],
      about: [
        'Passive copper: no power and almost no latency',
        'For links inside one rack or between neighbours',
        'Compatible with most switches and network cards'
      ],
      specs: [
        ['Connector Type', 'QSFP28'],
        ['Data Transfer Rate', '100 Gigabits Per Second']
      ]
    }
  ),
  cable(
    'Cable Matters',
    'Cable Matters 5-Pack Snagless Short Cat6A (SSTP/SFTP) Shielded Ethernet Cable, 10Gbps, 550 MHz',
    24.99,
    { kind: 'ethernet', n: 5 },
    {
      kg: 0.6,
      seller: 'Cable Matters',
      words: 'ethernet network cable cat6a patch',
      tags: ['Cat6a', 'RJ45'],
      options: [
        {
          name: 'Length',
          values: [
            { label: '3 ft' },
            { label: '5 ft', plusCents: 300 },
            { label: '10 ft', plusCents: 900 },
            { label: '25 ft', plusCents: 2600 }
          ]
        }
      ],
      about: [
        'Certified for 10 Gigabit Ethernet up to 100 meters',
        'Shielded pairs against interference in a full rack',
        'Five colors to keep links apart'
      ],
      specs: [
        ['Connector Type', 'RJ45'],
        ['Cable Type', 'Cat6A'],
        ['Number of Items', '5']
      ]
    }
  ),
  cable(
    'LINKUP',
    'LINKUP PCIe 5.0 x16 Riser Cable, Shielded Extreme Twinaxial High-Speed GPU Extension, 90 Degree Socket',
    79.99,
    { kind: 'riser' },
    {
      kg: 0.2,
      seller: 'LINKUP TECH',
      words: 'riser cable gpu pcie extension',
      tags: ['PCIe 5.0'],
      options: [
        {
          name: 'Length',
          values: [
            { label: '20 cm' },
            { label: '30 cm', plusCents: 1500 },
            { label: '60 cm', plusCents: 5000 }
          ]
        }
      ],
      about: [
        'Runs a graphics card at full PCIe 5.0 x16 speed away from the board',
        'Every lane shielded on its own',
        'For open frames and vertical mounts'
      ],
      specs: [
        ['Hardware Interface', 'PCIE x 16'],
        ['Connector Type', 'PCIe']
      ]
    }
  ),
  cable(
    'CableMod',
    'CableMod 12V-2x6 StealthSense PCI-e Cable for Corsair, 16-pin to 16-pin, 600W, 60cm, Black',
    34.9,
    { kind: 'pcipower' },
    {
      kg: 0.1,
      seller: 'CableMod',
      words: '12vhpwr 16 pin gpu power cable',
      tags: ['12V-2x6', '600 W'],
      about: [
        'Rated for 600W',
        'Colored connector shows whether it is fully seated',
        'Check the pinout list for your power supply before you order'
      ],
      specs: [
        ['Connector Type', '12V-2x6'],
        ['Wattage', '600 watts']
      ]
    }
  ),
  power(
    'Tripp Lite',
    'Tripp Lite Metered PDU 7.4kW 200-240V Single-Phase, 36 C13 & 6 C19 Outlets, L6-30P / IEC309, 0U Vertical, PDUMV30HV',
    459,
    { kind: 'pdu' },
    {
      kg: 7,
      seller: 'Eaton Store',
      fulfilled: false,
      words: 'pdu rack power distribution 240v 30a',
      tags: ['240 V', '30 A', '0U'],
      about: [
        '36 C13 and 6 C19 outlets for one rack of servers',
        'Digital meter shows the load in amps',
        'Needs a 208/240V 30A circuit'
      ],
      specs: [
        ['Voltage', '240 Volts'],
        ['Amperage', '30 Amps'],
        ['Total Power Outlets', '42']
      ]
    }
  ),
  power(
    'Kill A Watt',
    'P3 International P4400 Kill A Watt Electricity Usage Monitor, LCD Display',
    26.99,
    { kind: 'meter' },
    {
      kg: 0.2,
      words: 'power meter electricity usage watt',
      tags: ['120 V'],
      about: [
        'Shows watts, volts, amps and kilowatt-hours',
        'Find out what a rig really costs to run',
        'Up to 1875VA on a 120V outlet'
      ],
      specs: [
        ['Voltage', '125 Volts'],
        ['Maximum Current', '15 Amps']
      ]
    }
  ),
  climate(
    'Whynter',
    'Whynter ARC-14S 14,000 BTU Dual Hose Portable Air Conditioner, Dehumidifier, Fan, up to 500 sq ft',
    489.99,
    { kind: 'ac' },
    {
      kg: 37,
      words: 'air conditioner cooling server room portable',
      tags: ['14,000 BTU', 'Dual hose'],
      about: [
        'Two hoses: does not pull warm air into the room',
        'Moves about 4 kW of heat, the output of six loaded graphics cards',
        'Runs on a normal 115V outlet, about 12.5A',
        'Window kit included'
      ],
      specs: [
        ['Cooling Power', '14000 British Thermal Units'],
        ['Voltage', '115 Volts'],
        ['Item Weight', '80 Pounds'],
        ['Noise Level', '56 dB']
      ]
    }
  )
];
