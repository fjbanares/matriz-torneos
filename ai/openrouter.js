// Llamada a OpenRouter (API compatible con OpenAI). La clave solo existe en el servidor.
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const TIMEOUT_MS = 240 * 1000;
// Tokens máximos de salida. Los modelos que razonan gastan parte aquí antes de escribir la respuesta.

class AiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

async function callOpenRouter(prompt) {
  const key = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  if (!key) throw new AiError('Falta OPENROUTER_API_KEY en el servidor', 503);
  if (!model) throw new AiError('Falta OPENROUTER_MODEL en el servidor', 503);
  // Tokens máximos de salida (incluido el razonamiento del modelo)
  const maxTokens = Number(process.env.OPENROUTER_MAX_TOKENS) || 16000;

  let upstream;
  try {
    upstream = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'El Cobrador del Waaagh' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new AiError(`No se pudo conectar con OpenRouter: ${err.message}`);
  }
  if (!upstream.ok) {
    const detail = (await upstream.text()).slice(0, 300);
    throw new AiError(`OpenRouter respondió ${upstream.status}: ${detail}`);
  }
  const data = await upstream.json();
  const choice = data.choices?.[0] ?? {};
  const text = String(choice.message?.content ?? '').trim();
  if (!text) {
    // Datos para diagnosticar: sin ellos no se sabe si el modelo respondió en otro campo o no respondió
    const u = data.usage ?? {};
    const fields = Object.keys(choice.message ?? {}).join(', ') || 'ninguno';
    const reasoningTokens = u.completion_tokens_details?.reasoning_tokens ?? 'no informado';
    const hasReasoningText = Boolean(choice.message?.reasoning) ? 'sí' : 'no';
    throw new AiError(
      `OpenRouter devolvió una respuesta vacía. Motivo: ${choice.finish_reason ?? 'desconocido'}. ` +
      `Tokens de entrada: ${u.prompt_tokens ?? '?'}, de salida: ${u.completion_tokens ?? '?'}, ` +
      `de razonamiento: ${reasoningTokens}. Campos del mensaje: ${fields}. Texto de razonamiento: ${hasReasoningText}.`
    );
  }
  return { text, model, finishReason: choice.finish_reason ?? null };
}

// Extrae el JSON de la respuesta, aunque venga con texto alrededor o entre bloques ```json
function parseJsonAnswer(text) {
  const cleaned = String(text).replace(/```(?:json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const value = JSON.parse(cleaned.slice(start, end + 1));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

module.exports = { callOpenRouter, parseJsonAnswer, AiError };
