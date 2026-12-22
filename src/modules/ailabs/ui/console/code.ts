import { apiId } from '../../engine/race/names';
import type { LabModel } from '@/contracts/race';
import type { Vendor } from '../../engine/dev/orgs';
import type { Turn } from './draft';

export type Language = 'python' | 'typescript' | 'curl';
export const LANGUAGES: [Language, string][] = [
  ['python', 'Python'],
  ['typescript', 'TypeScript'],
  ['curl', 'cURL']
];
interface Ask {
  model: LabModel;
  system: string;
  turns: Turn[];
  maxTokens: number;
}

const pretty = (value: unknown, indent: string): string =>
  JSON.stringify(value, null, 2).replace(/\n/g, `\n${indent}`);
const shell = (value: unknown): string => JSON.stringify(value, null, 2).replace(/'/g, `'\\''`);

/** The playground's request as a program. It runs against the same API from the terminal. */
export function codeFor(
  vendor: Vendor,
  language: Language,
  { model, system, turns, maxTokens }: Ask
): string {
  const id = apiId(model);
  const said = turns.filter(({ content }) => content.trim());
  if (vendor === 'google') {
    const contents = said.map(({ role, content }) => ({
      role: role === 'user' ? 'user' : 'model',
      parts: [{ text: content }]
    }));
    if (language === 'python')
      return `from google import genai\n\nclient = genai.Client()  # reads GEMINI_API_KEY\n\nresponse = client.models.generate_content(\n    model=${JSON.stringify(id)},\n    contents=${pretty(contents, '    ')},\n    config={"max_output_tokens": ${maxTokens}${system ? `, "system_instruction": ${JSON.stringify(system)}` : ''}},\n)\nprint(response.text)\n`;
    if (language === 'typescript')
      return `import { GoogleGenAI } from '@google/genai';\n\nconst ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });\n\nconst response = await ai.models.generateContent({\n  model: ${JSON.stringify(id)},\n  contents: ${pretty(contents, '  ')},\n  config: { maxOutputTokens: ${maxTokens}${system ? `, systemInstruction: ${JSON.stringify(system)}` : ''} }\n});\nconsole.log(response.text);\n`;
    return `curl "https://generativelanguage.googleapis.com/v1beta/models/${id}:generateContent" \\\n  -H "x-goog-api-key: $GEMINI_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${shell({ contents, ...(system && { systemInstruction: { parts: [{ text: system }] } }), generationConfig: { maxOutputTokens: maxTokens } })}'\n`;
  }
  if (vendor === 'openai') {
    if (language === 'python')
      return `from openai import OpenAI\n\nclient = OpenAI()  # reads OPENAI_API_KEY\n\nresponse = client.responses.create(\n    model=${JSON.stringify(id)},\n${system ? `    instructions=${JSON.stringify(system)},\n` : ''}    input=${pretty(said, '    ')},\n    max_output_tokens=${maxTokens},\n)\nprint(response.output_text)\n`;
    if (language === 'typescript')
      return `import OpenAI from 'openai';\n\nconst client = new OpenAI();\n\nconst response = await client.responses.create({\n  model: ${JSON.stringify(id)},\n${system ? `  instructions: ${JSON.stringify(system)},\n` : ''}  input: ${pretty(said, '  ')},\n  max_output_tokens: ${maxTokens}\n});\nconsole.log(response.output_text);\n`;
    return `curl https://api.openai.com/v1/responses \\\n  -H "Authorization: Bearer $OPENAI_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${shell({ model: id, ...(system && { instructions: system }), input: said, max_output_tokens: maxTokens })}'\n`;
  }
  if (language === 'python')
    return `import anthropic\n\nclient = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY\n\nmessage = client.messages.create(\n    model=${JSON.stringify(id)},\n    max_tokens=${maxTokens},\n${system ? `    system=${JSON.stringify(system)},\n` : ''}    messages=${pretty(said, '    ')},\n)\nprint(message.content[0].text)\n`;
  if (language === 'typescript')
    return `import Anthropic from '@anthropic-ai/sdk';\n\nconst client = new Anthropic();\n\nconst message = await client.messages.create({\n  model: ${JSON.stringify(id)},\n  max_tokens: ${maxTokens},\n${system ? `  system: ${JSON.stringify(system)},\n` : ''}  messages: ${pretty(said, '  ')}\n});\nconsole.log(message.content);\n`;
  return `curl https://api.anthropic.com/v1/messages \\\n  -H "x-api-key: $ANTHROPIC_API_KEY" \\\n  -H "anthropic-version: 2023-06-01" \\\n  -H "content-type: application/json" \\\n  -d '${shell({ model: id, max_tokens: maxTokens, ...(system && { system }), messages: said })}'\n`;
}
