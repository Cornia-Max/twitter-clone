import ailabs from './ailabs/module';
import bank from './bank/module';
import basics from './basics/module';
import chrome from './chrome/module';
import cloud from './cloud/module';
import code from './code/module';
import compute from './compute/module';
import device from './device/module';
import discord from './discord/module';
import google from './google/module';
import hosting from './hosting/module';
import huggingface from './huggingface/module';
import ml from './ml/module';
import notebooks from './notebooks/module';
import people from './people/module';
import runtime from './runtime/module';
import settings from './settings/module';
import shopping from './shopping/module';
import stripe from './stripe/module';
import web from './web/module';
import x from './x/module';
import type { ModuleDef } from '@/contracts/module';

/** Everything the world is made of. Engines first: `start()` runs in this order. */
export const MODULES: ModuleDef[] = [
  compute,
  runtime,
  ml,
  web,
  x,
  google,
  chrome,
  discord,
  huggingface,
  cloud,
  notebooks,
  code,
  hosting,
  bank,
  stripe,
  shopping,
  people,
  ailabs,
  basics,
  device,
  settings
];
