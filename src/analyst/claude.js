import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { log } from '../lib/log.js';

let client;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) throw new FatalAnalysisError('ANTHROPIC_API_KEY is not set in .env');
  client ??= new Anthropic();
  return client;
}

export class FatalAnalysisError extends Error {}

export function requireModel(envName) {
  const model = process.env[envName];
  if (!model) throw new FatalAnalysisError(`${envName} is not set in .env`);
  return model;
}

/**
 * Ask Claude for a JSON answer matching `schema` (zod). `validate(obj)` may return an error string.
 * One retry on invalid output; returns { data } or { error }. Auth/permission errors are fatal.
 */
export async function askJson({ model, system, content, schema, validate, maxTokens = 16000, effort = 'medium' }) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await getClient().beta.messages.parse({
        model,
        max_tokens: maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        // On a policy decline the API retries on a fallback model chosen by category.
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content }],
        output_config: { effort, format: betaZodOutputFormat(schema) },
      });
      if (res.stop_reason === 'refusal') {
        lastError = `refusal (${res.stop_details?.category ?? 'unknown'})`;
      } else if (res.stop_reason === 'max_tokens') {
        lastError = 'response cut off (max_tokens)';
      } else if (!res.parsed_output) {
        lastError = 'no parsed output';
      } else {
        const problem = validate?.(res.parsed_output);
        if (!problem) return { data: res.parsed_output, usage: res.usage };
        lastError = `invalid values: ${problem}`;
      }
    } catch (err) {
      if (err instanceof FatalAnalysisError) throw err;
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new FatalAnalysisError(`Claude API rejected the key (${err.status})`);
      }
      if (err instanceof Anthropic.APIError) lastError = `API error ${err.status ?? ''}: ${err.message}`;
      else lastError = `${err.name}: ${err.message}`;
    }
    if (attempt === 1) log.warn(`claude: ${lastError}, retrying once`);
  }
  return { error: lastError };
}
