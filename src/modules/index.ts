import agency from './agency/module';
import ailabs from './ailabs/module';
import bank from './bank/module';
import basics from './basics/module';
import chrome from './chrome/module';
import code from './code/module';
import compute from './compute/module';
import deals from './deals/module';
import device from './device/module';
import discord from './discord/module';
import google from './google/module';
import hq from './hq/module';
import huggingface from './huggingface/module';
import law from './law/module';
import local from './local/module';
import market from './market/module';
import ml from './ml/module';
import notebooks from './notebooks/module';
import outside from './outside/module';
import people from './people/module';
import property from './property/module';
import runtime from './runtime/module';
import settings from './settings/module';
import shopping from './shopping/module';
import sites from './sites/module';
import spheron from './spheron/module';
import stripe from './stripe/module';
import takedowns from './takedowns/module';
import termux from './termux/module';
import threats from './threats/module';
import web from './web/module';
import x from './x/module';
import type { ModuleDef } from '@/contracts/module';

/** Everything the world is made of. Engines first: `start()` runs in this order. */
export const MODULES: ModuleDef[] = [
  compute,
  runtime,
  ml,
  // Before the modules whose sites it adds pages to.
  takedowns,
  web,
  x,
  google,
  chrome,
  discord,
  spheron,
  termux,
  huggingface,
  notebooks,
  code,
  bank,
  stripe,
  shopping,
  people,
  deals,
  outside,
  ailabs,
  sites,
  market,
  hq,
  law,
  local,
  property,
  threats,
  agency,
  basics,
  device,
  settings
];
