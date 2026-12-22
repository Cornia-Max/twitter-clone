import { shelf } from './make';

const memory = shelf('Computers', 'Computer Components', 'Internal Components', 'Memory');
const ssd = shelf('Computers', 'Data Storage', 'Internal Solid State Drives');
const hdd = shelf('Computers', 'Data Storage', 'Internal Hard Drives');
const cpu = shelf('Computers', 'Computer Components', 'Internal Components', 'CPU Processors');
const board = shelf('Computers', 'Computer Components', 'Internal Components', 'Motherboards');
const psu = shelf('Computers', 'Computer Components', 'Internal Components', 'Power Supplies');
const cooling = shelf('Computers', 'Computer Components', 'Fans & Cooling');
const enclosure = shelf('Computers', 'Computer Components', 'Computer Cases');
const small = shelf('Computers', 'Single Board Computers');

export const COMPONENTS = [
  memory(
    'Corsair',
    'CORSAIR Vengeance DDR5 RAM 6000MHz CL30 AMD EXPO Intel XMP Compatible Computer Memory - Gray',
    379.99,
    { kind: 'ram', colour: '#5d636b' },
    {
      kg: 0.2,
      photo: 'Corsair Vengeance',
      words: 'ram memory desktop dimm',
      tags: ['DDR5', '6000 MHz', 'Desktop'],
      options: [
        {
          name: 'Capacity',
          values: [
            { label: '32GB (2x16GB)' },
            { label: '64GB (2x32GB)', plusCents: 34000 },
            { label: '96GB (2x48GB)', plusCents: 67000 }
          ]
        }
      ],
      about: [
        'Dynamic XMP and EXPO profiles on supported motherboards',
        'Tight CL30 timings at 6000MHz',
        'Solid aluminum heatspreader',
        'Onboard voltage regulation'
      ],
      specs: [
        ['Ram Memory Technology', 'DDR5'],
        ['Memory Speed', '6000 MHz'],
        ['Voltage', '1.4 volts'],
        ['Computer Memory Type', 'UDIMM'],
        ['Color', 'Gray']
      ]
    }
  ),
  memory(
    'Samsung',
    'Samsung 64GB DDR5-4800 PC5-38400 ECC Registered RDIMM 2Rx4 Server Memory Module M321R8GA0BB0-CQK',
    879,
    { kind: 'ram', colour: '#1f6b3a', n: 1 },
    {
      kg: 0.1,
      fulfilled: false,
      seller: 'Datacore Surplus',
      words: 'ram server memory ecc rdimm epyc xeon',
      tags: ['DDR5', 'ECC', 'Registered', 'Server'],
      about: [
        'For servers with registered DDR5: EPYC 9004 and Xeon Scalable',
        'Does not work in desktop motherboards',
        'ECC corrects single-bit errors'
      ],
      specs: [
        ['Ram Memory Installed Size', '64 GB'],
        ['Ram Memory Technology', 'DDR5'],
        ['Memory Speed', '4800 MHz'],
        ['Computer Memory Type', 'RDIMM'],
        ['Error Correction', 'ECC']
      ]
    }
  ),
  memory(
    'Kingston',
    'Kingston FURY Impact 32GB 5600MT/s DDR5 CL40 SODIMM Laptop Memory, KF556S40IB-32',
    299.99,
    { kind: 'sodimm' },
    {
      kg: 0.1,
      words: 'ram laptop memory',
      tags: ['DDR5', 'Laptop'],
      about: [
        'Plug N Play automatic overclocking to 5600MT/s',
        'For laptops and small PCs with SODIMM slots',
        'Low power draw at 1.1V'
      ],
      specs: [
        ['Ram Memory Installed Size', '32 GB'],
        ['Ram Memory Technology', 'DDR5'],
        ['Memory Speed', '5600 MHz'],
        ['Computer Memory Type', 'SODIMM']
      ]
    }
  ),
  ssd(
    'Samsung',
    'Samsung 990 PRO SSD NVMe M.2 PCIe Gen4, Internal Solid State Drive, Speeds Up-to 7,450MB/s, MZ-V9P',
    169.99,
    { kind: 'nvme', text: '990 PRO' },
    {
      kg: 0.1,
      photo: 'Samsung 990 PRO',
      words: 'ssd nvme m.2 storage drive',
      tags: ['NVMe', 'PCIe 4.0', 'M.2'],
      options: [
        {
          name: 'Capacity',
          values: [{ label: '1TB' }, { label: '2TB', plusCents: 13000 }, { label: '4TB', plusCents: 41000 }]
        }
      ],
      about: [
        'Sequential reads up to 7,450 MB/s and writes up to 6,900 MB/s',
        'Up to 1,400K/1,550K random read/write IOPS',
        'Nickel-coated controller and heat spreader label',
        'Samsung Magician software'
      ],
      specs: [
        ['Hard Disk Interface', 'NVMe'],
        ['Form Factor', 'M.2 2280'],
        ['Installation Type', 'Internal Hard Drive'],
        ['Endurance', '600 TBW per TB'],
        ['Hardware Interface', 'PCIe x 4']
      ]
    }
  ),
  ssd(
    'WD_BLACK',
    'WD_BLACK 2TB SN850X NVMe Internal Gaming SSD Solid State Drive, Gen4 PCIe, M.2 2280, Up to 7,300 MB/s, WDS200T2X0E',
    259.99,
    { kind: 'nvme', text: 'SN850X' },
    {
      kg: 0.1,
      words: 'ssd nvme m.2 storage drive',
      tags: ['NVMe', 'PCIe 4.0', 'M.2'],
      about: [
        'Up to 7,300 MB/s sequential read',
        'Predictive loading and adaptive thermal management',
        'WD_BLACK Dashboard software for Windows'
      ],
      specs: [
        ['Digital Storage Capacity', '2 TB'],
        ['Hard Disk Interface', 'NVMe'],
        ['Form Factor', 'M.2 2280'],
        ['Endurance', '1,200 TBW']
      ]
    }
  ),
  ssd(
    'Micron',
    'Micron 7450 PRO 7.68TB NVMe U.3 PCIe Gen4 Enterprise Solid State Drive, MTFDKCC7T6TFR',
    1299,
    { kind: 'ssd', text: '7450' },
    {
      kg: 0.2,
      fulfilled: false,
      seller: 'Datacore Surplus',
      words: 'ssd nvme server enterprise u.2 u.3 storage',
      tags: ['NVMe', 'U.3', 'Enterprise', 'Server'],
      about: [
        'For servers with U.2 or U.3 bays',
        'One drive write per day over five years',
        'Power-loss protection for data at rest and in flight'
      ],
      specs: [
        ['Digital Storage Capacity', '7.68 TB'],
        ['Hard Disk Interface', 'NVMe'],
        ['Form Factor', '2.5" U.3 15mm'],
        ['Endurance', '14,000 TBW']
      ]
    }
  ),
  hdd(
    'Seagate',
    'Seagate IronWolf Pro 20TB NAS Internal Hard Drive HDD - 3.5 Inch SATA 6Gb/s 7200 RPM 256MB Cache, ST20000NT001',
    429.99,
    { kind: 'hdd', text: '20TB', colour: '#c8102e' },
    {
      kg: 0.9,
      photo: 'Seagate IronWolf',
      words: 'hdd hard disk nas storage backup dataset',
      tags: ['SATA', '3.5 inch', 'NAS'],
      about: [
        'CMR recording for RAID arrays of any size',
        '300TB per year workload rating',
        'IronWolf Health Management',
        'Three years of data recovery services included'
      ],
      specs: [
        ['Digital Storage Capacity', '20 TB'],
        ['Hard Disk Interface', 'Serial ATA-600'],
        ['Hard Disk Rotational Speed', '7200 RPM'],
        ['Cache Size', '256 MB'],
        ['Form Factor', '3.5-inch']
      ]
    }
  ),
  cpu(
    'AMD',
    'AMD Ryzen 9 9950X 16-Core, 32-Thread Unlocked Desktop Processor',
    549,
    { kind: 'cpu', text: 'RYZEN 9', colour: '#e4572e' },
    {
      kg: 0.2,
      photo: 'Ryzen 9 9950X',
      words: 'processor cpu am5',
      tags: ['AM5', '16 cores'],
      about: [
        '16 cores and 32 threads on Zen 5, up to 5.7 GHz',
        '80MB cache, 170W TDP',
        'Fits Socket AM5 motherboards',
        'Cooler not included'
      ],
      specs: [
        ['CPU Model', 'Ryzen 9 9950X'],
        ['CPU Socket', 'Socket AM5'],
        ['Processor Count', '16'],
        ['CPU Speed', '4.3 GHz'],
        ['Wattage', '170 watts']
      ]
    }
  ),
  cpu(
    'AMD',
    'AMD EPYC 9354 32-Core 3.25GHz Socket SP5 280W Server Processor, 100-000000798 (OEM Tray)',
    2199,
    { kind: 'cpu', text: 'EPYC', colour: '#c9a640', n: 2 },
    {
      kg: 0.4,
      fulfilled: false,
      seller: 'Datacore Surplus',
      words: 'processor cpu server sp5',
      tags: ['SP5', '32 cores', 'Server'],
      about: [
        '32 cores and 64 threads on Zen 4, up to 3.8 GHz',
        '128 PCIe 5.0 lanes: enough for four to eight GPUs',
        '12 channels of registered DDR5',
        'Tray version without cooler'
      ],
      specs: [
        ['CPU Model', 'EPYC 9354'],
        ['CPU Socket', 'Socket SP5'],
        ['Processor Count', '32'],
        ['Wattage', '280 watts']
      ]
    }
  ),
  cpu(
    'Intel',
    'Intel Core Ultra 9 Desktop Processor 285K - 24 cores (8 P-cores + 16 E-cores) and 24 threads, up to 5.7 GHz',
    579.99,
    { kind: 'cpu', text: 'ULTRA 9', colour: '#0068b5' },
    {
      kg: 0.2,
      words: 'processor cpu lga1851',
      tags: ['LGA 1851', '24 cores'],
      about: [
        '24 cores with up to 5.7 GHz',
        'Integrated NPU and Intel Graphics',
        'Compatible with 800 series chipset motherboards',
        'Cooler not included'
      ],
      specs: [
        ['CPU Model', 'Core Ultra 9 285K'],
        ['CPU Socket', 'LGA 1851'],
        ['Processor Count', '24'],
        ['Wattage', '125 watts']
      ]
    }
  ),
  board(
    'ASUS',
    'ASUS ProArt X870E-CREATOR WiFi AMD AM5 X870E ATX Motherboard, PCIe 5.0 x16 SafeSlots, 10Gb & 2.5Gb LAN, USB4, WiFi 7',
    479.99,
    { kind: 'mobo', colour: '#1c1d20' },
    {
      kg: 2,
      words: 'motherboard mainboard dual gpu',
      tags: ['AM5', 'ATX', 'WiFi 7'],
      about: [
        'Two PCIe 5.0 x16 slots (x8/x8) for two graphics cards',
        '10Gb and 2.5Gb Ethernet',
        'Four M.2 slots',
        'USB4 Type-C ports'
      ],
      specs: [
        ['CPU Socket', 'Socket AM5'],
        ['Chipset Type', 'AMD X870E'],
        ['RAM Memory Technology', 'DDR5'],
        ['Form Factor', 'ATX']
      ]
    }
  ),
  board(
    'Supermicro',
    'Supermicro H13SSL-N Motherboard ATX Single Socket SP5 AMD EPYC 9004/9005, 12x DDR5 RDIMM, 5x PCIe 5.0',
    749,
    { kind: 'mobo', colour: '#1f6b3a' },
    {
      kg: 2,
      fulfilled: false,
      seller: 'Harbor Workstation Supply',
      words: 'motherboard server epyc multi gpu',
      tags: ['SP5', 'ATX', 'Server', 'IPMI'],
      about: [
        '12 slots for registered DDR5',
        'Three PCIe 5.0 x16 and two x8 slots',
        'Dedicated IPMI port for remote management',
        'Two 1GbE ports'
      ],
      specs: [
        ['CPU Socket', 'Socket SP5'],
        ['RAM Memory Technology', 'DDR5 RDIMM'],
        ['Form Factor', 'ATX']
      ]
    }
  ),
  psu(
    'Corsair',
    'CORSAIR HX1500i (2025) Fully Modular Ultra-Low Noise ATX Power Supply - ATX 3.1, PCIe 5.1, 80 PLUS Platinum',
    369.99,
    { kind: 'psu', text: '1500W' },
    {
      kg: 2.6,
      words: 'power supply psu multi gpu',
      tags: ['1500 W', 'Platinum', 'Modular'],
      about: [
        '1500W for systems with two large graphics cards',
        'Two native 12V-2x6 connectors',
        'Zero RPM mode at low loads',
        '10-year warranty'
      ],
      specs: [
        ['Output Wattage', '1500 watts'],
        ['Form Factor', 'ATX'],
        ['Certification', '80 PLUS Platinum'],
        ['Connector Type', 'ATX 3.1']
      ]
    }
  ),
  psu(
    'Seasonic',
    'Seasonic Focus GX-1000, 1000W 80+ Gold, Full-Modular, ATX 3, 135mm Fluid Dynamic Bearing Fan, SSR-1000FX3',
    189.99,
    { kind: 'psu', text: '1000W' },
    {
      kg: 1.9,
      words: 'power supply psu',
      tags: ['1000 W', 'Gold', 'Modular'],
      about: [
        '1000W, 80 PLUS Gold',
        'Native 16-pin cable for current graphics cards',
        'Hybrid fan control',
        '10-year warranty'
      ],
      specs: [
        ['Output Wattage', '1000 watts'],
        ['Form Factor', 'ATX'],
        ['Certification', '80 PLUS Gold']
      ]
    }
  ),
  cooling(
    'Noctua',
    'Noctua NH-D15 G2, High-Performance Dual-Tower CPU Cooler with 2x NF-A14x25r G2 PWM Round-Frame 140mm Fans',
    149.95,
    { kind: 'cooler' },
    {
      kg: 1.5,
      seller: 'Noctua US',
      words: 'cpu cooler fan air cooling',
      tags: ['Air cooler', '140 mm'],
      about: [
        'Eight heatpipes and more than 20% extra surface area',
        'Two next-generation 140mm fans',
        'NT-H2 thermal compound included',
        'Fits AM5, LGA1851 and LGA1700'
      ],
      specs: [
        ['Cooling Method', 'Air'],
        ['Noise Level', '24.8 Decibels'],
        ['Product Dimensions', '6.0"L x 5.9"W x 6.6"H']
      ]
    }
  ),
  cooling(
    'ARCTIC',
    'ARCTIC P12 PWM PST (5 Pack) - PC Fans, 120mm Case Fan, Pressure-Optimised, Quiet Computer, 200-1800 RPM - Black',
    32.99,
    { kind: 'fan', n: 5 },
    {
      kg: 0.8,
      seller: 'ARCTIC GmbH',
      words: 'case fan cooling airflow',
      tags: ['120 mm', 'PWM'],
      about: [
        'High static pressure for radiators and dense cases',
        'PST lets the fans share one connector',
        '0 dB mode below 5% PWM'
      ],
      specs: [
        ['Item Dimensions', '120 x 120 x 25 mm'],
        ['Maximum Rotational Speed', '1800 RPM'],
        ['Number of Items', '5']
      ]
    }
  ),
  cooling(
    'Thermal Grizzly',
    'Thermal Grizzly Kryonaut Thermal Paste - High-Performance Thermal Compound for CPU and GPU, 5.55 g',
    19.99,
    { kind: 'paste' },
    {
      kg: 0.05,
      words: 'thermal paste compound repaste gpu cpu',
      tags: ['Thermal paste'],
      about: [
        'For processors and graphics cards under heavy load',
        'Does not cure and is not electrically conductive',
        'Applicator included'
      ],
      specs: [
        ['Net Content', '5.55 grams'],
        ['Thermal Conductivity', '12.5 W/mK']
      ]
    }
  ),
  enclosure(
    'Fractal Design',
    'Fractal Design Define 7 XL Black Solid Panel Silent Modular E-ATX Full Tower Computer Case',
    219.99,
    { kind: 'case', colour: '#1b1c1f' },
    {
      kg: 16.5,
      words: 'case tower e-atx multi gpu workstation',
      tags: ['Full tower', 'E-ATX', 'Quiet'],
      about: [
        'Room for E-ATX boards and up to 18 drives',
        'Sound-damped panels',
        'Three Dynamic X2 GP-14 fans included'
      ],
      specs: [
        ['Motherboard Compatibility', 'E-ATX'],
        ['Case Type', 'Full Tower'],
        ['Material', 'Steel']
      ]
    }
  ),
  enclosure(
    'AAAwave',
    'AAAWAVE Open Frame GPU Rig Case, 12 GPU Mining and Workstation Frame, Steel, Stackable, with Fan Mounts',
    89.99,
    { kind: 'rig' },
    {
      kg: 7,
      fulfilled: true,
      seller: 'AAAwave',
      words: 'open frame rig multi gpu mining case',
      tags: ['Open frame', '12 GPUs'],
      about: [
        'Holds up to 12 graphics cards on risers',
        'Mounts for two power supplies',
        'Tool-light assembly, rubber feet'
      ],
      specs: [
        ['Material', 'Alloy Steel'],
        ['Cooling Method', 'Air']
      ]
    }
  ),
  small(
    'Raspberry Pi',
    'Raspberry Pi 5 Single Board Computer, 2.4GHz Quad-Core Arm Cortex-A76',
    95,
    { kind: 'pi' },
    {
      kg: 0.1,
      fulfilled: false,
      seller: 'CanaKit Store',
      photo: 'Raspberry Pi 5',
      words: 'raspberry pi maker board linux',
      tags: ['Arm', 'Linux'],
      options: [
        {
          name: 'RAM',
          values: [{ label: '4GB' }, { label: '8GB', plusCents: 3500 }, { label: '16GB', plusCents: 11000 }]
        }
      ],
      about: [
        '2.4GHz quad-core 64-bit Arm Cortex-A76',
        'PCIe 2.0 x1 for fast peripherals',
        'Two USB 3.0 and two USB 2.0 ports, Gigabit Ethernet',
        'Power supply not included'
      ],
      specs: [
        ['Processor', 'Broadcom BCM2712'],
        ['Wireless Type', '802.11ac, Bluetooth 5.0'],
        ['Operating System', 'Linux']
      ]
    }
  ),
  small(
    'NVIDIA',
    'NVIDIA Jetson Orin Nano Super Developer Kit, 8GB, 67 TOPS',
    249,
    { kind: 'jetson' },
    {
      kg: 0.5,
      fulfilled: false,
      seller: 'Harbor Workstation Supply',
      photo: 'Jetson Orin Nano',
      words: 'edge ai robotics jetson',
      tags: ['Arm', 'Linux', 'CUDA'],
      about: [
        'Up to 67 TOPS for small models at the edge',
        '1024-core Ampere GPU with 32 Tensor Cores',
        '7W to 25W',
        'Boots from microSD or NVMe'
      ],
      specs: [
        ['Ram Memory Installed Size', '8 GB'],
        ['Processor', '6-core Arm Cortex-A78AE'],
        ['Operating System', 'Linux']
      ]
    }
  )
];
