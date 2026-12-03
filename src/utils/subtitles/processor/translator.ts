import type { SubtitlesFragment } from "../types"
import type { HostedAiTextStreamRoute } from "@/types/background-stream"
import type { Config } from "@/types/config/config"
import type { SubtitlePromptContext } from "@/types/content"
import type { SerializableProviderRef } from "@/utils/providers/provider-ref"
import { LANG_CODE_TO_EN_NAME } from "@read-frog/definitions"
import { toastManager } from "@/components/ui/base-ui/toast"
import { isLLMProviderConfig } from "@/types/config/provider"
import { getLocalConfig } from "@/utils/config/storage"
import { cleanText } from "@/utils/content/utils"
import { Sha256Hex } from "@/utils/hash"
import { prepareTranslationText } from "@/utils/host/translate/text-preparation"
import { normalizePromptContextValue } from "@/utils/host/translate/translate-text"
import { i18n } from "@/utils/i18n"
import { logger } from "@/utils/logger"
import { sendMessage } from "@/utils/message"
import { getSubtitlesTranslatePrompt } from "@/utils/prompts/subtitles"
import {
  canProviderRefGenerateText,
  getProviderCacheIdentity,
  HostedAiProviderUnavailableError,
  serializeProviderRef,
} from "@/utils/providers/provider-ref"
import { resolveProviderRefForCapability } from "@/utils/providers/provider-registry"
import { getRequestErrorMetaChain } from "@/utils/request/retry-policy"

/**
 * One toast for the whole run, not one per batch: the provider is re-resolved
 * per ≤5-cue batch, and every batch of a video hits the same verdict.
 */
const SUBTITLES_HOSTED_UNAVAILABLE_TOAST_ID = "subtitles-hosted-unavailable"

function toFriendlyErrorMessage(error: unknown): string {
  const chain = getRequestErrorMetaChain(error)
  if (!chain.some(({ kind }) => kind === "access-denied")) {
    switch (chain.find(({ statusCode }) => statusCode !== undefined)?.statusCode) {
      case 429:
        return i18n.t("subtitles.errors.aiRateLimited")
      case 401:
      case 403:
        return i18n.t("subtitles.errors.aiAuthFailed")
      case 500:
      case 502:
      case 503:
        return i18n.t("subtitles.errors.aiServiceUnavailable")
      default:
        break
    }
  }

  const message = error instanceof Error ? error.message : String(error)

  if (message.includes("No Response") || message.includes("Empty response")) {
    return i18n.t("subtitles.errors.aiNoResponse")
  }

  return message
}

export interface SubtitlesVideoContext {
  videoTitle: string
  videoDescription?: string | null
  subtitlesTextContent: string
  summary?: string | null
}

export function buildSubtitlesSummaryContextHash(
  videoContext: Pick<SubtitlesVideoContext, "subtitlesTextContent">,
  providerRef?: SerializableProviderRef,
): string | undefined {
  const preparedText = cleanText(videoContext.subtitlesTextContent)
  if (!preparedText) {
    return undefined
  }

  const textHash = Sha256Hex(preparedText)
  return Sha256Hex(textHash, providerRef ? getProviderCacheIdentity(providerRef) : "")
}

function normalizeSubtitlePromptContext(
  videoContext: SubtitlesVideoContext,
): SubtitlePromptContext {
  return {
    webTitle: normalizePromptContextValue(videoContext.videoTitle),
    webDescription: normalizePromptContextValue(videoContext.videoDescription),
    videoSummary: normalizePromptContextValue(videoContext.summary),
  }
}

async function buildSubtitleHashComponents(
  text: string,
  providerRef: SerializableProviderRef,
  partialLangConfig: {
    sourceCode: Config["language"]["sourceCode"]
    targetCode: Config["language"]["targetCode"]
  },
  enableAIContentAware: boolean,
  subtitlesTextContent: string,
): Promise<string[]> {
  const preparedText = prepareTranslationText(text)
  const hashComponents = [
    preparedText,
    getProviderCacheIdentity(providerRef),
    partialLangConfig.sourceCode,
    partialLangConfig.targetCode,
  ]

  // Pure translate providers take no prompt; Built-in AI does, and so do local
  // LLMs, so both contribute the prompt to the cache key.
  if (providerRef.kind === "local" && !isLLMProviderConfig(providerRef.config)) {
    return hashComponents
  }

  const targetLangName = LANG_CODE_TO_EN_NAME[partialLangConfig.targetCode]
  const { systemPrompt, prompt } = await getSubtitlesTranslatePrompt(targetLangName, preparedText, {
    isBatch: true,
    context: {},
  })
  hashComponents.push(systemPrompt, prompt)
  hashComponents.push(
    enableAIContentAware ? "enableAIContentAware=true" : "enableAIContentAware=false",
  )

  // 页面标题、描述和摘要会随导航或请求完成时机变化，不能作为缓存身份。
  const transcript = cleanText(subtitlesTextContent, Number.POSITIVE_INFINITY)
  if (transcript) {
    hashComponents.push(`transcript:${Sha256Hex(transcript)}`)
  }

  return hashComponents
}

async function translateSingleSubtitle(
  text: string,
  langConfig: Config["language"],
  providerRef: SerializableProviderRef,
  enableAIContentAware: boolean,
  videoContext: SubtitlesVideoContext,
): Promise<string> {
  const subtitlePromptContext = normalizeSubtitlePromptContext(videoContext)
  const hashComponents = await buildSubtitleHashComponents(
    text,
    providerRef,
    { sourceCode: langConfig.sourceCode, targetCode: langConfig.targetCode },
    enableAIContentAware,
    videoContext.subtitlesTextContent,
  )

  return await sendMessage("enqueueSubtitlesTranslateRequest", {
    text,
    langConfig,
    providerRef,
    scheduleAt: Date.now(),
    hash: Sha256Hex(...hashComponents),
    webTitle: subtitlePromptContext.webTitle,
    webDescription: subtitlePromptContext.webDescription,
    summary: enableAIContentAware ? subtitlePromptContext.videoSummary : undefined,
  })
}

/**
 * Resolve the subtitles provider into a transportable ref. Capability-based so
 * Built-in AI — never a row in providersConfig — is reachable, and serialized
 * once per call so a whole run makes a single hostedAi.status fetch instead of
 * one per fragment.
 */
export async function resolveSubtitlesProviderRef(
  config: Config,
  route: HostedAiTextStreamRoute,
  rejectUnavailable = false,
): Promise<SerializableProviderRef | null> {
  const resolved = resolveProviderRefForCapability(
    "videoSubtitles",
    config.providersConfig,
    config.videoSubtitles.providerId,
  )
  if (!resolved) {
    return null
  }
  try {
    return await serializeProviderRef(resolved.kind === "local" ? resolved.config : resolved, route)
  } catch (error) {
    // Hosted tier unavailable (plan/quota). Still degrade to untranslated
    // rather than throwing into the player's render path — but say why. The
    // caller turns this null into empty translations that the coordinator
    // records as successfully translated, so without a toast the run is
    // indistinguishable from "these lines have no translation" and the cue
    // starts are never retried.
    if (error instanceof HostedAiProviderUnavailableError) {
      toastManager.add({
        type: "error",
        title: error.message,
        id: SUBTITLES_HOSTED_UNAVAILABLE_TOAST_ID,
      })
      if (rejectUnavailable) throw error
      return null
    }
    // Nothing else is expected to throw here (serializeProviderRef already
    // fails open on an unreachable status endpoint). Keep degrading rather
    // than introducing a new throw into the render path, but leave a trace.
    logger.warn("[Subtitles] Provider ref resolution failed", error)
    if (rejectUnavailable) throw error
    return null
  }
}

export async function fetchSubtitlesSummary(
  videoContext: SubtitlesVideoContext,
  configOverride?: Config,
): Promise<string | null> {
  const config = configOverride ?? (await getLocalConfig())
  if (!config?.pageTranslation.enableAIContentAware) {
    return null
  }

  const providerRef = await resolveSubtitlesProviderRef(config, "videoSubtitles")
  // A summary is a generation, but the subtitles provider list is gated on the
  // wider translate capability — so the default Microsoft provider resolves
  // here perfectly well and then cannot be prompted. Bail before the message:
  // the background admits it to the queue, where it throws and burns its
  // retries at the start of every video.
  if (!providerRef || !canProviderRefGenerateText(providerRef)) {
    return null
  }

  if (!videoContext.videoTitle || !videoContext.subtitlesTextContent) {
    return null
  }

  return await sendMessage("getSubtitlesSummary", {
    videoTitle: videoContext.videoTitle,
    subtitlesContext: videoContext.subtitlesTextContent,
    providerRef,
  })
}

export async function translateSubtitles(
  fragments: SubtitlesFragment[],
  videoContext: SubtitlesVideoContext,
  configOverride?: Config,
  onLinesFailed?: (fragments: SubtitlesFragment[], error: Error) => void,
): Promise<SubtitlesFragment[]> {
  const config = configOverride ?? (await getLocalConfig())
  if (!config) {
    return fragments.map((f) => ({ ...f, translation: "" }))
  }

  const providerRef = await resolveSubtitlesProviderRef(config, "videoSubtitles", true)
  if (!providerRef) {
    return fragments.map((f) => ({ ...f, translation: "" }))
  }

  const langConfig = config.language
  const enableAIContentAware = config.pageTranslation.enableAIContentAware

  const translationPromises = fragments.map((fragment) =>
    translateSingleSubtitle(
      fragment.text,
      langConfig,
      providerRef,
      enableAIContentAware,
      videoContext,
    ),
  )

  const results = await Promise.allSettled(translationPromises)

  // If all translations failed, throw with friendly error message
  const allRejected = results.every((r): r is PromiseRejectedResult => r.status === "rejected")
  const describeError = (error: unknown) => {
    const message = toFriendlyErrorMessage(error)
    return new Error(
      providerRef.kind === "local" ? `${providerRef.config.name}: ${message}` : message,
      { cause: error },
    )
  }
  if (allRejected && results.length) {
    throw describeError(results[0]!.reason)
  }

  const failed = fragments.filter((_fragment, index) => results[index]?.status === "rejected")
  if (failed.length > 0) {
    const rejection = results.find(
      (result) => result.status === "rejected",
    ) as PromiseRejectedResult
    onLinesFailed?.(failed, describeError(rejection.reason))
  }

  return fragments.map((fragment, index) => {
    const result = results[index]
    return {
      ...fragment,
      translation: result!.status === "fulfilled" ? result!.value : "",
    }
  })
}
