export const GEMINI_MODEL = {
  id: "gemini-3.5-flash-lite",
  name: "Gemini 3.5 Flash-Lite",
}

// See https://vercel.com/ai-gateway/models.
const GATEWAY_MODELS = [
  { id: "anthropic/claude-sonnet-5", name: "Claude Sonnet 5" },
  { id: "openai/gpt-5.6-terra", name: "GPT 5.6 Terra" },
]

export interface GatewayModel {
  id: string
  name: string
}

export function getChatModels(geminiConfigured: boolean): GatewayModel[] {
  return geminiConfigured ? [GEMINI_MODEL, ...GATEWAY_MODELS] : GATEWAY_MODELS
}

export function isModelAllowed(id: string) {
  return (
    id === GEMINI_MODEL.id || GATEWAY_MODELS.some((model) => model.id === id)
  )
}
