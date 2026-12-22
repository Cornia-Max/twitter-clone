import { shelf } from './make';

const card = shelf('Computers', 'Computer Components', 'Internal Components', 'Graphics Cards');
const pc = shelf('Computers', 'Computers & Tablets', 'Desktops', 'Towers');

const workstation = 'machine learning ai cuda workstation server gpu graphics card';
const reseller = { fulfilled: false } as const;

/** Every card the hardware side of this world knows (src/modules/compute), as it is really sold on a marketplace. */
export const GRAPHICS = [
  card(
    'ASUS',
    'ASUS TUF Gaming GeForce RTX 5090 32GB GDDR7 OC Edition Graphics Card (PCIe 5.0, 32GB GDDR7, HDMI 2.1b, DisplayPort 2.1b, 3.6-Slot, Protective PCB Coating, Vapor Chamber)',
    3399.99,
    { kind: 'gpu3', colour: '#3b3f45', text: 'RTX 5090' },
    {
      skuId: 'rtx-5090',
      kg: 3.6,
      photo: 'GeForce RTX 5090',
      words: 'gpu nvidia gaming machine learning ai cuda',
      tags: ['32 GB', 'GDDR7', 'Triple fan', 'Overclocked'],
      about: [
        'Powered by the NVIDIA Blackwell architecture and DLSS 4',
        '32GB GDDR7 on a 512-bit bus for large scenes, local language models and fine-tuning',
        'Vapor chamber and phase-change GPU thermal pad for lower temperatures under long loads',
        'Protective PCB coating helps to protect against short circuits caused by moisture, dust or debris',
        'Needs a 12V-2x6 power connector; a 1000W power supply is recommended'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA GeForce RTX 5090'],
        ['Graphics Ram Size', '32 GB'],
        ['Graphics RAM Type', 'GDDR7'],
        ['CUDA Cores', '21,760'],
        ['Memory Bandwidth', '1,792 GB/s'],
        ['Wattage', '575 watts'],
        ['Card Interface', 'PCI-Express x16 5.0']
      ]
    }
  ),
  card(
    'GIGABYTE',
    'GIGABYTE GeForce RTX 5090 WINDFORCE OC 32G Graphics Card, 32GB 512-bit GDDR7, PCIe 5.0, WINDFORCE Cooling System, GV-N5090WF3OC-32GD',
    3249.99,
    { kind: 'gpu3', colour: '#26292e', text: 'RTX 5090' },
    {
      skuId: 'rtx-5090',
      kg: 2.8,
      photo: 'GeForce RTX 5090',
      words: 'gpu nvidia gaming machine learning ai cuda',
      tags: ['32 GB', 'GDDR7', 'Triple fan'],
      about: [
        'Powered by the NVIDIA Blackwell architecture and DLSS 4',
        'Three fans with alternate spinning and server-grade thermal conductive gel',
        '32GB GDDR7 512-bit memory interface',
        'Holder included to support the weight of the card',
        '1000W power supply recommended'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA GeForce RTX 5090'],
        ['Graphics Ram Size', '32 GB'],
        ['Graphics RAM Type', 'GDDR7'],
        ['Wattage', '575 watts'],
        ['Card Interface', 'PCI-Express x16 5.0'],
        ['Item model number', 'GV-N5090WF3OC-32GD']
      ]
    }
  ),
  card(
    'MSI',
    'MSI GeForce RTX 4090 GAMING X TRIO 24G Graphics Card, 24GB GDDR6X 384-bit, TRI FROZR 3, PCIe 4.0',
    2799,
    { kind: 'gpu3', colour: '#1f2126', text: 'RTX 4090' },
    {
      ...reseller,
      seller: 'Northbay PC Parts',
      skuId: 'rtx-4090',
      kg: 2.3,
      photo: 'GeForce RTX 4090',
      words: 'gpu nvidia gaming machine learning ai cuda',
      tags: ['24 GB', 'GDDR6X', 'Triple fan', 'Overclocked'],
      about: [
        'NVIDIA Ada Lovelace architecture with 4th generation Tensor Cores',
        '24GB GDDR6X on a 384-bit bus',
        'TRI FROZR 3 cooling with TORX FAN 5.0',
        'No longer in production; sold by marketplace sellers while stock lasts',
        '850W power supply recommended, 16-pin connector'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA GeForce RTX 4090'],
        ['Graphics Ram Size', '24 GB'],
        ['Graphics RAM Type', 'GDDR6X'],
        ['CUDA Cores', '16,384'],
        ['Memory Bandwidth', '1,008 GB/s'],
        ['Wattage', '450 watts'],
        ['Card Interface', 'PCI-Express x16 4.0']
      ]
    }
  ),
  card(
    'NVIDIA',
    'NVIDIA GeForce RTX 4090 Founders Edition Graphics Card 24GB GDDR6X (Renewed)',
    2149,
    { kind: 'founders', text: 'RTX 4090' },
    {
      ...reseller,
      seller: 'SecondRun Electronics',
      renewed: true,
      skuId: 'rtx-4090',
      kg: 2.2,
      photo: 'GeForce RTX 4090',
      words: 'gpu machine learning ai cuda used refurbished',
      tags: ['24 GB', 'GDDR6X', 'Founders Edition'],
      about: [
        'Inspected and tested to work and look like new, with a 90-day Amazon Renewed Guarantee',
        '24GB GDDR6X memory',
        'Dual axial flow-through cooler, 3-slot',
        'Comes in a generic box with a 16-pin adapter'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA GeForce RTX 4090'],
        ['Graphics Ram Size', '24 GB'],
        ['Graphics RAM Type', 'GDDR6X'],
        ['Wattage', '450 watts'],
        ['Card Interface', 'PCI-Express x16 4.0'],
        ['Condition', 'Renewed']
      ]
    }
  ),
  card(
    'EVGA',
    'EVGA GeForce RTX 3090 FTW3 Ultra Gaming, 24GB GDDR6X, iCX3 Technology, 24G-P5-3987-KR (Renewed)',
    899.99,
    { kind: 'gpu3', colour: '#2b2b2f', text: 'RTX 3090' },
    {
      ...reseller,
      seller: 'SecondRun Electronics',
      renewed: true,
      skuId: 'rtx-3090',
      kg: 2.0,
      photo: 'GeForce RTX 3090',
      words: 'gpu nvidia nvlink machine learning ai cuda used refurbished',
      tags: ['24 GB', 'GDDR6X', 'NVLink', 'Triple fan'],
      about: [
        'Inspected and tested to work and look like new, with a 90-day Amazon Renewed Guarantee',
        '24GB GDDR6X: still the cheapest way to 24GB with CUDA',
        'NVLink connector for pairing two cards',
        'Three 8-pin power connectors, 750W power supply or more'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA GeForce RTX 3090'],
        ['Graphics Ram Size', '24 GB'],
        ['Graphics RAM Type', 'GDDR6X'],
        ['CUDA Cores', '10,496'],
        ['Wattage', '350 watts'],
        ['Card Interface', 'PCI-Express x16 4.0'],
        ['Condition', 'Renewed']
      ]
    }
  ),
  card(
    'PNY',
    'PNY NVIDIA RTX PRO 6000 Blackwell Workstation Edition 96GB GDDR7 ECC Professional Graphics Card, VCNRTXPRO6000-PB',
    8999,
    { kind: 'founders', text: 'RTX PRO', colour: '#2f3338' },
    {
      ...reseller,
      seller: 'Harbor Workstation Supply',
      skuId: 'rtx-pro-6000',
      kg: 2.4,
      photo: 'RTX PRO 6000',
      words: workstation,
      tags: ['96 GB', 'GDDR7', 'ECC', 'Professional'],
      about: [
        '96GB GDDR7 with ECC: room for large models on a single card',
        'NVIDIA Blackwell architecture, 24,064 CUDA cores',
        'Four DisplayPort 2.1b outputs',
        'Up to 600W on one 16-pin connector'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA RTX PRO 6000 Blackwell'],
        ['Graphics Ram Size', '96 GB'],
        ['Graphics RAM Type', 'GDDR7 ECC'],
        ['CUDA Cores', '24,064'],
        ['Wattage', '600 watts'],
        ['Card Interface', 'PCI-Express x16 5.0']
      ]
    }
  ),
  card(
    'PNY',
    'PNY NVIDIA RTX 6000 Ada Generation 48GB GDDR6 ECC Professional Graphics Card, VCNRTX6000ADA-PB',
    6799,
    { kind: 'blower', text: 'RTX 6000' },
    {
      ...reseller,
      seller: 'Harbor Workstation Supply',
      skuId: 'rtx-6000-ada',
      kg: 1.6,
      photo: 'RTX 6000 Ada',
      words: workstation,
      tags: ['48 GB', 'GDDR6', 'ECC', 'Professional', 'Blower'],
      about: [
        '48GB GDDR6 with ECC',
        'Dual-slot blower that exhausts out of the case, made for multi-GPU workstations',
        '18,176 CUDA cores, 568 Tensor Cores',
        '300W on one 16-pin connector'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA RTX 6000 Ada Generation'],
        ['Graphics Ram Size', '48 GB'],
        ['Graphics RAM Type', 'GDDR6 ECC'],
        ['Memory Bandwidth', '960 GB/s'],
        ['Wattage', '300 watts'],
        ['Card Interface', 'PCI-Express x16 4.0']
      ]
    }
  ),
  card(
    'PNY',
    'PNY NVIDIA RTX A6000 48GB GDDR6 Professional Graphics Card, NVLink Support, VCNRTXA6000-PB',
    4399,
    { kind: 'blower', text: 'RTX A6000' },
    {
      ...reseller,
      seller: 'Harbor Workstation Supply',
      skuId: 'rtx-a6000',
      kg: 1.5,
      photo: 'RTX A6000',
      words: workstation,
      tags: ['48 GB', 'GDDR6', 'ECC', 'NVLink', 'Professional', 'Blower'],
      about: [
        '48GB GDDR6 with ECC, 96GB across two cards with NVLink',
        'Dual-slot blower design',
        '10,752 CUDA cores',
        '300W on one 8-pin CPU connector'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA RTX A6000'],
        ['Graphics Ram Size', '48 GB'],
        ['Graphics RAM Type', 'GDDR6 ECC'],
        ['Memory Bandwidth', '768 GB/s'],
        ['Wattage', '300 watts'],
        ['Card Interface', 'PCI-Express x16 4.0']
      ]
    }
  ),
  card(
    'PNY',
    'PNY NVIDIA RTX A5000 24GB GDDR6 Professional Graphics Card, VCNRTXA5000-PB',
    1899,
    { kind: 'blower', text: 'RTX A5000' },
    {
      ...reseller,
      seller: 'Harbor Workstation Supply',
      skuId: 'rtx-a5000',
      kg: 1.2,
      photo: 'RTX A5000',
      words: workstation,
      tags: ['24 GB', 'GDDR6', 'ECC', 'NVLink', 'Professional', 'Blower'],
      about: [
        '24GB GDDR6 with ECC',
        'Dual-slot blower design for dense workstations',
        '8,192 CUDA cores',
        '230W on one 8-pin connector'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA RTX A5000'],
        ['Graphics Ram Size', '24 GB'],
        ['Graphics RAM Type', 'GDDR6 ECC'],
        ['Memory Bandwidth', '768 GB/s'],
        ['Wattage', '230 watts'],
        ['Card Interface', 'PCI-Express x16 4.0']
      ]
    }
  ),
  card(
    'PNY',
    'PNY NVIDIA RTX A4000 16GB GDDR6 Single-Slot Professional Graphics Card, VCNRTXA4000-PB',
    899,
    { kind: 'blower', text: 'RTX A4000', n: 1 },
    {
      skuId: 'rtx-a4000',
      kg: 0.7,
      photo: 'RTX A4000',
      words: workstation,
      tags: ['16 GB', 'GDDR6', 'ECC', 'Single slot', 'Professional', 'Blower'],
      about: [
        '16GB GDDR6 with ECC in a single slot',
        '6,144 CUDA cores',
        '140W on one 6-pin connector',
        'Four DisplayPort 1.4a outputs'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA RTX A4000'],
        ['Graphics Ram Size', '16 GB'],
        ['Graphics RAM Type', 'GDDR6 ECC'],
        ['Memory Bandwidth', '448 GB/s'],
        ['Wattage', '140 watts'],
        ['Card Interface', 'PCI-Express x16 4.0']
      ]
    }
  ),
  card(
    'NVIDIA',
    'NVIDIA L40S 48GB GDDR6 PCIe 4.0 Data Center GPU, Passive Cooling, 900-2G133-0080-000',
    8199,
    { kind: 'passive', text: 'L40S' },
    {
      ...reseller,
      seller: 'Datacore Surplus',
      skuId: 'l40s',
      kg: 1.3,
      photo: 'NVIDIA L40S',
      words: workstation,
      tags: ['48 GB', 'GDDR6', 'ECC', 'Passive', 'Data center'],
      about: [
        'For servers only: no fan, needs strong front-to-back airflow',
        '48GB GDDR6 with ECC',
        '350W on one 16-pin connector',
        'No NVLink; talks to other cards over PCIe'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA L40S'],
        ['Graphics Ram Size', '48 GB'],
        ['Graphics RAM Type', 'GDDR6 ECC'],
        ['Memory Bandwidth', '864 GB/s'],
        ['Wattage', '350 watts'],
        ['Cooling Method', 'Passive']
      ]
    }
  ),
  card(
    'NVIDIA',
    'NVIDIA A40 48GB GDDR6 PCIe Data Center GPU, Passive Cooling, 900-2G133-0000-000 (Renewed)',
    3299,
    { kind: 'passive', text: 'A40' },
    {
      ...reseller,
      seller: 'Datacore Surplus',
      renewed: true,
      skuId: 'a40',
      kg: 1.2,
      photo: 'NVIDIA A40',
      words: workstation,
      tags: ['48 GB', 'GDDR6', 'ECC', 'Passive', 'NVLink', 'Data center'],
      about: [
        'Pulled from a data center, tested, with a 90-day Amazon Renewed Guarantee',
        'For servers only: no fan, needs strong front-to-back airflow',
        '48GB GDDR6 with ECC',
        '300W on one 8-pin CPU connector'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA A40'],
        ['Graphics Ram Size', '48 GB'],
        ['Graphics RAM Type', 'GDDR6 ECC'],
        ['Memory Bandwidth', '696 GB/s'],
        ['Wattage', '300 watts'],
        ['Cooling Method', 'Passive']
      ]
    }
  ),
  card(
    'NVIDIA',
    'NVIDIA L4 24GB GDDR6 Low-Profile Data Center GPU, 72W, Single Slot, 900-2G193-0000-000',
    2499,
    { kind: 'lowprofile', text: 'L4' },
    {
      ...reseller,
      seller: 'Datacore Surplus',
      skuId: 'l4',
      kg: 0.4,
      photo: 'NVIDIA L4',
      words: workstation,
      tags: ['24 GB', 'GDDR6', 'ECC', 'Passive', 'Low profile', 'Data center'],
      about: [
        '24GB in a low-profile card without a power cable',
        'Runs on 72W from the slot',
        'Needs airflow from the server',
        'Made for inference and video'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA L4'],
        ['Graphics Ram Size', '24 GB'],
        ['Graphics RAM Type', 'GDDR6 ECC'],
        ['Memory Bandwidth', '300 GB/s'],
        ['Wattage', '72 watts'],
        ['Cooling Method', 'Passive']
      ]
    }
  ),
  card(
    'NVIDIA',
    'NVIDIA Tesla T4 16GB GDDR6 PCIe 3.0 Low-Profile GPU Accelerator, 900-2G183-0000-000 (Renewed)',
    589,
    { kind: 'lowprofile', text: 'T4' },
    {
      ...reseller,
      seller: 'Datacore Surplus',
      renewed: true,
      skuId: 't4',
      kg: 0.4,
      photo: 'Tesla T4',
      words: `${workstation} homelab`,
      tags: ['16 GB', 'GDDR6', 'ECC', 'Passive', 'Low profile', 'Data center'],
      about: [
        'Pulled from a data center, tested, with a 90-day Amazon Renewed Guarantee',
        '16GB GDDR6 with ECC',
        '70W from the slot, no power cable',
        'Passive: add a fan shroud when it goes into a desktop'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA Tesla T4'],
        ['Graphics Ram Size', '16 GB'],
        ['Graphics RAM Type', 'GDDR6 ECC'],
        ['Memory Bandwidth', '320 GB/s'],
        ['Wattage', '70 watts'],
        ['Cooling Method', 'Passive']
      ]
    }
  ),
  card(
    'NVIDIA',
    'NVIDIA Tesla V100 SXM2 16GB HBM2 GPU Accelerator Module, 900-2G503-0000-000 (Renewed)',
    259,
    { kind: 'module', text: 'V100' },
    {
      ...reseller,
      seller: 'Datacore Surplus',
      renewed: true,
      skuId: 'v100-sxm2',
      kg: 1.4,
      photo: 'Tesla V100',
      words: `${workstation} sxm homelab`,
      tags: ['16 GB', 'HBM2', 'ECC', 'NVLink', 'SXM2', 'Data center'],
      about: [
        'Module only: needs an SXM2 server board or an SXM2-to-PCIe adapter, and a heatsink',
        '16GB HBM2 with ECC',
        '300W',
        'Tested; may show marks of use on the frame'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA Tesla V100'],
        ['Graphics Ram Size', '16 GB'],
        ['Graphics RAM Type', 'HBM2'],
        ['Memory Bandwidth', '900 GB/s'],
        ['Wattage', '300 watts'],
        ['Form Factor', 'SXM2']
      ]
    }
  ),
  card(
    'NVIDIA',
    'NVIDIA A100 80GB HBM2e PCIe Tensor Core GPU, Passive Cooling, 900-21001-0020-100 (Renewed)',
    8450,
    { kind: 'passive', text: 'A100', colour: '#c9a640' },
    {
      ...reseller,
      seller: 'Datacore Surplus',
      renewed: true,
      skuId: 'a100-pcie-80',
      kg: 1.6,
      photo: 'NVIDIA A100',
      words: workstation,
      tags: ['80 GB', 'HBM2e', 'ECC', 'Passive', 'NVLink', 'Data center'],
      about: [
        'Pulled from a data center, tested, with a 90-day Amazon Renewed Guarantee',
        '80GB HBM2e with ECC at 1,935 GB/s',
        'For servers only: no fan, needs strong front-to-back airflow',
        '300W on one 8-pin CPU connector'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA A100 80GB PCIe'],
        ['Graphics Ram Size', '80 GB'],
        ['Graphics RAM Type', 'HBM2e'],
        ['Memory Bandwidth', '1,935 GB/s'],
        ['Wattage', '300 watts'],
        ['Cooling Method', 'Passive']
      ]
    }
  ),
  card(
    'NVIDIA',
    'NVIDIA H100 80GB HBM2e PCIe 5.0 Tensor Core GPU, Passive Cooling, 900-21010-0000-000',
    27995,
    { kind: 'passive', text: 'H100', colour: '#c9a640' },
    {
      ...reseller,
      seller: 'Datacore Surplus',
      skuId: 'h100-pcie',
      kg: 1.7,
      photo: 'NVIDIA H100',
      words: workstation,
      tags: ['80 GB', 'HBM2e', 'ECC', 'Passive', 'NVLink', 'Data center'],
      about: [
        '80GB HBM2e with ECC at 2 TB/s',
        'For servers only: no fan, needs strong front-to-back airflow',
        '350W on one 16-pin connector',
        'Manufacturer warranty is handled by the seller'
      ],
      specs: [
        ['Graphics Coprocessor', 'NVIDIA H100 PCIe'],
        ['Graphics Ram Size', '80 GB'],
        ['Graphics RAM Type', 'HBM2e'],
        ['Memory Bandwidth', '2,000 GB/s'],
        ['Wattage', '350 watts'],
        ['Cooling Method', 'Passive']
      ]
    }
  ),
  pc(
    'Skytech Gaming',
    'Skytech Gaming PC Desktop Tower, AMD Ryzen 7 9800X3D, NVIDIA GeForce RTX 5090 32GB, 2TB Gen4 NVMe SSD, 32GB DDR5 RAM, 1200W Gold PSU, 360mm AIO, Wi-Fi, Windows 11 Home',
    5499.99,
    { kind: 'tower', colour: '#f2f3f5', text: 'RGB' },
    {
      skuId: 'rtx-5090',
      kg: 19,
      photo: 'gaming PC',
      words: 'gaming pc prebuilt computer desktop rtx 5090 machine learning',
      tags: ['Prebuilt', 'RTX 5090', '32 GB RAM', 'Wi-Fi'],
      about: [
        'AMD Ryzen 7 9800X3D, 8 cores up to 5.2 GHz',
        'NVIDIA GeForce RTX 5090 with 32GB GDDR7',
        '32GB DDR5 and a 2TB Gen4 NVMe SSD',
        '1200W 80 Plus Gold power supply and 360mm liquid cooler',
        'Windows 11 Home, no bloatware'
      ],
      specs: [
        ['Processor', 'AMD Ryzen 7 9800X3D'],
        ['Graphics Coprocessor', 'NVIDIA GeForce RTX 5090'],
        ['RAM', '32 GB DDR5'],
        ['Hard Drive', '2 TB SSD'],
        ['Wattage', '1200 watts'],
        ['Operating System', 'Windows 11 Home']
      ]
    }
  ),
  pc(
    'CLX',
    'CLX Horus Gaming Desktop Tower PC, Intel Core Ultra 9 285K, GeForce RTX 4090 24GB, 64GB DDR5, 2TB NVMe M.2 SSD + 6TB HDD, Liquid Cooled, Windows 11',
    4699,
    { kind: 'tower', colour: '#17181c', text: 'RGB' },
    {
      fulfilled: false,
      seller: 'CLX Gaming',
      skuId: 'rtx-4090',
      kg: 20,
      photo: 'gaming PC',
      words: 'gaming pc prebuilt computer desktop rtx 4090 machine learning',
      tags: ['Prebuilt', 'RTX 4090', '64 GB RAM', 'Wi-Fi'],
      about: [
        'Intel Core Ultra 9 285K, 24 cores',
        'NVIDIA GeForce RTX 4090 with 24GB GDDR6X',
        '64GB DDR5 memory',
        '2TB NVMe SSD for the system and a 6TB hard drive for data'
      ],
      specs: [
        ['Processor', 'Intel Core Ultra 9 285K'],
        ['Graphics Coprocessor', 'NVIDIA GeForce RTX 4090'],
        ['RAM', '64 GB DDR5'],
        ['Hard Drive', '2 TB SSD + 6 TB HDD'],
        ['Operating System', 'Windows 11 Home']
      ]
    }
  )
];
