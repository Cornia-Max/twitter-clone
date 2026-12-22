import { shelf } from './make';

const furniture = shelf('Office Products', 'Office Furniture & Lighting', 'Home Office Desks');
const seat = shelf('Office Products', 'Office Furniture & Lighting', 'Chairs & Sofas');
const paper = shelf('Office Products', 'Office & School Supplies');
const deep = shelf('Books', 'Computers & Technology', 'Computer Science', 'AI & Machine Learning');
const business = shelf('Books', 'Business & Money', 'Entrepreneurship');
const tools = shelf('Tools & Home Improvement', 'Power & Hand Tools');

const book = (author: string, pages: number, publisher: string, year: number, words = '') => ({
  kg: 0.8,
  words: `book ${author} ${words}`,
  tags: ['Paperback'],
  specs: [
    ['Author', author],
    ['Publisher', publisher],
    ['Publication date', String(year)],
    ['Language', 'English'],
    ['Print length', `${pages} pages`]
  ] as [string, string][]
});

export const DESK = [
  furniture(
    'FLEXISPOT',
    'FLEXISPOT E7 Pro Dual Motor Electric Standing Desk, 63 x 30 Inches Height Adjustable, 440 lbs Capacity, Bamboo Top',
    599.99,
    { kind: 'desk' },
    {
      kg: 52,
      seller: 'FLEXISPOT',
      words: 'standing desk office sit stand',
      tags: ['Electric', 'Standing desk'],
      options: [
        {
          name: 'Size',
          values: [
            { label: '55" x 28"' },
            { label: '63" x 30"', plusCents: 4000 },
            { label: '72" x 30"', plusCents: 9000 }
          ]
        }
      ],
      about: [
        'Goes from 22.8 to 48.4 inches',
        'Two motors lift up to 440 lbs, monitors and all',
        'Four memory positions',
        '15-year warranty on the frame'
      ],
      specs: [
        ['Top Material Type', 'Bamboo'],
        ['Maximum Weight Recommendation', '440 Pounds'],
        ['Assembly Required', 'Yes']
      ]
    }
  ),
  furniture(
    'SHW',
    'SHW Home Office 48-Inch Computer Desk, Black',
    79.87,
    { kind: 'desk', colour: '#33302e' },
    {
      kg: 15,
      words: 'desk office cheap table',
      tags: ['Budget'],
      about: ['48 x 24 inch top with cable grommets', 'Powder-coated steel frame', 'Assembled in 20 minutes'],
      specs: [
        ['Top Material Type', 'Engineered Wood'],
        ['Item Weight', '33 Pounds'],
        ['Assembly Required', 'Yes']
      ]
    }
  ),
  seat(
    'Herman Miller',
    'Herman Miller Aeron Ergonomic Office Chair, Size B, Graphite, Adjustable PostureFit SL, Adjustable Arms',
    1795,
    { kind: 'chair' },
    {
      kg: 20,
      photo: 'Aeron chair',
      words: 'office chair ergonomic',
      tags: ['Ergonomic', 'Mesh'],
      about: [
        'Pellicle mesh in eight zones of tension',
        'Tilt limiter and forward tilt',
        '12-year warranty, assembled'
      ],
      specs: [
        ['Material', 'Mesh'],
        ['Maximum Weight Recommendation', '350 Pounds'],
        ['Assembly Required', 'No']
      ]
    }
  ),
  seat(
    'Amazon Basics',
    'Amazon Basics Ergonomic Office Chair, Mid-Back Mesh Computer Desk Chair with Flip-Up Armrests, Black',
    74.99,
    { kind: 'chair', colour: '#2b2b2b' },
    {
      kg: 11,
      words: 'office chair cheap mesh',
      tags: ['Mesh', 'Budget'],
      about: ['Breathable mesh back', 'Pneumatic seat height', 'Armrests fold away under a desk'],
      specs: [
        ['Material', 'Mesh'],
        ['Maximum Weight Recommendation', '225 Pounds'],
        ['Assembly Required', 'Yes']
      ]
    }
  ),
  furniture(
    'VIVO',
    'VIVO Dual Monitor Desk Mount, Heavy Duty Fully Adjustable Steel Stand, Holds 2 Screens up to 30 inches, STAND-V002',
    34.99,
    { kind: 'monitorarm' },
    {
      kg: 4,
      words: 'monitor arm mount stand',
      tags: ['Dual monitor'],
      about: ['For two screens up to 22 lbs each', 'Clamp or grommet mount', 'Tilt, swivel and rotate'],
      specs: [
        ['Material', 'Alloy Steel'],
        ['Mounting Type', 'Desk Mount']
      ]
    }
  ),
  paper(
    'Quartet',
    'Quartet Magnetic Whiteboard, 48 x 36 inches, Silver Aluminum Frame, Dry Erase Board',
    79.99,
    { kind: 'whiteboard' },
    {
      kg: 5,
      words: 'whiteboard dry erase office',
      tags: ['Magnetic'],
      about: [
        'Magnetic surface that also holds notes',
        'Hangs upright or sideways',
        'One marker and two magnets included'
      ],
      specs: [
        ['Size', '48 x 36 inches'],
        ['Frame Material', 'Aluminum']
      ]
    }
  ),
  paper(
    'Amazon Basics',
    'Amazon Basics Multipurpose Copy Printer Paper, 8.5 x 11 Inches, 20lb, 5 Reams, 2500 Sheets, 92 Bright, White',
    32.99,
    { kind: 'papers' },
    {
      kg: 11.5,
      words: 'printer paper copy office',
      tags: ['Letter'],
      about: [
        'Five reams of 500 sheets',
        'Works in laser and inkjet printers',
        'Acid-free against yellowing'
      ],
      specs: [
        ['Sheet Size', '8.5-x-11-inch'],
        ['Paper Weight', '20 Pounds']
      ]
    }
  ),
  tools(
    'iFixit',
    'iFixit Pro Tech Toolkit - Electronics, Smartphone, Computer & Tablet Repair Kit',
    79.95,
    { kind: 'toolkit' },
    {
      kg: 1.2,
      words: 'screwdriver tool kit repair pc building',
      tags: ['64 bits'],
      about: [
        '64 precision bits, driver and flex extension',
        'Tweezers, spudgers and opening picks',
        'Magnetic case and tool roll'
      ],
      specs: [
        ['Number of Pieces', '80'],
        ['Material', 'Steel']
      ]
    }
  ),
  deep(
    'Ian Goodfellow',
    'Deep Learning (Adaptive Computation and Machine Learning series)',
    72.4,
    { kind: 'book', colour: '#2f5d50', text: 'Deep Learning' },
    {
      ...book(
        'Ian Goodfellow, Yoshua Bengio, Aaron Courville',
        800,
        'The MIT Press',
        2016,
        'machine learning neural networks textbook'
      ),
      tags: ['Hardcover'],
      about: [
        'Mathematical background, the methods used in industry, and research perspectives',
        'Written by three of the best-known researchers in the field'
      ]
    }
  ),
  deep(
    'Sebastian Raschka',
    'Build a Large Language Model (From Scratch)',
    48.99,
    { kind: 'book', colour: '#7a2e3a', text: 'Build a Large Language Model' },
    {
      ...book('Sebastian Raschka', 368, 'Manning', 2024, 'llm gpt pytorch machine learning transformer'),
      about: [
        'Plan and code every part of a GPT-style model',
        'Pretraining, finetuning for classification and following instructions',
        'Runs on an ordinary laptop'
      ]
    }
  ),
  deep(
    'Aurélien Géron',
    'Hands-On Machine Learning with Scikit-Learn and PyTorch: Concepts, Tools, and Techniques to Build Intelligent Systems',
    69.99,
    { kind: 'book', colour: '#c96f1c', text: 'Hands-On Machine Learning' },
    {
      ...book('Aurélien Géron', 878, "O'Reilly Media", 2025, 'machine learning python'),
      about: [
        'From linear regression to transformers and diffusion models',
        'Exercises and notebooks for every chapter'
      ]
    }
  ),
  deep(
    'Chip Huyen',
    'AI Engineering: Building Applications with Foundation Models',
    54.5,
    { kind: 'book', colour: '#274b8a', text: 'AI Engineering' },
    {
      ...book(
        'Chip Huyen',
        532,
        "O'Reilly Media",
        2025,
        'llm applications evaluation rag agents machine learning'
      ),
      about: [
        'Evaluation, prompting, retrieval, agents and finetuning',
        'How to bring latency and cost under control'
      ]
    }
  ),
  deep(
    'Christopher M. Bishop',
    'Deep Learning: Foundations and Concepts',
    79.99,
    { kind: 'book', colour: '#8a2433', text: 'Deep Learning: Foundations' },
    {
      ...book('Christopher M. Bishop, Hugh Bishop', 649, 'Springer', 2023, 'machine learning textbook'),
      tags: ['Hardcover'],
      about: [
        'A linear path through the core ideas of deep learning',
        'Full-color figures and end-of-chapter exercises'
      ]
    }
  ),
  deep(
    'Lewis Tunstall',
    'Natural Language Processing with Transformers, Revised Edition',
    51.99,
    { kind: 'book', colour: '#b8451f', text: 'NLP with Transformers' },
    {
      ...book(
        'Lewis Tunstall, Leandro von Werra, Thomas Wolf',
        406,
        "O'Reilly Media",
        2022,
        'hugging face nlp machine learning'
      ),
      about: [
        'Hugging Face Transformers from people who built them',
        'Classification, summarization, question answering and scaling up'
      ]
    }
  ),
  business(
    'Rob Fitzpatrick',
    'The Mom Test: How to talk to customers & learn if your business is a good idea when everyone is lying to you',
    21.99,
    { kind: 'book', colour: '#e0b020', text: 'The Mom Test' },
    {
      ...book('Rob Fitzpatrick', 138, 'CreateSpace', 2013, 'startup customer interviews'),
      about: [
        'How to ask questions that even your mom cannot lie to you about',
        'Short, with good and bad examples of real conversations'
      ]
    }
  ),
  business(
    'Eric Ries',
    "The Lean Startup: How Today's Entrepreneurs Use Continuous Innovation to Create Radically Successful Businesses",
    17.99,
    { kind: 'book', colour: '#2a7ab0', text: 'The Lean Startup' },
    {
      ...book('Eric Ries', 336, 'Crown Currency', 2011, 'startup business'),
      tags: ['Hardcover'],
      about: [
        'Test the vision continuously, adapt before it is too late',
        'Validated learning, small batches and the build-measure-learn loop'
      ]
    }
  )
];
