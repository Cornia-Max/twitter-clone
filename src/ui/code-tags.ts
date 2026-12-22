import { tags as t } from '@lezer/highlight';
import { codeColour } from './code-theme';
import type { Tag } from '@lezer/highlight';

/** Token styles shared by the editor and static snippets. Later rules win over earlier ones for the same tag. */
export const TOKENS: { tag: Tag | readonly Tag[]; style: Record<string, string> }[] = [
  { tag: [t.variableName, t.propertyName], style: { color: codeColour('variable') } },
  {
    tag: [t.keyword, t.modifier, t.definitionKeyword, t.self, t.null, t.bool, t.atom, t.unit],
    style: { color: codeColour('keyword') }
  },
  { tag: [t.controlKeyword, t.moduleKeyword], style: { color: codeColour('control') } },
  { tag: t.operatorKeyword, style: { color: codeColour('keyword') } },
  {
    tag: [t.string, t.special(t.string), t.docString, t.character, t.attributeValue],
    style: { color: codeColour('string') }
  },
  { tag: [t.escape, t.special(t.brace)], style: { color: codeColour('escape') } },
  { tag: t.regexp, style: { color: codeColour('regexp') } },
  { tag: t.number, style: { color: codeColour('number') } },
  { tag: t.comment, style: { color: codeColour('comment') } },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.function(t.definition(t.variableName)),
      t.function(t.definition(t.propertyName)),
      t.macroName,
      t.meta,
      t.standard(t.name)
    ],
    style: { color: codeColour('function') }
  },
  {
    tag: [t.className, t.definition(t.className), t.typeName, t.namespace, t.standard(t.typeName)],
    style: { color: codeColour('type') }
  },
  { tag: [t.constant(t.variableName), t.color], style: { color: codeColour('constant') } },
  { tag: [t.tagName, t.standard(t.tagName)], style: { color: codeColour('tag') } },
  { tag: t.angleBracket, style: { color: codeColour('gutter') } },
  { tag: t.attributeName, style: { color: codeColour('attribute') } },
  { tag: [t.definition(t.propertyName)], style: { color: codeColour('variable') } },
  { tag: [t.punctuation, t.operator, t.bracket, t.separator], style: { color: codeColour('punctuation') } },
  { tag: t.heading, style: { color: codeColour('keyword'), fontWeight: 'bold' } },
  { tag: t.strong, style: { fontWeight: 'bold' } },
  { tag: t.emphasis, style: { fontStyle: 'italic' } },
  { tag: t.strikethrough, style: { textDecoration: 'line-through' } },
  { tag: [t.link, t.url], style: { color: codeColour('string'), textDecoration: 'underline' } },
  { tag: t.monospace, style: { color: codeColour('string') } },
  { tag: t.inserted, style: { color: codeColour('inserted') } },
  { tag: t.deleted, style: { color: codeColour('deleted') } },
  { tag: t.invalid, style: { color: '#f44747' } }
];
