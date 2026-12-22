import { shelf } from './make';

const laptop = shelf('Computers', 'Computers & Tablets', 'Laptops', 'Traditional Laptops');
const desktop = shelf('Computers', 'Computers & Tablets', 'Desktops', 'Minis');
const tablet = shelf('Computers', 'Computers & Tablets', 'Tablets');
const monitor = shelf('Computers', 'Monitors');
const typing = shelf('Computers', 'Computer Accessories & Peripherals', 'Keyboards, Mice & Accessories');
const video = shelf('Electronics', 'Video', 'Webcams & Microphones');
const audio = shelf('Electronics', 'Headphones', 'Over-Ear Headphones');
const phone = shelf('Cell Phones & Accessories', 'Cell Phones');
const extra = shelf('Cell Phones & Accessories', 'Accessories', 'Chargers & Power Adapters');
const router = shelf('Computers', 'Networking Products', 'Routers');
const storage = shelf('Computers', 'Data Storage', 'External Solid State Drives');
const reader = shelf('Electronics', 'eBook Readers & Accessories', 'eBook Readers');

export const DEVICES = [
  laptop(
    'Apple',
    'Apple 2025 MacBook Pro Laptop with M5 chip with 10-core CPU and 10-core GPU: Built for Apple Intelligence, 14.2-inch Liquid Retina XDR Display, 16GB Unified Memory, 512GB SSD Storage; Space Black',
    1599,
    { kind: 'macbook', colour: '#2e3034' },
    {
      kg: 1.6,
      photo: 'MacBook Pro',
      words: 'laptop notebook computer mac',
      tags: ['macOS', '14 inch', 'Apple silicon'],
      options: [
        {
          name: 'Capacity',
          values: [
            { label: '16GB / 512GB' },
            { label: '24GB / 1TB', plusCents: 40000 },
            { label: '32GB / 1TB', plusCents: 60000 }
          ]
        },
        { name: 'Color', values: [{ label: 'Space Black' }, { label: 'Silver' }] }
      ],
      about: [
        'M5 with a Neural Accelerator in each GPU core',
        'Up to 24 hours of battery life',
        '14.2-inch Liquid Retina XDR display with up to 1600 nits peak',
        'Three Thunderbolt 4 ports, HDMI, SDXC slot and MagSafe 3'
      ],
      specs: [
        ['Model Name', 'MacBook Pro'],
        ['Screen Size', '14.2 Inches'],
        ['CPU Model', 'Apple M5'],
        ['Operating System', 'Mac OS'],
        ['Item Weight', '3.4 Pounds']
      ]
    }
  ),
  laptop(
    'Apple',
    'Apple 2025 MacBook Air 13-inch Laptop with M4 chip: 13.6-inch Liquid Retina Display, 16GB Unified Memory, 256GB SSD Storage, 12MP Center Stage Camera, Touch ID; Sky Blue',
    999,
    { kind: 'macbook', colour: '#b9c9d8' },
    {
      kg: 1.3,
      photo: 'MacBook Air',
      words: 'laptop notebook computer mac',
      tags: ['macOS', '13 inch', 'Apple silicon'],
      options: [
        {
          name: 'Capacity',
          values: [
            { label: '16GB / 256GB' },
            { label: '16GB / 512GB', plusCents: 20000 },
            { label: '24GB / 512GB', plusCents: 40000 }
          ]
        },
        {
          name: 'Color',
          values: [{ label: 'Sky Blue' }, { label: 'Silver' }, { label: 'Starlight' }, { label: 'Midnight' }]
        }
      ],
      about: [
        'M4 with 10-core CPU',
        'Up to 18 hours of battery life',
        'Drives two external displays with the lid open',
        'Silent, no fan'
      ],
      specs: [
        ['Model Name', 'MacBook Air'],
        ['Screen Size', '13.6 Inches'],
        ['CPU Model', 'Apple M4'],
        ['Operating System', 'Mac OS'],
        ['Item Weight', '2.7 Pounds']
      ]
    }
  ),
  laptop(
    'ASUS',
    'ASUS ROG Strix SCAR 18 (2025) Gaming Laptop, 18" ROG Nebula HDR 2.5K 240Hz, NVIDIA GeForce RTX 5090 Laptop GPU 24GB, Intel Core Ultra 9 275HX, 64GB DDR5, 4TB SSD, Wi-Fi 7, Windows 11 Pro',
    4399.99,
    { kind: 'gaminglaptop' },
    {
      kg: 3.3,
      words: 'gaming laptop notebook rtx 5090 machine learning',
      tags: ['Windows', '18 inch', 'RTX 5090'],
      about: [
        'GeForce RTX 5090 Laptop GPU with 24GB GDDR7 at up to 175W',
        'Mini LED display with 2,000 dimming zones',
        'Tool-less access to memory and storage',
        'Vapor chamber and three fans'
      ],
      specs: [
        ['Screen Size', '18 Inches'],
        ['CPU Model', 'Core Ultra 9 275HX'],
        ['Ram Memory Installed Size', '64 GB'],
        ['Operating System', 'Windows 11 Pro'],
        ['Item Weight', '7.3 Pounds']
      ]
    }
  ),
  laptop(
    'Lenovo',
    'Lenovo ThinkPad X1 Carbon Gen 13 Aura Edition, 14" 2.8K OLED, Intel Core Ultra 7 258V, 32GB LPDDR5x, 1TB SSD, Wi-Fi 7, Windows 11 Pro',
    1999,
    { kind: 'laptop', colour: '#1c1c1e' },
    {
      kg: 1,
      photo: 'ThinkPad X1 Carbon',
      words: 'laptop notebook business linux',
      tags: ['Windows', '14 inch', 'Ultralight'],
      about: [
        'Under 2.2 lb with a carbon-fiber lid',
        '14-inch 2.8K OLED at 120Hz',
        'The keyboard people buy ThinkPads for',
        'Runs Linux well'
      ],
      specs: [
        ['Screen Size', '14 Inches'],
        ['CPU Model', 'Core Ultra 7 258V'],
        ['Ram Memory Installed Size', '32 GB'],
        ['Operating System', 'Windows 11 Pro'],
        ['Item Weight', '2.2 Pounds']
      ]
    }
  ),
  laptop(
    'acer',
    'acer Aspire Go 15 Slim Laptop, 15.6" Full HD IPS, AMD Ryzen 3 7320U, 8GB LPDDR5, 128GB NVMe SSD, Wi-Fi 6, Windows 11 Home in S Mode',
    299.99,
    { kind: 'laptop', colour: '#c9ccd1' },
    {
      kg: 1.8,
      words: 'cheap laptop notebook student',
      tags: ['Windows', '15 inch', 'Budget'],
      about: [
        '15.6-inch Full HD IPS display',
        'For browsing, office work and lessons',
        'USB-C, HDMI and two USB-A ports'
      ],
      specs: [
        ['Screen Size', '15.6 Inches'],
        ['CPU Model', 'Ryzen 3 7320U'],
        ['Ram Memory Installed Size', '8 GB'],
        ['Operating System', 'Windows 11 S']
      ]
    }
  ),
  desktop(
    'Apple',
    'Apple 2025 Mac Studio with M3 Ultra chip, 28-core CPU, 60-core GPU: 96GB Unified Memory, 1TB SSD Storage, 10Gb Ethernet',
    3999,
    { kind: 'macstudio' },
    {
      kg: 3.6,
      photo: 'Mac Studio',
      words: 'mac desktop local llm unified memory',
      tags: ['macOS', 'Apple silicon', '96 GB RAM'],
      about: [
        '96GB of unified memory that the GPU can use: runs large language models locally',
        '819GB/s memory bandwidth',
        'Four Thunderbolt 5 ports on the back, two on the front, 10Gb Ethernet',
        'Quiet under full load'
      ],
      specs: [
        ['CPU Model', 'Apple M3 Ultra'],
        ['Ram Memory Installed Size', '96 GB'],
        ['Hard Disk Size', '1 TB'],
        ['Operating System', 'Mac OS'],
        ['Item Weight', '8 Pounds']
      ]
    }
  ),
  desktop(
    'Apple',
    'Apple 2024 Mac mini Desktop Computer with M4 chip with 10-core CPU and 10-core GPU: 16GB Unified Memory, 256GB SSD Storage, Gigabit Ethernet',
    599,
    { kind: 'macmini' },
    {
      kg: 0.7,
      photo: 'Mac mini',
      words: 'mac desktop small computer',
      tags: ['macOS', 'Apple silicon'],
      about: ['Five by five inches', 'Front USB-C and headphone ports', 'Drives three displays'],
      specs: [
        ['CPU Model', 'Apple M4'],
        ['Ram Memory Installed Size', '16 GB'],
        ['Hard Disk Size', '256 GB'],
        ['Operating System', 'Mac OS']
      ]
    }
  ),
  desktop(
    'NVIDIA',
    'NVIDIA DGX Spark Personal AI Supercomputer, GB10 Grace Blackwell Superchip, 128GB Unified Memory, 4TB NVMe SSD, ConnectX-7',
    3999,
    { kind: 'spark' },
    {
      kg: 1.2,
      fulfilled: false,
      seller: 'Harbor Workstation Supply',
      photo: 'DGX Spark',
      words: 'ai machine learning llm dgx linux',
      tags: ['Linux', 'CUDA', '128 GB RAM'],
      about: [
        '128GB of coherent memory for models of up to 200 billion parameters',
        'DGX OS with the NVIDIA AI software stack',
        'Two of them can be linked over ConnectX-7',
        'Six inches square, 240W power supply'
      ],
      specs: [
        ['Processor', '20-core Arm'],
        ['Ram Memory Installed Size', '128 GB'],
        ['Memory Bandwidth', '273 GB/s'],
        ['Hard Disk Size', '4 TB'],
        ['Operating System', 'Linux']
      ]
    }
  ),
  tablet(
    'Apple',
    'Apple iPad Pro 11-inch (M5): Ultra Retina XDR Display, 256GB, 12MP Front/Back Camera, LiDAR Scanner, Wi-Fi 7, Face ID; Space Black',
    949,
    { kind: 'tablet' },
    {
      kg: 0.5,
      photo: 'iPad Pro',
      words: 'tablet ipad',
      tags: ['iPadOS', '11 inch'],
      options: [
        {
          name: 'Capacity',
          values: [
            { label: '256GB' },
            { label: '512GB', plusCents: 20000 },
            { label: '1TB', plusCents: 60000 }
          ]
        }
      ],
      about: [
        'Tandem OLED with up to 1600 nits peak',
        '5.3 mm thin',
        'Works with Apple Pencil Pro and Magic Keyboard'
      ],
      specs: [
        ['Screen Size', '11 Inches'],
        ['Memory Storage Capacity', '256 GB'],
        ['Operating System', 'iPadOS']
      ]
    }
  ),
  reader(
    'Amazon',
    'Amazon Kindle Paperwhite 16GB (newest model) - Our fastest Kindle ever, with new 7" glare-free display and weeks of battery life - Black',
    159.99,
    { kind: 'kindle' },
    {
      kg: 0.3,
      photo: 'Kindle Paperwhite',
      words: 'kindle ebook reader e-reader',
      tags: ['7 inch', 'Waterproof'],
      about: [
        '7-inch 300 ppi glare-free display',
        'Up to 12 weeks on a charge',
        'Waterproof to two meters',
        'Warm light for the evening'
      ],
      specs: [
        ['Screen Size', '7 Inches'],
        ['Memory Storage Capacity', '16 GB'],
        ['Water Resistance', 'IPX8']
      ]
    }
  ),
  monitor(
    'Dell',
    'Dell UltraSharp 32 6K Monitor - U3224KBA - IPS Black, 6144 x 3456, 60Hz, Thunderbolt 4 Hub, 4K HDR Webcam, Speakers',
    2399.99,
    { kind: 'monitor', n: 32 },
    {
      kg: 13,
      words: 'monitor display screen 6k',
      tags: ['32 inch', '6K', 'USB-C'],
      about: [
        '6144 x 3456 on 31.5 inches: sharp text for long days',
        'IPS Black with 2000:1 contrast',
        '140W charging over Thunderbolt 4',
        'Built-in 4K webcam'
      ],
      specs: [
        ['Screen Size', '31.5 Inches'],
        ['Resolution', '6144 x 3456 Pixels'],
        ['Refresh Rate', '60 Hz']
      ]
    }
  ),
  monitor(
    'LG',
    'LG 27GS95QE 27-inch Ultragear OLED QHD Gaming Monitor, 240Hz, 0.03ms, NVIDIA G-SYNC Compatible, DisplayHDR True Black 400',
    699.99,
    { kind: 'monitor', n: 27 },
    {
      kg: 7,
      words: 'monitor display screen gaming oled',
      tags: ['27 inch', 'QHD', 'OLED', '240 Hz'],
      about: [
        '240Hz OLED with 0.03ms response',
        'Anti-glare low-reflection coating',
        'HDMI 2.1 and DisplayPort 1.4'
      ],
      specs: [
        ['Screen Size', '27 Inches'],
        ['Resolution', '2560 x 1440 Pixels'],
        ['Refresh Rate', '240 Hz']
      ]
    }
  ),
  monitor(
    'acer',
    'acer KB272 EBI 27" IPS Full HD (1920 x 1080) Zero-Frame Office Monitor, 100Hz, 1ms VRB, Adaptive-Sync, HDMI & VGA',
    109.99,
    { kind: 'monitor', n: 27 },
    {
      kg: 4,
      words: 'monitor display screen cheap office',
      tags: ['27 inch', 'Full HD', '100 Hz', 'Budget'],
      about: ['27-inch Full HD IPS panel', '100Hz refresh rate', 'Tilt adjustment, wall mount ready'],
      specs: [
        ['Screen Size', '27 Inches'],
        ['Resolution', '1920 x 1080 Pixels'],
        ['Refresh Rate', '100 Hz']
      ]
    }
  ),
  typing(
    'Keychron',
    'Keychron Q1 Max Wireless Custom Mechanical Keyboard, 75% Layout Aluminum, QMK/VIA, 2.4GHz/Bluetooth/Wired, Hot-Swappable, Gateron Jupiter',
    219.99,
    { kind: 'keyboard', colour: '#33363c' },
    {
      kg: 1.9,
      seller: 'Keychron',
      words: 'keyboard mechanical wireless',
      tags: ['Mechanical', 'Wireless', 'Hot-swap'],
      options: [{ name: 'Switch', values: [{ label: 'Red' }, { label: 'Brown' }, { label: 'Banana' }] }],
      about: [
        'Full aluminum body with double gasket',
        'Program every key with QMK or VIA',
        'Switches come out without soldering'
      ],
      specs: [
        ['Connectivity Technology', 'Bluetooth, USB-C, 2.4GHz'],
        ['Number of Keys', '82'],
        ['Item Weight', '4.1 Pounds']
      ]
    }
  ),
  typing(
    'Logitech',
    'Logitech MX Master 3S Bluetooth Edition Wireless Mouse, Ultra-Fast Scrolling, Ergo, 8K DPI, Track on Glass, Quiet Clicks - Graphite',
    99.99,
    { kind: 'mouse' },
    {
      kg: 0.2,
      photo: 'Logitech MX Master',
      words: 'mouse wireless ergonomic',
      tags: ['Wireless', 'Quiet'],
      about: [
        '8000 DPI sensor that tracks on glass',
        'Electromagnetic wheel: 1,000 lines per second',
        'Works on three computers at once',
        '70 days on a charge'
      ],
      specs: [
        ['Connectivity Technology', 'Bluetooth'],
        ['Number of Buttons', '7'],
        ['Item Weight', '5 Ounces']
      ]
    }
  ),
  video(
    'Logitech',
    'Logitech Brio 4K Webcam, Ultra HD Video Calling, Noise-Canceling Mics, HD Auto Light Correction, Wide Field of View',
    159.99,
    { kind: 'webcam' },
    {
      kg: 0.2,
      words: 'webcam camera zoom meeting streaming',
      tags: ['4K', 'USB-C'],
      about: ['4K at 30 frames or 1080p at 60', 'RightLight 3 with HDR', 'Privacy shutter included'],
      specs: [
        ['Video Capture Resolution', '2160p'],
        ['Connectivity Technology', 'USB']
      ]
    }
  ),
  video(
    'Shure',
    'Shure SM7B Vocal Dynamic Studio Microphone for Broadcast, Podcast & Recording, XLR, Wide-Range Frequency',
    399,
    { kind: 'mic' },
    {
      kg: 1.2,
      photo: 'Shure SM7B',
      words: 'microphone podcast streaming xlr',
      tags: ['XLR', 'Dynamic'],
      about: [
        'The studio voice microphone of radio and podcasts',
        'Rejects room noise and hum from monitors',
        'Needs an interface with plenty of gain'
      ],
      specs: [
        ['Connector Type', 'XLR'],
        ['Polar Pattern', 'Unidirectional'],
        ['Item Weight', '2.7 Pounds']
      ]
    }
  ),
  audio(
    'Sony',
    'Sony WH-1000XM6 The Best Noise Canceling Wireless Headphones, HD NC Processor QN3, 12 Microphones, 30 Hours Battery - Black',
    449.99,
    { kind: 'headphones' },
    {
      kg: 0.6,
      photo: 'Sony WH-1000XM6',
      words: 'headphones noise cancelling wireless bluetooth',
      tags: ['Wireless', 'Noise canceling'],
      options: [
        {
          name: 'Color',
          values: [{ label: 'Black' }, { label: 'Platinum Silver' }, { label: 'Midnight Blue' }]
        }
      ],
      about: [
        'Twelve microphones take the edge off a server room',
        'Up to 30 hours of battery, three hours from three minutes of charging',
        'Folds flat with a magnetic case'
      ],
      specs: [
        ['Connectivity Technology', 'Bluetooth 5.3'],
        ['Noise Control', 'Active Noise Cancellation'],
        ['Item Weight', '9 Ounces']
      ]
    }
  ),
  phone(
    'Google',
    'Google Pixel 10 Pro - Unlocked Android Smartphone with Gemini, Triple Rear Camera, 24+ Hour Battery, 6.3" Super Actua Display - Obsidian',
    999,
    { kind: 'phone', colour: '#26282b' },
    {
      kg: 0.4,
      photo: 'Pixel 10 Pro',
      words: 'phone smartphone android pixel',
      tags: ['Android', 'Unlocked'],
      options: [
        {
          name: 'Capacity',
          values: [
            { label: '128GB' },
            { label: '256GB', plusCents: 10000 },
            { label: '512GB', plusCents: 22000 }
          ]
        }
      ],
      about: [
        'Google Tensor G5 with Gemini Nano on the device',
        'Triple camera with 5x telephoto',
        'Seven years of updates',
        'Works with all major U.S. carriers'
      ],
      specs: [
        ['Screen Size', '6.3 Inches'],
        ['Ram Memory Installed Size', '16 GB'],
        ['Operating System', 'Android 16']
      ]
    }
  ),
  phone(
    'SAMSUNG',
    'SAMSUNG Galaxy S25 Ultra Cell Phone, Unlocked AI Smartphone, 200MP Camera, S Pen, Long Battery Life, US Version, Titanium Black',
    1299.99,
    { kind: 'phone', colour: '#3a3b3e' },
    {
      kg: 0.4,
      photo: 'Galaxy S25 Ultra',
      words: 'phone smartphone android galaxy',
      tags: ['Android', 'Unlocked'],
      options: [
        {
          name: 'Capacity',
          values: [
            { label: '256GB' },
            { label: '512GB', plusCents: 12000 },
            { label: '1TB', plusCents: 36000 }
          ]
        }
      ],
      about: [
        '200MP main camera and 50MP ultrawide',
        'Snapdragon 8 Elite for Galaxy',
        'S Pen included',
        'Seven years of updates'
      ],
      specs: [
        ['Screen Size', '6.9 Inches'],
        ['Ram Memory Installed Size', '12 GB'],
        ['Operating System', 'Android 15']
      ]
    }
  ),
  extra(
    'Anker',
    'Anker Prime Charger, 100W GaN 3-Port USB-C Wall Charger, Foldable, for MacBook Pro, iPad, iPhone, Galaxy',
    59.99,
    { kind: 'charger' },
    {
      kg: 0.2,
      seller: 'AnkerDirect',
      words: 'charger usb-c gan',
      tags: ['100 W', 'USB-C'],
      about: ['100W from a block the size of an AirPods case', 'Three devices at once', 'Foldable plug'],
      specs: [
        ['Wattage', '100 watts'],
        ['Connector Type', 'USB Type C'],
        ['Total USB Ports', '3']
      ]
    }
  ),
  extra(
    'Anker',
    'Anker 737 Power Bank (PowerCore 24K), 24,000mAh 3-Port Portable Charger with 140W Output, Smart Digital Display',
    109.99,
    { kind: 'powerbank' },
    {
      kg: 0.7,
      seller: 'AnkerDirect',
      words: 'power bank battery portable charger outage',
      tags: ['140 W', 'USB-C'],
      about: [
        '140W: charges a laptop and a phone at the same time',
        '24,000mAh, allowed on flights',
        'Display shows watts and time left'
      ],
      specs: [
        ['Battery Capacity', '24000 Milliamp Hours'],
        ['Wattage', '140 watts'],
        ['Item Weight', '1.4 Pounds']
      ]
    }
  ),
  router(
    'ASUS',
    'ASUS RT-BE96U BE19000 802.11BE Tri-Band Performance WiFi 7 Extendable Router, Dual 10G Ports, AiProtection Pro',
    599.99,
    { kind: 'router' },
    {
      kg: 1.3,
      words: 'router wifi 7 10gbe',
      tags: ['WiFi 7', '10 GbE'],
      about: [
        'Two 10Gbps ports for fast internet and a NAS',
        'WiFi 7 on three bands',
        'Security updates without a subscription'
      ],
      specs: [
        ['Wireless Type', '802.11be'],
        ['Data Transfer Rate', '19 Gigabits Per Second']
      ]
    }
  ),
  storage(
    'Samsung',
    'SAMSUNG T9 Portable SSD, USB 3.2 Gen 2x2 External Solid State Drive, Seq. Read Speeds Up to 2,000MB/s, Black',
    179.99,
    { kind: 'portable' },
    {
      kg: 0.2,
      words: 'external ssd portable drive backup',
      tags: ['USB-C', 'Portable'],
      options: [
        {
          name: 'Capacity',
          values: [{ label: '1TB' }, { label: '2TB', plusCents: 11000 }, { label: '4TB', plusCents: 33000 }]
        }
      ],
      about: ['Up to 2,000MB/s', 'Survives a drop from 9.8 feet', 'USB-C and USB-A cables included'],
      specs: [
        ['Hard Disk Interface', 'USB 3.2 Gen 2x2'],
        ['Item Weight', '4.3 Ounces']
      ]
    }
  )
];
